import { useEffect, useState } from "react";
import { toast, Toaster } from "sonner";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";

import {
  VoiceAccess,
  useVoiceAccess,
} from "./components/workspace/voiceAccess";
import "./App.css";
import Workspace from "./components/workspace/Workspace";
import { CalendarFlow } from "./components/workspace/CalendarFlow";
import { SETTINGS_SECTIONS } from "./components/settings/sections";
import { ErrorBoundary } from "./components/ui";
import { useSettings } from "./hooks/useSettings";

import { commands } from "@/bindings";
import {
  enterOnboardingWindowMode,
  exitOnboardingWindowMode,
} from "@/lib/utils/onboardingWindow";
import { getLanguageDirection, initializeRTL } from "@/lib/utils/rtl";

type OnboardingStep = "welcome" | "done";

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
  const access = useVoiceAccess(onboardingStep === "done");
  const { settings, updateSetting } = useSettings();
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemTheme);
  const direction = getLanguageDirection(i18n.language);
  const themePreference = settings?.theme ?? "system";
  const resolvedTheme: ResolvedTheme =
    themePreference === "system" ? systemTheme : themePreference;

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
          <VoiceAccess.Provider value={access}>
            <Workspace
              renderSettings={(section) => {
                const Section = SETTINGS_SECTIONS[section];
                return <Section />;
              }}
            />
          </VoiceAccess.Provider>
        </ErrorBoundary>
      </div>
    </>
  );
}

export default App;
