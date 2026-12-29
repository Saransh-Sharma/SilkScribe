import { useEffect, useState, useRef } from "react";
import { toast, Toaster } from "sonner";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { platform } from "@tauri-apps/plugin-os";
import {
  checkAccessibilityPermission,
  checkMicrophonePermission,
} from "tauri-plugin-macos-permissions-api";
import "./App.css";
import Workspace from "./components/workspace/Workspace";
import { CalendarFlow } from "./components/workspace/CalendarFlow";
import { SETTINGS_SECTIONS } from "./components/settings/sections";
import { ErrorBoundary } from "./components/ui";
import { useSettings } from "./hooks/useSettings";
import { useSettingsStore } from "./stores/settingsStore";
import { commands } from "@/bindings";
import {
  enterOnboardingWindowMode,
  exitOnboardingWindowMode,
} from "@/lib/utils/onboardingWindow";
import { getLanguageDirection, initializeRTL } from "@/lib/utils/rtl";

type OnboardingStep = "welcome" | "done";

interface PermissionSnapshot {
  accessibility: boolean;
  microphone: boolean;
}

interface PasteFailedPayload {
  code?: "copied" | "copy_failed";
  copiedToClipboard?: boolean;
}

type ResolvedTheme = "light" | "dark";

const getSystemTheme = (): ResolvedTheme => {
  if (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }

  return "light";
};

