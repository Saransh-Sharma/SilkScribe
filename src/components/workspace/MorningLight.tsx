import {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type MutableRefObject,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  AudioLines,
  ChevronDown,
  Cloud,
  History,
  Mic,
  NotebookPen,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useModelStore } from "@/stores/modelStore";
import { useSettings } from "@/hooks/useSettings";
import { cloudCleanupProvider } from "@/lib/utils/privacy";
import { getTranslatedModelName } from "@/lib/utils/modelTranslation";
import { MicrophoneSelector } from "../settings/MicrophoneSelector";
import { PushToTalk } from "../settings/PushToTalk";
import { ShortcutInput } from "../settings/ShortcutInput";
import { SettingsGroup } from "../ui/SettingsGroup";
import { Landscape, type Cue } from "./FirstLight";
import "./morningLight.css";

const reactions = {
  recording: { pose: "listening", gesture: "nod" },
  locked: { pose: "listening", gesture: "hop" },
  transcribing: { pose: "thinking", gesture: "stretch" },
  processing: { pose: "working", gesture: "shine" },
  success: { pose: "success", gesture: "cheer", dance: true },
  error: { pose: "error", gesture: "shake" },
  empty: { pose: "confused", gesture: "doubletake" },
  cancelled: { pose: "idle", gesture: "bow" },
} satisfies Record<string, Cue>;
type Phase = keyof typeof reactions | "ready";

