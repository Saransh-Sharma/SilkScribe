import { VoiceAccess } from "./voiceAccess";
import { useContext, useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Keyboard, Mic, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  checkAccessibilityPermission,
  checkMicrophonePermission,
  requestAccessibilityPermission,
  requestMicrophonePermission,
} from "tauri-plugin-macos-permissions-api";
import { useOsType } from "@/hooks/useOsType";
import { useSettings } from "@/hooks/useSettings";
import { getTranslatedModelName } from "@/lib/utils/modelTranslation";
import { selectOnboardingModel } from "@/lib/utils/onboardingModel";
import { useModelStore } from "@/stores/modelStore";
import { RevealCard } from "@/ui/rare/RevealCard";
import ModelCard from "../onboarding/ModelCard";
import { PushToTalk } from "../settings/PushToTalk";
import { ShortcutInput } from "../settings/ShortcutInput";
import { SettingsGroup } from "../ui/SettingsGroup";

const permissions = {
  microphone: {
    icon: Mic,
    check: checkMicrophonePermission,
    request: requestMicrophonePermission,
  },
  accessibility: {
    icon: Keyboard,
    check: checkAccessibilityPermission,
    request: requestAccessibilityPermission,
  },
};

interface SetupProps {
  onHome: () => void;
  onClose: () => void;
  onEnabled?: () => void;
  onRecheck: () => void;
  onEngines: () => void;
  ready: boolean;
  shortcut: string;
}

function PermissionRow({
  kind,
  onRecheck,
}: {
  kind: keyof typeof permissions;
  onRecheck: () => void;
}) {
  const { t } = useTranslation();
  const { icon: Icon, check, request } = permissions[kind];
  const [status, setStatus] = useState<
    "checking" | "needed" | "granted" | "error"
  >("checking");
  const [requesting, setRequesting] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const sequence = useRef(0);
  const verify = useCallback(async () => {
    const ticket = ++sequence.current;
    try {
      const granted = await check();
      if (ticket === sequence.current)
        setStatus(granted ? "granted" : "needed");
    } catch {
      if (ticket === sequence.current) setStatus("error");
    }
  }, [check]);
  useEffect(() => {
    void verify();
    window.addEventListener("focus", verify);
    return () => {
      sequence.current++;
      window.removeEventListener("focus", verify);
    };
  }, [verify]);

  const ask = async () => {
    setRequesting(true);
    setAttempted(true);
    try {
      await request();
      await verify();
      onRecheck();
    } catch {
      setStatus("error");
    } finally {
      setRequesting(false);
    }
  };
  return (
    <div className="voice-access">
      <Icon size={17} aria-hidden />
      <div>
        <strong>{t(`onboarding.progress.${kind}`)}</strong>
        <p>
          {kind === "microphone"
            ? t("voice.micHelp", "Capture speech for dictation.")
            : t("onboarding.permissions.accessibility.description")}
        </p>
        {(attempted || status === "error") && status !== "granted" && (
          <p role="status">{t(`onboarding.permissions.${kind}.manualHint`)}</p>
        )}
      </div>
      {status === "granted" ? (
        <span className="voice-ready">
          <Check size={15} aria-hidden />
          {t("onboarding.permissions.shared.statuses.granted")}
        </span>
      ) : (
        <button
          className="ws-secondary"
          onClick={() => void ask()}
          disabled={requesting || status === "checking"}
        >
          {requesting
            ? t("onboarding.permissions.shared.openingPrompt")
            : status === "checking"
              ? t("onboarding.permissions.shared.statuses.checking")
              : t(`onboarding.permissions.${kind}.primaryAction`)}
        </button>
      )}
    </div>
  );
}

