import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useContext,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { isTauri } from "@tauri-apps/api/core";
import { requestMicrophonePermission } from "tauri-plugin-macos-permissions-api";
import { ArrowRight, Check, Play, Pause, RotateCw } from "lucide-react";
import type { Gesture, State } from "botijo-site/react";
import type { Document as Meeting } from "@/bindings";
import { useSettingsStore } from "@/stores/settingsStore";
import { useModelStore } from "@/stores/modelStore";
import { useOsType } from "@/hooks/useOsType";
import { formatKeyCombination } from "@/lib/utils/keyboard";
import { Portrait } from "../field/Portrait";
import { useMovement } from "../field/movement";
import { commands } from "@/bindings";
import { VoiceAccess } from "./voiceAccess";
import { VoiceEngine } from "./VoiceSetup";
import "./firstLight.css";

export type Cue = { pose: State; gesture: Gesture; dance?: boolean };
type Step = {
  id: string;
  label: string;
  done: boolean;
  title: string;
  body: string;
  action: string;
  pose: State;
};

// Keep the portrait mounted as the current task changes. Timers belong to a
// particular interaction so that a late blink never masks an error or a save.
export function Landscape({
  voice = false,
  identity = "self",
  mine = true,
  celebrate = false,
  pose,
  signal,
  children,
}: {
  voice?: boolean;
  identity?: string;
  mine?: boolean;
  celebrate?: boolean;
  pose: State;
  signal?: Cue;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const host = useRef<HTMLElement>(null);
  const moving = useMovement(host);
  const [cue, setCue] = useState<Cue>();
  const [encore, setEncore] = useState(false);
  const react = useCallback(
    (pose: State, gesture: Gesture) => setCue({ pose, gesture }),
    [],
  );
  useEffect(() => {
    if (celebrate) {
      setEncore(true);
      setCue({ pose: "excited", gesture: "cheer", dance: true });
    } else setEncore(false);
  }, [celebrate]);
  useEffect(() => {
    if (!celebrate) {
      setCue(signal);
      setEncore(!!signal?.dance);
    }
  }, [signal, celebrate]);
  useEffect(() => {
    if (!cue) return;
    const id = window.setTimeout(
      () => {
        setCue(undefined);
        setEncore(false);
      },
      cue.dance ? 4100 : 990,
    );
    return () => window.clearTimeout(id);
  }, [cue]);
  return (
    <section
      ref={host}
      className={
        "first-light" +
        (voice ? " voice-valley" : "") +
        (moving ? " is-moving" : "") +
        (encore ? " dancing" : "")
      }
      aria-label={t("firstLight.setup", "First light setup")}
      data-mood={cue?.pose ?? pose}
      onPointerOver={(e) => {
        const button = (e.target as HTMLElement).closest("button");
        if (
          button &&
          !(
            e.relatedTarget instanceof Node && button.contains(e.relatedTarget)
          ) &&
          !encore &&
          !cue
        )
          react("listening", "wink");
      }}
      onFocusCapture={(e) => {
        if (e.target.matches(":focus-visible") && !encore)
          react("listening", "nod");
      }}
      onClickCapture={(e) => {
        if ((e.target as HTMLElement).closest("button") && !encore)
          react("happy", "nod");
      }}
      onChangeCapture={() => react("working", "shine")}
    >
      <div className="fl-valley">
        <div className="fl-birds" aria-hidden>
          {[0, 1, 2].map((i) => (
            <svg key={i} viewBox="0 0 30 14">
              <path
                d="M1 3Q12 2 15 11Q18 2 29 3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          ))}
        </div>
        <div className="fl-orbit">
          <Portrait
            mine={mine}
            identity={identity}
            size={voice ? 90 : 124}
            pose={cue?.pose ?? pose}
            reaction={cue}
            interactive
            label={
              mine
                ? t("field.avatar")
                : t("firstLight.guest", "Speaker portrait")
            }
            onClick={() => react("happy", "wink")}
          />
        </div>
        {encore && (
          <div className="fl-petals" aria-hidden>
            {Array.from({ length: 22 }, (_, i) => (
              <i
                key={i}
                style={{
                  transform: "rotate(" + i * 137.5 + "deg)",
                  animationDelay: (i % 7) * 0.104 + "s",
                }}
              />
            ))}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

export function useFirstLight() {
  const { t } = useTranslation();
  const os = useOsType();
  const access = useContext(VoiceAccess);
  const { settings, inputStatus, audioDevices } = useSettingsStore();
  const current =
    useModelStore((s) => s.currentModel) || settings?.selected_model;
  const selected = useModelStore((s) => s.models.find((m) => m.id === current));

  const status = access?.status;
  const mic = !!status && !["mic", "both", "permissions"].includes(status);
  const ax =
    !!status && !["access", "both", "permissions", "input"].includes(status);
  const key = settings?.bindings?.transcribe?.current_binding?.trim();
  const [deviceMissing, missing] = useState(false);
  useEffect(() => {
    if (inputStatus === "loading" || inputStatus === "idle") return;
    const names = [
      settings?.selected_microphone,
      settings?.clamshell_microphone,
    ];
    missing(
      inputStatus === "error" ||
        audioDevices.length === 1 ||
        names.some(
          (name) =>
            !!name &&
            name.toLowerCase() !== "default" &&
            !audioDevices.some((d) => d.name === name),
        ),
    );
  }, [
    audioDevices,
    inputStatus,
    settings?.selected_microphone,
    settings?.clamshell_microphone,
  ]);
  const steps: Step[] = [
    {
      id: "microphone",
      label: t("onboarding.progress.microphone"),
      done: mic,
      title: t("firstLight.listen", "Let your Mac listen."),
      body: t(
        "a1Voice.mic",
        "To type by voice, give SilkScribe access to your microphone.",
      ),
      action: t("onboarding.permissions.microphone.primaryAction"),
      pose: "listening",
    },
    {
      id: "accessibility",
      label: t("onboarding.progress.accessibility"),
      done: ax,
      title: t("firstLight.insert", "Put words at your cursor."),
      body:
        status === "input"
          ? t("setupFix.input")
          : t(
              "firstLight.paste",
              "Turn on SilkScribe in Accessibility to type in other apps.",
            ),
      action: t("postcard.openAccess", "Open Accessibility settings"),
      pose: "writing",
    },
    {
      id: "model",
      label: t("firstLight.model", "Voice model"),
      done:
        !!current &&
        !access?.modelError &&
        !!selected?.is_downloaded &&
        !selected.is_downloading,
      title: t("a1Voice.engine", "Choose a voice model."),
      body: access?.modelError
        ? t("setupFix.inventory")
        : t(
            "a1Voice.local",
            "Download once to transcribe offline on this Mac.",
          ),
      action: t("voice.allEngines", "All engines"),
      pose: "reading",
    },
    {
      id: "shortcut",
      label: t("firstLight.key", "Shortcut"),
      done: !!key && status !== "shortcut",
      title: t("firstLight.shortcut", "Choose your key."),
      body:
        status === "shortcut"
          ? key
            ? t(
                "a1Voice.conflict",
                "SilkScribe can’t use {{key}}. Check Accessibility or choose another shortcut.",
                { key: formatKeyCombination(key, os) },
              )
            : t("setupFix.shortcut")
          : t(
              "firstLight.keyHint",
              "Choose a shortcut for voice typing in Settings → Dictation.",
            ),
      action: t("firstLight.edit", "Edit shortcut"),
      pose: "thinking",
    },
  ];
  if (mic && deviceMissing)
    steps.push({
      id: "audio",
      label: t("workspace.settingsTabs.audio"),
      done: false,
      title: t("firstLight.sound", "Find your microphone."),
      body: t("setupFix.deviceMissing"),
      action: t("setupFix.audio"),
      pose: "searching",
    });
  if (status === "permissions") {
    steps.splice(0, steps.length, {
      id: "check",
      done: false,
      pose: "searching",
      label: t("setupFix.checkFailed"),
      title: t("postcard.unknown", "Couldn’t check access."),
      body: t(
        "postcard.unknownHelp",
        "Try again when your Mac is ready. You can still type or try a sample.",
      ),
      action: t("onboarding.permissions.shared.checkAgain"),
    });
  }
  const pending = steps.filter((s) => !s.done);
  const signature = pending.map((s) => s.id).join(",");
  const valid =
    !!settings && !!access && access.inventoryChecked && status !== "checking";
  // Enter practice on a transition to ready, never on a routine status check.
  const [started, start] = useState(false);
  const [dismissed, dismiss] = useState(false);
  const needed = valid && pending.length > 0;
  const critical = !!signature;
  const previouslyCritical = useRef(critical);
  useEffect(() => {
    if (valid) {
      if (critical && !previouslyCritical.current) dismiss(false);
      previouslyCritical.current = critical;
    }
  }, [valid, critical]);
  const close = useCallback(() => {
    start(false);
    dismiss(true);
  }, []);
  useEffect(() => {
    if (needed && !dismissed) start(true);
    if (valid && !needed && dismissed) {
      dismiss(false);
      start(false);
    }
  }, [needed, dismissed, valid]);
  return {
    access,
    steps,
    signature,
    show: valid && !dismissed && needed,
    justReady: valid && !needed && started && !dismissed,
    close,
    reopen: () => dismiss(false),
  };
}

export function FirstLight({
  guide,
  onSettings,
  onSkip,
  onSample,
  onPractice,
  onReview,
}: {
  guide: ReturnType<typeof useFirstLight>;
  onSettings: (tab: "dictation" | "audio") => void;
  onSkip: () => void;
  onSample: () => void;
  onPractice: () => void;
  onReview?: () => void;
}) {
  const { t } = useTranslation();
  const { steps, access, signature } = guide;
  const [choice, select] = useState("");
  const [cue, send] = useState<Cue>();
  const [requesting, wait] = useState(false);
  const [manual, help] = useState("");
  const step =
    steps.find((s) => s.id === choice && !s.done) ?? steps.find((s) => !s.done);
  const previous = useRef(signature);
  const downloading = useModelStore(
    (s) =>
      Object.keys(s.downloadingModels).length > 0 ||
      Object.keys(s.extractingModels).length > 0,
  );
  const failed = useModelStore(
    (s) => !!s.error || Object.keys(s.downloadErrors).length > 0,
  );
  const retry = access?.retry;
  const status = access?.status;
  const [doneChecking, setDoneChecking] = useState(false);
  useEffect(() => {
    if (signature === previous.current) return;
    const remaining = signature.split(",");
    const improved = previous.current
      .split(",")
      .some((id) => id && !remaining.includes(id));
    previous.current = signature;
    select("");
    help("");
    setDoneChecking(false);
    send(
      improved
        ? { pose: "success", gesture: "hop" }
        : { pose: "confused", gesture: "doubletake" },
    );
  }, [signature]);
  useEffect(() => {
    if (isTauri() && step?.id === "model")
      void useModelStore.getState().initialize();
  }, [step?.id]);
  useEffect(() => {
    if (
      (failed && step?.id === "model") ||
      status === "shortcut" ||
      status === "input" ||
      status === "permissions"
    )
      send({ pose: "error", gesture: "shake" });
    else if (downloading) send({ pose: "working", gesture: "stretch" });
  }, [failed, downloading, status, step?.id]);
  async function act() {
    if (!step) return;
    if (step.id === "check") {
      check();
      return;
    }
    if (step.id === "audio" || step.id === "shortcut" || step.id === "model") {
      onSettings(step.id === "audio" ? "audio" : "dictation");
      return;
    }
    wait(true);
    send({ pose: "waiting", gesture: "nod" });
    try {
      if (step.id === "microphone" && manual !== "microphone")
        await requestMicrophonePermission();
      else {
        const result = await commands.openVoicePrivacy(
          step.id === "microphone",
        );
        if (result.status === "error") throw Error(result.error);
      }
      help(step.id);
      setDoneChecking(true);
      retry?.();
    } catch {
      help(step.id);
      send({ pose: "error", gesture: "shake" });
    } finally {
      wait(false);
    }
  }
  const check = () => {
    setDoneChecking(true);
    retry?.();
    send({ pose: "searching", gesture: "stretch" });
  };
  useEffect(() => {
    if (!doneChecking) return;
    const id = window.setTimeout(() => {
      send({ pose: "error", gesture: "shake" });
      setDoneChecking(false);
      help(step?.id ?? "");
    }, 1200);
    return () => window.clearTimeout(id);
  }, [doneChecking, step?.id]);
  const complete = !step;
  const celebrate = complete;
  const issue = step?.id === "accessibility" || step?.id === "microphone";
  const showManual = issue && manual === step?.id;
  const body = showManual
    ? manual === "accessibility"
      ? t(
          "postcard.add",
          "Turn on SilkScribe in Accessibility. If it’s missing, click + and select SilkScribe from Applications.",
        )
      : t("onboarding.permissions.microphone.manualHint")
    : step?.body;
  return (
    <Landscape
      voice
      signal={cue}
      celebrate={celebrate}
      pose={
        complete
          ? "success"
          : requesting
            ? "waiting"
            : downloading && step?.id === "model"
              ? "working"
              : showManual
                ? "confused"
                : step.pose
      }
    >
      <div className="fl-content">
        <div className="sr-only">
          {t("workspace.personal.voiceTyping")} ·{" "}
          {t("firstLight.progress", "{{done}} of {{total}} ready", {
            done: steps.filter((s) => s.done).length,
            total: steps.length,
          })}
        </div>
        <div
          className="fl-nav"
          role="group"
          aria-label={t("workspace.personal.voiceTyping")}
        >
          {steps.map((s, i) => (
            <button
              key={s.id}
              data-complete={s.done}
              disabled={requesting}
              aria-current={s.id === step?.id ? "step" : undefined}
              onClick={() => {
                if (!s.done) {
                  select(s.id);
                  send({ pose: s.pose, gesture: "wiggle" });
                  return;
                }
                if (s.id === "microphone") onSettings("audio");
                else onSettings("dictation");
              }}
            >
              <span>
                {s.done ? (
                  <Check size={13} aria-label={t("workspace.stage.complete")} />
                ) : (
                  i + 1
                )}
              </span>
              {s.label}
            </button>
          ))}
        </div>
        <div aria-live="polite" aria-atomic="true">
          <h1>{step?.title ?? t("firstLight.ready", "You’re ready.")}</h1>
          <p>
            {body ??
              t(
                "firstLight.complete",
                "Try your shortcut in the practice field, or go back to your notebook.",
              )}
          </p>
        </div>
        {step?.id === "model" && !access?.modelError && (
          <VoiceEngine firstRun onEngines={() => onSettings("dictation")} />
        )}
        <div className="fl-actions">
          {complete ? (
            <button className="fl-cta" onClick={onPractice}>
              {t("voice.practice", "Try your shortcut")}
              <ArrowRight size={16} />
            </button>
          ) : (
            <button
              className={
                step.id === "model" && !access?.modelError
                  ? "fl-link"
                  : "fl-cta"
              }
              disabled={requesting}
              onClick={() => void act()}
            >
              {requesting
                ? t("onboarding.permissions.shared.openingPrompt")
                : manual === "microphone" && step.id === "microphone"
                  ? t("postcard.openMic", "Open Microphone settings")
                  : step.action}
              <ArrowRight size={16} />
            </button>
          )}
          {!complete && step.id !== "check" && (
            <button className="fl-link" disabled={requesting} onClick={check}>
              <RotateCw size={14} />
              {t("onboarding.permissions.shared.checkAgain")}
            </button>
          )}
        </div>
        <div className="fl-exits">
          <button className="fl-link" onClick={onSample}>
            {t("postcard.sample", "Use a sample")}
          </button>
          {onReview && (
            <button className="fl-link" onClick={onReview}>
              {t("firstLight.all", "All voice controls and history")}
            </button>
          )}
          <button className="fl-link" onClick={onSkip}>
            {t("postcard.later", "Not now")}
          </button>
        </div>
      </div>
    </Landscape>
  );
}

export function SpeakerLight({
  doc,
  self,
  identify,
  playing,
  active,
  preview,
  pause,
  onEdit,
  failed,
}: {
  doc: Meeting;
  self: string | null;
  identify: (id: string) => void;
  playing: boolean;
  active: string | null;
  preview?: (at: number) => void;
  pause: () => void;
  onEdit: () => void;
  failed: boolean;
}) {
  const { t } = useTranslation();
  const [choice, set] = useState("");
  const [cue, send] = useState<Cue>();
  const [confirmed, confirm] = useState(false);
  const speakers = doc.speakers;
  const speaker =
    speakers.find((s) => s.id === (playing && active ? active : choice)) ??
    speakers[0];
  const turn = doc.segments.find((segment) => segment.speaker === speaker?.id);
  const mine = self === speaker?.id;
  const complete = confirmed && !!self;
  useEffect(() => {
    if (failed) send({ pose: "error", gesture: "shake" });
  }, [failed]);
  const select = (id: string) => {
    pause();
    set(id);
    send({ pose: "listening", gesture: "hop" });
  };
  return (
    <Landscape
      identity={speaker ? doc.id + ":" + speaker.id : "self"}
      mine={!speaker || mine}
      signal={cue}
      pose={playing ? "speaking" : mine ? "happy" : "listening"}
      celebrate={complete && mine}
    >
      <div className="fl-content">
        <div className="fl-count">
          {t("firstLight.labels", "Speaker labels")} ·{" "}
          {speaker?.name ?? t("firstLight.none", "No labels yet")}
        </div>
        <h2>
          {!speaker
            ? t("firstLight.start", "Name your first speaker.")
            : mine
              ? t("firstLight.you", "That’s you.")
              : t("firstLight.who", "Which voice is yours?")}
        </h2>
        <p>
          {!speaker
            ? t("workspace.noSpeakers")
            : mine
              ? t(
                  "firstLight.linked",
                  "Your portrait follows this voice in this meeting. You can undo it anytime.",
                )
              : t(
                  "firstLight.follow",
                  "Follow the transcript, then link your portrait to one voice. This stays with this meeting.",
                )}
        </p>
        {turn && (
          <div className="fl-sample">
            {preview && (
              <button
                className="fl-play"
                aria-label={
                  playing
                    ? t("firstLight.pause", "Pause")
                    : t("firstLight.play", "Play this voice")
                }
                onClick={() => {
                  if (playing) pause();
                  else preview(turn.start);
                  send({ pose: playing ? "idle" : "speaking", gesture: "nod" });
                }}
              >
                {playing ? <Pause size={15} /> : <Play size={15} />}
              </button>
            )}
            <q>{turn.text}</q>
          </div>
        )}
        <div className="fl-actions">
          {speaker && (
            <button
              className="fl-cta"
              onClick={() => {
                pause();
                set(speaker.id);
                confirm(!mine);
                identify(speaker.id);
                send({ pose: "happy", gesture: mine ? "bow" : "shine" });
              }}
            >
              {t(mine ? "field.unset" : "field.set")}
              <Check size={16} />
            </button>
          )}
          {speakers.length > 1 && (
            <button
              className="fl-link"
              onClick={() =>
                select(
                  speakers[(speakers.indexOf(speaker) + 1) % speakers.length]
                    .id,
                )
              }
            >
              {t("firstLight.next", "Next voice")}
              <ArrowRight size={14} />
            </button>
          )}
          <button className={speaker ? "fl-link" : "fl-cta"} onClick={onEdit}>
            {t("firstLight.manage", "Manage speakers")}
          </button>
        </div>
        {!!speaker && (
          <div className="fl-nav">
            {speakers.map((s, i) => (
              <button
                key={s.id}
                aria-current={speaker.id === s.id ? "step" : undefined}
                onClick={() => select(s.id)}
              >
                <span>{s.id === self ? <Check size={13} /> : i + 1}</span>
                {s.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </Landscape>
  );
}