export function MorningLight({
  shortcut,
  onClose,
  onHome,
  onSettings,
  onEnabled,
  text,
  write,
  onSuccess,
  onShowCard,
  caret,
  onSample,
  onGuide,
}: {
  shortcut: string;
  text: string;
  write: (v: string) => void;
  onSuccess: () => void;
  onShowCard?: () => void;
  caret: MutableRefObject<{ start: number; end: number } | null>;
  onSample: () => void;
  onGuide: () => void;
  onClose: () => void;
  onHome: () => void;
  onSettings: (tab: "dictation" | "ai") => void;
  onEnabled?: () => void;
}) {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const input = useRef<HTMLTextAreaElement>(null);
  const [editing, edit] = useState(false);
  const beforeTake = useRef<{ value: string; inserted: boolean } | null>(null);
  const [delivered, confirm] = useState(false);
  const [phase, setPhase] = useState<Phase>("ready");
  const [signal, send] = useState<Cue>();
  const model = useModelStore((s) =>
    s.models.find((m) => m.id === (s.currentModel || settings?.selected_model)),
  );
  const mic = settings?.selected_microphone;
  const cloud = cloudCleanupProvider(settings);
  const hold = settings?.push_to_talk !== false;
  const handsFree = hold && settings?.tap_to_lock;
  const [missed, miss] = useState(false);
  const enabled = useRef(false);
  // A native success event can also mean clipboard-only delivery. A real take
  // and a changed practice field must both arrive, in either order.
  useEffect(() => {
    if (phase !== "success" || beforeTake.current === null) return;
    if (
      beforeTake.current.inserted &&
      text.trim() &&
      beforeTake.current.value !== text
    ) {
      beforeTake.current = null;
      confirm(true);
      if (!enabled.current) {
        enabled.current = true;
        onEnabled?.();
      }
      onSuccess();
    }
  }, [phase, text, onEnabled, onSuccess]);
  useEffect(() => {
    if (phase !== "success" || beforeTake.current === null) return;
    const take = beforeTake.current;
    const timer = window.setTimeout(() => {
      if (beforeTake.current !== take) return;
      beforeTake.current = null;
      miss(true);
      setPhase("error");
      send({ ...reactions.error });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [phase]);
  useLayoutEffect(() => {
    const field = input.current;
    if (editing || !field) return;
    const { start, end } = caret.current ?? {
      start: field.value.length,
      end: field.value.length,
    };
    field.setSelectionRange(start, end);
    if (document.hasFocus()) field.focus({ preventScroll: true });
    return () => {
      caret.current = { start: field.selectionStart, end: field.selectionEnd };
    };
  }, [editing, caret]);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (
        e.key === "Escape" &&
        !e.isComposing &&
        !e.defaultPrevented &&
        !editing &&
        !["recording", "locked", "processing", "transcribing"].includes(phase)
      )
        onClose();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [phase, onClose, editing]);
  useEffect(() => {
    // Only follow a take started in the practice field. Never move the
    // insertion point on a global shortcut in another app.
    let current = false,
      disposed = false;
    const abandon = () => {
      if (!beforeTake.current) return;
      current = false;
      beforeTake.current = null;
      setPhase("ready");
      send(undefined);
    };
    const field = input.current;
    field?.addEventListener("blur", abandon);
    window.addEventListener("blur", abandon);
    const sub = listen<string>("dictation-phase", ({ payload }) => {
      if (disposed || !Object.prototype.hasOwnProperty.call(reactions, payload))
        return;
      const next = payload as keyof typeof reactions;
      if (next === "recording" || next === "error")
        current =
          document.hasFocus() && document.activeElement === input.current;
      if (!current) return;
      if (next === "recording") {
        beforeTake.current = {
          value: input.current?.value ?? "",
          inserted: false,
        };
        confirm(false);
        miss(false);
      }
      if (!document.hasFocus() || document.activeElement !== input.current) {
        abandon();
        return;
      }
      // Edits made while speaking belong to the draft. Only count input
      // that arrives after this take has moved on to transcription.
      if (next === "transcribing") {
        beforeTake.current = {
          value: input.current?.value ?? "",
          inserted: false,
        };
      }
      if (["error", "empty", "cancelled"].includes(next))
        beforeTake.current = null;
      setPhase(next);
      send(next === "success" ? undefined : { ...reactions[next] });
      if (["success", "error", "cancelled", "empty"].includes(next))
        current = false;
    }).catch(() => undefined);
    return () => {
      disposed = true;
      field?.removeEventListener("blur", abandon);
      window.removeEventListener("blur", abandon);
      void sub.then((off) => off?.());
    };
  }, [editing]);
  const live = phase === "recording" || phase === "locked";
  const busy =
    phase === "transcribing" ||
    phase === "processing" ||
    (phase === "success" && !delivered);
  const failure = phase === "error" || phase === "empty";
  const heading = {
    ready: t("morning.ready"),
    recording: t("morning.listening"),
    locked: t("morning.listening"),
    processing: t("morning.typing"),
    transcribing: t("morning.typing"),
    cancelled: t("morning.cancelled"),
    success: t("morning.success"),
    empty: t("morning.empty"),
    error: t("morning.error"),
  }[phase];
  const instruction = busy
    ? ""
    : live
      ? !hold || phase === "locked"
        ? t("morning.stop")
        : t("morning.release")
      : hold
        ? handsFree
          ? t("morning.handsFree")
          : t("morning.hold")
        : t("morning.press");
  const [before, after] = instruction.split("%key%");
  const toggle = () => {
    edit((v) => !v);
    send(
      editing
        ? { pose: "happy", gesture: "hop" }
        : { pose: "thinking", gesture: "wiggle" },
    );
  };
  return (
    <div className={"morning" + (editing ? " editing" : "")}>
      <Landscape
        voice
        pose={
          editing
            ? "thinking"
            : phase === "ready"
              ? "listening"
              : reactions[phase].pose
        }
        signal={signal}
      >
        <header className="ml-bar">
          <button onClick={onHome} aria-label={t("voice.back")}>
            <ArrowLeft size={16} />
            <span>{t("workspace.personal.voiceTyping")}</span>
          </button>
          <div>
            <button disabled={live || busy} onClick={onGuide}>
              {t("postcard.guide", "Illustrated lessons")}
            </button>
            <button disabled={live || busy} onClick={onClose}>
              <History size={15} />
              {t("morning.recent")}
            </button>
            <button
              aria-expanded={editing}
              onClick={toggle}
              disabled={live || busy}
            >
              <SlidersHorizontal size={15} />
              {t("morning.settings")}
            </button>
          </div>
        </header>
        {editing ? (
          <div className="ml-edit">
            <SettingsGroup title={t("morning.settings")}>
              <ShortcutInput
                shortcutId="transcribe"
                grouped
                descriptionMode="tooltip"
              />
              <PushToTalk grouped descriptionMode="tooltip" />
              <MicrophoneSelector grouped descriptionMode="tooltip" />
            </SettingsGroup>
            <button className="ws-primary" onClick={toggle}>
              {t("workspace.done")}
            </button>
          </div>
        ) : (
          <div className="ml-main">
            <h1 role="status" aria-live="polite">
              {phase === "ready"
                ? t("postcard.prompt", "Say something.")
                : phase === "success" && !delivered
                  ? t("morning.typing")
                  : heading}
            </h1>
            <label id="ml-callout" className="ml-hint" htmlFor="ml-field">
              {busy ? (
                <AudioLines size={24} />
              ) : (
                <>
                  {before}
                  <span>
                    {shortcut.split(" + ").map((key, index) => (
                      <kbd key={index}>{key}</kbd>
                    ))}
                  </span>
                  {after}
                </>
              )}
            </label>
            <div className="voice-practice">
              <textarea
                id="ml-field"
                ref={input}
                value={text}
                dir="auto"
                rows={2}
                aria-label={t("onboarding.practice.title")}
                aria-describedby="ml-callout"
                spellCheck={false}
                placeholder={t("a1Voice.line", "Try “Let’s meet at ten.”")}
                onFocus={() => send({ pose: "listening", gesture: "nod" })}
                onChange={(e) => {
                  if (beforeTake.current) {
                    const type = (e.nativeEvent as InputEvent).inputType;
                    beforeTake.current.inserted = !type?.startsWith("delete");
                  }
                  write(e.target.value);
                  if (!busy && !live) {
                    setPhase("ready");
                    send({ pose: "writing", gesture: "wink" });
                  }
                }}
              />
              <div className="ml-foot">
                {shortcut.toLowerCase() === "fn" &&
                  !text &&
                  phase === "ready" && (
                    <button className="ml-alternate" onClick={toggle}>
                      {t(
                        "postcard.changeKey",
                        "Globe key busy? Change shortcut",
                      )}
                    </button>
                  )}
                {text && !busy && !live && (
                  <button
                    onClick={() => {
                      write("");
                      setPhase("ready");
                      input.current?.focus();
                      send({ pose: "happy", gesture: "spin" });
                    }}
                  >
                    <RotateCcw size={14} />
                    {t("morning.clear")}
                  </button>
                )}
                {text.trim() && onShowCard && !busy && !live && (
                  <button onClick={onShowCard}>
                    <NotebookPen size={14} aria-hidden />
                    {t("postcard.card", "My postcard")}
                  </button>
                )}
                {failure && (
                  <span className="alert" role="status">
                    {missed
                      ? t(
                          "postcard.missed",
                          "No text arrived. Check insertion settings and try again.",
                        )
                      : t("morning.retry")}
                  </span>
                )}
              </div>
            </div>
            <div className="ml-tools">
              <button disabled={live || busy} onClick={onSample}>
                {t("postcard.sample", "Use a sample")}
              </button>
              <button disabled={live || busy} onClick={toggle}>
                <Mic size={15} />
                {mic && mic.toLowerCase() !== "default"
                  ? mic
                  : t("workspace.defaultMicrophone")}
                <ChevronDown size={13} />
              </button>
              <button
                disabled={live || busy}
                onClick={() => onSettings("dictation")}
              >
                <AudioLines size={15} />
                {model ? getTranslatedModelName(model, t) : t("voice.engine")}
                <ChevronDown size={13} />
              </button>
            </div>
            {cloud && (
              <button className="ml-cloud" onClick={() => onSettings("ai")}>
                <Cloud size={15} />
                {t("workspace.cleanupUses", { provider: cloud })}
              </button>
            )}
          </div>
        )}
      </Landscape>
    </div>
  );
}