// Preserve the selected engine when access alone needs attention. Downloads
// and switching engines require a deliberate click, even on a clean profile.
export function VoiceEngine({ onEngines }: Pick<SetupProps, "onEngines">) {
  const { t } = useTranslation();
  const { settings, refreshSettings } = useSettings();
  const osType = useOsType();
  const {
    models,
    currentModel,
    downloadProgress,
    downloadStats,
    downloadErrors,
    downloadingModels,
    extractingModels,
    downloadModel,
    selectModel,
    cancelDownload,
    loading,
  } = useModelStore();
  const [switching, setSwitching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const selected = currentModel || settings?.selected_model || "";
  const model =
    models.find((item) => item.is_downloaded && item.id === selected) ??
    models.find((item) => item.is_downloaded) ??
    selectOnboardingModel(models, selected, navigator.language, { osType });
  const select = async (id: string) => {
    setSwitching(true);
    const ok = await selectModel(id);
    setFailed(!ok);
    if (ok) await refreshSettings();
    setSwitching(false);
  };
  const download = async (id: string) => {
    setPending(true);
    await downloadModel(id);
    setPending(false);
  };

  return (
    <section className="voice-engine">
      <header className="voice-heading">
        <h2>{t("voice.engine", "Dictation engine")}</h2>
        <button className="ws-text-button" onClick={onEngines}>
          {t("voice.allEngines", "All engines")}
        </button>
      </header>
      {model?.is_downloaded &&
      !extractingModels[model.id] &&
      !downloadingModels[model.id] ? (
        <div className="voice-access voice-access-list">
          <div>
            <strong>{getTranslatedModelName(model, t)}</strong>
          </div>
          {model.id === selected ? (
            <span className="voice-ready">
              <Check size={15} aria-hidden />
              {t("modelSelector.active")}
            </span>
          ) : (
            <button
              className="ws-secondary"
              disabled={switching}
              onClick={() => void select(model.id)}
            >
              {switching
                ? t("modelSelector.switching")
                : t("workspace.libraryTools.select")}
            </button>
          )}
        </div>
      ) : model ? (
        <ModelCard
          model={model}
          status={
            extractingModels[model.id]
              ? "extracting"
              : downloadingModels[model.id]
                ? "downloading"
                : downloadErrors[model.id]
                  ? "error"
                  : "downloadable"
          }
          onSelect={(id) => void select(id)}
          onDownload={(id) => void download(id)}
          onCancel={(id) => void cancelDownload(id)}
          disabled={pending || switching}
          downloadProgress={downloadProgress[model.id]?.percentage}
          downloadSpeed={downloadStats[model.id]?.speed}
          downloadBytes={downloadProgress[model.id]}
        />
      ) : (
        <p role="status">
          {loading
            ? t("onboarding.permissions.shared.statuses.checking")
            : t("onboarding.setup.errors.loadModels")}
        </p>
      )}
      {failed && <p role="alert">{t("onboarding.setup.errors.selectModel")}</p>}
    </section>
  );
}

export function VoiceSetup({
  onHome,
  onClose,
  onEnabled,
  onRecheck,
  onEngines,
  ready,
  shortcut,
}: SetupProps) {
  const { t } = useTranslation();
  const osType = useOsType();
  const { settings } = useSettings();
  const access = useContext(VoiceAccess);
  const [attempt, setAttempt] = useState(0);
  const [practice, setPractice] = useState("");
  const enabled = useRef(false);
  useEffect(() => {
    if (ready && !enabled.current) {
      enabled.current = true;
      onEnabled?.();
    }
  }, [ready, onEnabled]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing)
        return;
      onClose();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose]);

  return (
    <section
      className="voice-setup"
      aria-label={t("voice.setup", "Voice typing setup")}
    >
      <div className="voice-heading">
        <button autoFocus className="ws-text-button" onClick={onHome}>
          <ArrowLeft size={15} aria-hidden />
          {t("voice.back", "Back to meetings")}
        </button>
        {!ready && (
          <button
            className="ws-text-button"
            onClick={() => {
              setAttempt((n) => n + 1);
              onRecheck();
            }}
          >
            <RefreshCw size={14} aria-hidden />
            {t("onboarding.permissions.shared.checkAgain")}
          </button>
        )}
      </div>
      {!ready ? (
        <>
          {osType === "macos" && (
            <div
              className="voice-access-list"
              key={attempt + ":" + (access?.status ?? "")}
            >
              <PermissionRow kind="microphone" onRecheck={onRecheck} />
              <PermissionRow kind="accessibility" onRecheck={onRecheck} />
            </div>
          )}
          {access?.status === "shortcut" && (
            <p className="ws-alert" role="alert">
              {t(
                "setupFix.shortcut",
                "The shortcut could not start. Check Accessibility and other apps using this key, then choose Check again.",
              )}
            </p>
          )}
          {access?.status === "input" && (
            <p className="ws-alert" role="alert">
              {t(
                "setupFix.input",
                "Text insertion could not start. Check Accessibility, then choose Check again.",
              )}
            </p>
          )}
          {access?.status === "shortcut" && (
            <ShortcutInput shortcutId="transcribe" descriptionMode="inline" />
          )}
          <VoiceEngine onEngines={onEngines} />
        </>
      ) : (
        <>
          <SettingsGroup title={t("onboarding.shortcut.title")}>
            <ShortcutInput
              shortcutId="transcribe"
              grouped
              descriptionMode="inline"
            />
            <PushToTalk grouped />
          </SettingsGroup>
          {shortcut && (
            <div className="voice-practice">
              <label>
                <strong>{t("onboarding.practice.title")}</strong>
                <span>
                  {t(
                    settings?.push_to_talk === false
                      ? "onboarding.practice.descriptionToggle"
                      : "onboarding.practice.description",
                    { shortcut },
                  )}
                </span>
                <textarea
                  rows={3}
                  value={practice}
                  onChange={(event) => setPractice(event.target.value)}
                  placeholder={t("onboarding.practice.placeholder")}
                />
              </label>
              <RevealCard
                key={shortcut}
                answer={shortcut}
                label={t("rare.shortcutQuiz", "Remember your shortcut?")}
                revealLabel={t("rare.revealShortcut", "Show shortcut")}
              />
            </div>
          )}
          <button className="ws-primary" onClick={onClose}>
            {t("workspace.done")}
          </button>
        </>
      )}
    </section>
  );
}
