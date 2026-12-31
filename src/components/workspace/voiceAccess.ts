import { createContext, useCallback, useEffect, useState } from "react";
import { platform } from "@tauri-apps/plugin-os";
import {
  checkAccessibilityPermission,
  checkMicrophonePermission,
} from "tauri-plugin-macos-permissions-api";
import { useSettingsStore } from "@/stores/settingsStore";
import { useModelStore } from "@/stores/modelStore";
import { commands } from "@/bindings";
import { selectOnboardingModel } from "@/lib/utils/onboardingModel";

type VoiceStatus =
  | "checking"
  | "mic"
  | "access"
  | "both"
  | "permissions"
  | "input"
  | "shortcut"
  | "ready";
type Access = {
  inventoryChecked: boolean;
  status: VoiceStatus;
  modelError: boolean;
  retry: () => void;
};
export const VoiceAccess = createContext<Access | null>(null);

// Result errors are fulfilled promises in the generated bindings. Only mark
// the shortcut ready after both native steps acknowledge success.
export async function startVoice(
  input = commands.initializeEnigo,
  shortcut = commands.initializeShortcuts,
): Promise<VoiceStatus> {
  try {
    if ((await input()).status !== "ok") return "input";
  } catch {
    return "input";
  }
  try {
    return (await shortcut()).status === "ok" ? "ready" : "shortcut";
  } catch {
    return "shortcut";
  }
}

// Only read local inventory. Never start a download or replace an explicit
// selection, even when its drive or directory temporarily disappears.
async function checkModels(current: () => boolean) {
  const before = useModelStore.getState();
  if (Object.keys(before.downloadingModels).length) return;
  const result = await commands.getAvailableModels();
  if (!current()) return;
  if (result.status !== "ok" || !Array.isArray(result.data))
    throw Error("Model inventory unavailable");
  const store = useModelStore.getState();
  if (
    store.currentModel !== before.currentModel ||
    Object.keys(store.downloadingModels).length
  )
    return;
  const available = result.data.filter(
    (m) => m.is_downloaded && !m.is_downloading,
  );
  if (
    store.models.length !== result.data.length ||
    result.data.some(
      (m) =>
        !store.models.some(
          (p) =>
            m.id === p.id &&
            m.is_recommended === p.is_recommended &&
            p.is_downloaded === m.is_downloaded &&
            p.is_downloading === m.is_downloading,
        ),
    )
  )
    store.setModels(result.data);
  const settings = useSettingsStore.getState();
  if (
    settings.settings &&
    !settings.settings.selected_model &&
    !store.currentModel &&
    available.length === 1
  ) {
    const saved = await commands.getCurrentModel();
    if (
      !current() ||
      saved.status !== "ok" ||
      useModelStore.getState().currentModel
    )
      return;
    if (saved.data) store.setCurrentModel(saved.data);
    else {
      if (
        platform() === "macos" &&
        !selectOnboardingModel(available, "", navigator.language, {
          osType: "macos",
          inputLanguage: settings.settings.selected_language || "auto",
          memoryScreened: true,
        })
      )
        return;
      if (!(await store.selectModel(available[0].id)))
        throw Error("Could not activate voice model");
    }
    await settings.refreshSettings();
  }
}

export function useVoiceAccess(enabled: boolean): Access {
  const [inventoryChecked, checked] = useState(false);
  const [modelError, setModelError] = useState(false);
  const [status, setStatus] = useState<VoiceStatus>("checking");
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    if (!enabled) return;
    let ticket = 0;
    const check = async () => {
      const id = ++ticket;
      const settings = useSettingsStore.getState();
      void checkModels(() => id === ticket).then(
        () => {
          if (id === ticket) {
            setModelError(false);
            checked(true);
          }
        },
        () => {
          if (id === ticket) {
            setModelError(true);
            checked(true);
          }
        },
      );
      // Device discovery can be slow on Macs with virtual inputs. A missing
      // microphone grant is actionable first. Settings can always list devices.
      const refreshDevices = () => {
        void settings.refreshAudioDevices();
        void settings.refreshOutputDevices();
      };
      try {
        if (platform() === "macos") {
          const grants = await Promise.all([
            checkMicrophonePermission(),
            checkAccessibilityPermission(),
          ]);
          if (id !== ticket) return;
          if (grants[0]) refreshDevices();
          if (!grants.every(Boolean)) {
            setStatus(
              !grants[0] && !grants[1] ? "both" : !grants[0] ? "mic" : "access",
            );
            return;
          }
        } else refreshDevices();
        const result = await startVoice();
        if (id === ticket) {
          setStatus(result);
          if (!settings.settings?.bindings?.transcribe?.current_binding?.trim())
            void settings.refreshSettings();
        }
      } catch {
        if (id === ticket) setStatus("permissions");
      }
    };
    void check();
    const interval = window.setInterval(() => {
      if (!document.hidden) void check();
    }, 60000);
    window.addEventListener("focus", check);
    return () => {
      ticket++;
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
    };
  }, [enabled, attempt]);
  return { status, retry, modelError, inventoryChecked };
}