function App() {
  const { i18n, t } = useTranslation();
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(
    null,
  );
  const [permissions, setPermissions] = useState<PermissionSnapshot>({
    accessibility: false,
    microphone: false,
  });
  const { settings, updateSetting } = useSettings();
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemTheme);
  const direction = getLanguageDirection(i18n.language);
  const refreshAudioDevices = useSettingsStore(
    (state) => state.refreshAudioDevices,
  );
  const refreshOutputDevices = useSettingsStore(
    (state) => state.refreshOutputDevices,
  );
  const hasCompletedPostOnboardingInit = useRef(false);
  const themePreference = settings?.theme ?? "system";
  const resolvedTheme: ResolvedTheme =
    themePreference === "system" ? systemTheme : themePreference;

  const loadPermissionSnapshot = async (): Promise<PermissionSnapshot> => {
    if (platform() !== "macos") {
      return {
        accessibility: true,
        microphone: true,
      };
    }

    try {
      const [accessibility, microphone] = await Promise.all([
        checkAccessibilityPermission(),
        checkMicrophonePermission(),
      ]);
      return { accessibility, microphone };
    } catch (e) {
      console.warn("Failed to check permissions:", e);
      return {
        accessibility: false,
        microphone: false,
      };
    }
  };

  const toaster = (
    <Toaster
      theme={resolvedTheme}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "ss-notice flex items-center gap-3 rounded-[var(--ss-radius-lg)] border border-ss-border-default bg-ss-bg-surface px-4 py-3 text-sm text-ss-text-primary shadow-[var(--ss-shadow-lift)]",
          title: "font-semibold text-ss-text-primary",
          description: "text-ss-text-tertiary",
          actionButton:
            "shrink-0 rounded-[var(--ss-radius-md)] bg-ss-brand-primary px-3 py-1.5 text-xs font-semibold text-ss-brand-primary-ink",
        },
      }}
    />
  );

  useEffect(() => {
    // Speech models also serve meeting captions. Neither engine installation
    // nor missing insertion access can determine where the notebook opens.
    let active = true;
    void commands
      .getAppSettings()
      .then((result) => {
        if (active)
          setOnboardingStep(
            result.status === "ok" && result.data.has_completed_onboarding
              ? "done"
              : "welcome",
          );
      })
      .catch(() => {
        if (active) setOnboardingStep("welcome");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleThemeChange = () => {
      setSystemTheme(mediaQuery.matches ? "dark" : "light");
    };

    handleThemeChange();
    mediaQuery.addEventListener("change", handleThemeChange);

    return () => {
      mediaQuery.removeEventListener("change", handleThemeChange);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  // Mirror the theme preference to localStorage so the pre-paint script in
  // index.html can apply the correct theme on next launch without a flash.
  useEffect(() => {
    try {
      window.localStorage.setItem("ss-theme-preference", themePreference);
    } catch {
      // Ignore storage failures; the in-app theme still applies.
    }
  }, [themePreference]);

  useEffect(() => {
    const subscription = listen<PasteFailedPayload>(
      "transcription-paste-failed",
      (event) => {
        const code =
          event.payload?.code ??
          (event.payload?.copiedToClipboard ? "copied" : "copy_failed");
        const copiedToClipboard = code === "copied";

        toast.warning(
          copiedToClipboard
            ? t("feedback.pasteFailed.copiedTitle")
            : t("feedback.pasteFailed.copyFailedTitle"),
          {
            description: copiedToClipboard
              ? t("feedback.pasteFailed.copiedDescription")
              : t("feedback.pasteFailed.copyFailedDescription"),
          },
        );
      },
    );
    return () => {
      void subscription.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [t]);

  // Initialize RTL direction when language changes
  useEffect(() => {
    initializeRTL(i18n.language);
  }, [i18n.language]);

  useEffect(() => {
    const syncWindowMode = async () => {
      if (!onboardingStep) return;
      if (onboardingStep === "welcome") {
        await enterOnboardingWindowMode();
        return;
      }

      await exitOnboardingWindowMode();
    };

    void syncWindowMode();
  }, [onboardingStep]);

  // Initialize shortcuts and input handling once onboarding reaches an interactive step.
  useEffect(() => {
    if (
      onboardingStep === "done" &&
      permissions.microphone &&
      permissions.accessibility &&
      !hasCompletedPostOnboardingInit.current
    ) {
      hasCompletedPostOnboardingInit.current = true;
      Promise.all([
        commands.initializeEnigo(),
        commands.initializeShortcuts(),
      ]).catch((e) => {
        console.warn("Failed to initialize:", e);
      });
      refreshAudioDevices();
      refreshOutputDevices();
    }
  }, [onboardingStep, permissions, refreshAudioDevices, refreshOutputDevices]);

  // Read access in the background. Requests belong to the task a person
  // explicitly starts. System Settings can change these while we are away.
  useEffect(() => {
    if (onboardingStep !== "done") return;
    let request = 0;
    const recheck = () => {
      const ticket = ++request;
      void loadPermissionSnapshot().then((snapshot) => {
        if (ticket !== request) return;
        setPermissions((current) =>
          current.microphone === snapshot.microphone &&
          current.accessibility === snapshot.accessibility
            ? current
            : snapshot,
        );
      });
    };
    recheck();
    window.addEventListener("focus", recheck);
    return () => {
      request++;
      window.removeEventListener("focus", recheck);
    };
  }, [onboardingStep]);

  // Handle keyboard shortcuts for debug mode toggle
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Check for Ctrl+Shift+D (Windows/Linux) or Cmd+Shift+D (macOS)
      const isDebugShortcut =
        event.shiftKey &&
        event.key.toLowerCase() === "d" &&
        (event.ctrlKey || event.metaKey);

      if (isDebugShortcut) {
        event.preventDefault();
        const currentDebugMode = settings?.debug_mode ?? false;
        updateSetting("debug_mode", !currentDebugMode);
      }
    };

    // Add event listener when component mounts
    document.addEventListener("keydown", handleKeyDown);

    // Cleanup event listener when component unmounts
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [settings?.debug_mode, updateSetting]);

  // Still checking onboarding status
  if (onboardingStep === null) {
    return toaster;
  }

  if (onboardingStep === "welcome") {
    return (
      <>
        {toaster}
        <CalendarFlow
          onFinish={async (id) => {
            const result = await commands.completeOnboarding();
            if (result.status === "ok") {
              if (id) sessionStorage.setItem("ss-open-note", id);
              setOnboardingStep("done");
            } else {
              throw new Error(String(result.error));
            }
          }}
        />
      </>
    );
  }

  return (
    <>
      {toaster}
      <div dir={direction} data-theme={resolvedTheme}>
        <ErrorBoundary>
          <Workspace
            renderSettings={(section) => {
              const Section = SETTINGS_SECTIONS[section];
              return <Section />;
            }}
            onDictationEnabled={() =>
              setPermissions({ microphone: true, accessibility: true })
            }
          />
        </ErrorBoundary>
      </div>
    </>
  );
}

export default App;
