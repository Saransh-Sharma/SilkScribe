import { useContext } from "react";
import { ArrowUpRight, FolderPlus, Mic } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/hooks/useSettings";
import { useModelStore } from "@/stores/modelStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { VoiceAccess } from "./voiceAccess";
import "./setupHints.css";

export function VoiceHint({ onOpen }: { onOpen?: () => void }) {
  const access = useContext(VoiceAccess);
  const { t } = useTranslation();
  const { settings } = useSettings();
  const current =
    useModelStore((s) => s.currentModel) || settings?.selected_model;
  const installed = useModelStore(
    (s) => s.models.find((m) => m.id === current)?.is_downloaded,
  );

  if (!access || !settings || access.status === "checking") return null;
  const missing = [];
  if (access.status === "both" || access.status === "mic")
    missing.push(t("onboarding.progress.microphone"));
  if (access.status === "both" || access.status === "access")
    missing.push(t("onboarding.progress.accessibility"));
  const binding = settings.bindings?.transcribe?.current_binding?.trim();
  if (!binding) missing.push(t("setupFix.key", "Choose a shortcut"));

  if (access.modelError)
    missing.push(
      t(
        "setupFix.inventory",
        "Check the voice model folder and available disk space",
      ),
    );
  else if (
    !current ||
    installed === false ||
    (installed === undefined && access.status === "ready")
  )
    missing.push(t("setupFix.model", "Choose a downloaded voice model"));
  if (access.status === "shortcut")
    missing.push(t("setupFix.bindFailed", "Shortcut registration failed"));
  if (access.status === "input")
    missing.push(t("setupFix.pasteFailed", "Text insertion is unavailable"));
  if (access.status === "permissions")
    missing.push(t("setupFix.checkFailed", "Check macOS access again"));
  if (!missing.length) return null;
  return (
    <div className="fn-hint" role="status">
      <Mic size={16} aria-hidden />
      <div>
        <strong>{t("setupFix.voice", "Finish voice typing setup")}</strong>
        <small>{missing.join(" · ")}</small>
      </div>
      {onOpen && (
        <button type="button" className="ws-text-button" onClick={onOpen}>
          {t("setupFix.voiceButton", "Review setup")}{" "}
          <ArrowUpRight size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

export function FolderHint({
  onOpen,
  home,
  error,
  retry,
}: {
  onOpen: () => void;
  home: boolean;
  error: boolean;
  retry: () => void;
}) {
  const { t } = useTranslation();
  if (error)
    return (
      <div role="status" className="fn-hint">
        <FolderPlus size={16} aria-hidden />
        <div>
          {t(
            "setupFix.folderError",
            "Folder shortcuts could not refresh. Your notes are unchanged.",
          )}
        </div>
        <button className="ws-text-button" onClick={retry}>
          {t("onboarding.permissions.shared.checkAgain")}
        </button>
      </div>
    );
  return (
    <div className="fn-hint">
      <FolderPlus size={16} aria-hidden />
      <div>
        <strong>{t("setupFix.folder", "No folder shortcuts yet")}</strong>
        <small>
          {t(
            "setupFix.folderHelp",
            "File a note to add its folder to the sidebar.",
          )}
        </small>
      </div>
      <button type="button" className="ws-text-button" onClick={onOpen}>
        {home
          ? t("desktop.folders")
          : t("setupFix.file", "Create and file a note")}{" "}
        <ArrowUpRight size={14} aria-hidden />
      </button>
    </div>
  );
}

export function AudioHint({ onOpen }: { onOpen?: () => void }) {
  const { t } = useTranslation();
  const { inputStatus, outputStatus, audioDevices, outputDevices, settings } =
    useSettingsStore();
  const access = useContext(VoiceAccess);
  // On Home the permission action takes precedence. Audio settings still
  // report discovery failures, including unavailable output devices.
  if (
    onOpen &&
    access &&
    ["checking", "mic", "both", "permissions"].includes(access.status)
  )
    return null;
  const missing = (
    name: string | null | undefined,
    devices: typeof audioDevices,
  ) =>
    name &&
    name.toLowerCase() !== "default" &&
    !devices.some((d) => d.name === name);
  const failed = inputStatus === "error" || outputStatus === "error";
  if (
    !failed &&
    !(
      inputStatus === "ready" &&
      (audioDevices.length === 1 ||
        missing(settings?.selected_microphone, audioDevices) ||
        missing(settings?.clamshell_microphone, audioDevices))
    ) &&
    !(
      outputStatus === "ready" &&
      missing(settings?.selected_output_device, outputDevices)
    )
  )
    return null;
  return (
    <div className="fn-hint" role="status">
      <Mic size={16} aria-hidden />
      <div>
        {failed
          ? t(
              "setupFix.deviceError",
              "Some devices could not be listed. Reconnect them and refresh.",
            )
          : t(
              "setupFix.deviceMissing",
              "An audio device is unavailable. Reconnect it or select another device.",
            )}
      </div>
      {onOpen && (
        <button type="button" className="ws-text-button" onClick={onOpen}>
          {t("setupFix.audio", "Review audio")}
        </button>
      )}
    </div>
  );
}
