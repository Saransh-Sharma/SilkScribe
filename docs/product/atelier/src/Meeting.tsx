import { useEffect, useRef, useState, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  Pause,
  Play,
  Mic,
  Download,
  Bookmark,
  Check,
  ChevronDown,
  Video,
  Square,
  Feather,
  SlidersHorizontal,
  X,
  Lock,
  CalendarDays,
  ArrowLeft,
} from "lucide-react";
import { GlowOrb } from "../../../../src/ui/rare/GlowOrb";
import { recordingSignal } from "../../../../src/meeting-orb/recordingSignal";
import { type Context, type State, type Step } from "./model";
import { Face, Bars, clock } from "./Common";
import { Draft } from "./Voice";
import { launchPassage } from "./Review";
import { prepareCall } from "./FieldNotes";
import "./meeting.css";
type Props = { ctx: Context };
const lines = [
  ["Mira", "We need another day of testing."],
  ["Dev", "The budget is still pending."],
  ["Mira", "Let’s move the launch to Monday."],
  ["Sam", "I’ll send the revised plan by Thursday."],
];
export function currentMoment(s: State): Step {
  if (s.route === "call") return "call";
  if (s.route === "note")
    return s.capture === "error"
      ? "repair"
      : s.capture !== "idle"
        ? "recording"
        : s.job === "ready"
          ? "review"
          : s.audio
            ? "saved"
            : s.mic && s.meetingDone
              ? "prepared"
              : "note";
  if (s.route === "setup" && s.voiceModel && s.mic && s.access && !s.conflict)
    return s.practiced && s.practice && !s.voiceDone ? "postcard" : "practice";
  return s.route;
}
export function useCapture({ s, set, id }: Context) {
  // State belongs to the whole prototype. Leaving the editor never stops the clock.
  const latest = useRef(s);
  latest.current = s;
  const active = s.capture === "recording";
  const lost = !s.mic
    ? "Microphone unavailable"
    : s.source === "both" && !s.system
      ? "Computer audio disconnected"
      : s.fault === "device"
        ? "Microphone disconnected"
        : s.fault === "stale"
          ? "Signal check interrupted"
          : "";
  useEffect(() => {
    if ((active || s.capture === "starting") && lost) {
      set({ capture: "error", reason: lost, gated: false });
      return;
    }
    if (s.capture === "idle" || s.capture === "error" || s.capture === "paused")
      return;
    const timer = setTimeout(
      () => {
        if (active) set({ time: s.time + 1 });
        else if (s.capture === "starting") {
          if (s.fault === "write")
            set({
              capture: "error",
              reason: "Couldn’t write audio",
              fault: "none",
            });
          else
            set({
              capture: "recording",
              ...(id === "A1" &&
              latest.current.personal &&
              !latest.current.title.trim()
                ? { title: "Wednesday recording" }
                : {}),
              written: true,
              reason: "",
              time: Math.max(1, s.time),
              meetingUsed: true,
            });
        } else if (s.capture === "saving") {
          const later = s.finish === "later",
            interrupted = s.finish === "lost";
          set({
            audio: true,
            job:
              later || !latest.current.meetingModel || interrupted
                ? "pending"
                : "running",
            reason: interrupted
              ? "Recording interrupted"
              : later
                ? "Saved for later"
                : !latest.current.meetingModel
                  ? "Transcription model needed"
                  : "",
            capture: "idle",
            fault: "none",
            joined: false,
            screen: false,
            showSetup: false,
            meetingHint: false,
          });
        }
      },
      active ? 1000 : s.capture === "starting" ? 1000 : 530,
    );
    return () => clearTimeout(timer);
  }, [
    s.capture,
    lost,
    s.time,
    s.capture === "starting" && s.fault === "write",
    s.finish,
  ]);
  useEffect(() => {
    if (!s.fetching || !s.online) return;
    const timer = setTimeout(
      () =>
        set(
          s.downloaded >= 90
            ? { meetingModel: true, downloaded: 100, fetching: false }
            : { downloaded: s.downloaded + 10 },
        ),
      280,
    );
    return () => clearTimeout(timer);
  }, [s.fetching, s.online, s.downloaded]);
  useEffect(() => {
    if (s.job !== "running") return;
    const timer = setTimeout(
      () =>
        set(
          s.failJob
            ? { job: "failed", reason: "Transcription stopped", failJob: false }
            : {
                job: "ready",
                meetingDone: true,
                reason: "",
                recapMissing: !!s.failRecap,
                failRecap: false,
              },
        ),
      1350,
    );
    return () => clearTimeout(timer);
  }, [s.job, s.failJob, s.failRecap]);
  useEffect(() => {
    if (s.startup !== "delay") return;
    const timer = setTimeout(() => set({ startup: "error" }), 1200);
    return () => clearTimeout(timer);
  }, [s.startup]);
  useEffect(() => {
    if (s.screen && !s.screenReady) set({ screen: false, screenLost: true });
  }, [s.screenReady, s.screen]);
}
export function Conditions({ ctx: { s, set, go } }: Props) {
  const [open, toggle] = useState(false);
  const [target, attach] = useState<Element | null>(null);
  useLayoutEffect(() => {
    attach(document.querySelector("#conditions"));
  }, []);
  const close = () => toggle(false);
  const many = (keys: Partial<State>) => {
    set(keys);
    close();
  };
  const reminder = () => {
    set({ reminder: true, calendar: true });
    close();
  };
  return target
    ? createPortal(
        <div
          className="control-menu"
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <button
            aria-expanded={open}
            className="g-icon"
            data-test="conditions"
            title="Simulate conditions"
            aria-label="Simulate conditions"
            onClick={() => toggle(!open)}
          >
            <SlidersHorizontal size={16} />
          </button>
          {open && (
            <>
              <button
                tabIndex={-1}
                className="test-scrim"
                aria-label="Dismiss"
                onClick={close}
              />
              <div className="g-pop test-controls">
                <header className="a-mast">
                  <b>Simulate conditions</b>
                  <button onClick={close} aria-label="Close conditions">
                    <X size={15} />
                  </button>
                </header>
                <label>
                  Audio input
                  <select
                    aria-label="Audio condition"
                    value={s.fault}
                    onChange={(e) =>
                      many({ fault: e.target.value as State["fault"] })
                    }
                  >
                    <option value="none">Normal</option>
                    <option value="quiet">Quiet room</option>
                    <option value="silent">Digital silence</option>
                    <option value="device">Mic disconnected</option>
                    <option value="stale">Stale status</option>
                    <option value="write">Fail next write</option>
                  </select>
                </label>
                <button onClick={() => many({ online: !s.online })}>
                  {s.online ? "Go offline" : "Reconnect network"}
                </button>
                <button onClick={() => many({ system: !s.system })}>
                  {s.system
                    ? "Remove computer audio"
                    : "Restore computer audio"}
                </button>
                <button
                  disabled={s.job === "running"}
                  onClick={() =>
                    many({
                      meetingModel: !s.meetingModel,
                      downloaded: s.meetingModel ? 0 : 100,
                      fetching: false,
                    })
                  }
                >
                  {s.meetingModel
                    ? "Remove meeting model"
                    : "Install meeting model"}
                </button>
                {s.screen && (
                  <button onClick={() => many({ screenReady: false })}>
                    Switch shared window
                  </button>
                )}
                <button onClick={() => many({ failJob: !s.failJob })}>
                  {s.failJob
                    ? "Allow transcription"
                    : "Fail next transcription"}
                </button>
                <button onClick={() => many({ failRecap: !s.failRecap })}>
                  {s.failRecap ? "Allow recap" : "Fail next recap"}
                </button>
                <button onClick={reminder} disabled={!s.reminders}>
                  {s.reminders
                    ? "Show Teams reminder"
                    : "Reminders off in Settings"}
                </button>
                <button onClick={() => many({ startup: "delay" })}>
                  Delay & fail settings read
                </button>
                <button
                  onClick={() =>
                    many({
                      meetingDone: false,
                      meetingUsed: false,
                      meetingDismissed: false,
                    })
                  }
                >
                  Show first meeting tips
                </button>
                <button
                  disabled={s.capture !== "idle"}
                  onClick={() =>
                    many({
                      voiceDone: false,
                      practiced: false,
                      access: false,
                      voiceModel: false,
                      voiceProgress: 0,
                    })
                  }
                >
                  Reset voice training
                </button>
              </div>
            </>
          )}
        </div>,
        target,
      )
    : null;
}

export function Interruptions({ ctx: { s, set, go, id } }: Props) {
  return (
    <>
      {s.startup && (
        <div className="n-notice" role="status">
          <span>
            {s.startup === "delay"
              ? "Opening settings… You can write."
              : "Settings unavailable. Writing is saved here."}
          </span>
          <button
            className="btn2"
            data-meeting="retry-settings"
            onClick={() => set({ startup: "" })}
          >
            Retry
          </button>
        </div>
      )}
      {s.reminder && (
        <div className="n-notice" role="region" aria-label="Meeting reminder">
          <CalendarDays size={18} />
          <span>
            <b>Launch review</b>
            <br />
            Today at 10 · Weekly · Teams
          </span>
          <button
            data-meeting="join"
            className="act"
            onClick={() => {
              set({
                ...(id === "A1" ? prepareCall(s) : {}),
                joined: true,
                reminder: false,
                day: 2,
              });
              go("note");
            }}
          >
            Join & open note
          </button>
          <button
            className="a-link"
            aria-label="Dismiss reminder"
            onClick={() => set({ reminder: false })}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </>
  );
}
export function Model({ ctx: { s, set, id } }: Props) {
  if (s.meetingModel)
    return (
      <span className="a-flex">
        <Check size={15} />
        Transcription ready · {s.language}
      </span>
    );
  return (
    <div className="n-model">
      <b>
        {s.fetching
          ? "Downloading transcription"
          : "Prepare local transcription"}
      </b>
      <p>
        {id === "A1"
          ? "1.94 GB · You can record before it’s ready."
          : "Sample pack · 1.94 GB. Record now and transcribe offline later."}
      </p>
      {(s.fetching || s.downloaded > 0) && (
        <progress aria-label="Meeting model" value={s.downloaded} max={100} />
      )}
      <div className="a-actions">
        {!s.online ? (
          <button
            data-meeting="online"
            className="btn2"
            onClick={() => set({ online: true })}
          >
            Offline · Reconnect
          </button>
        ) : (
          <button
            data-meeting="download"
            className="btn2"
            onClick={() => set({ fetching: !s.fetching })}
          >
            {s.fetching ? <Pause size={15} /> : <Download size={15} />}
            {s.fetching
              ? "Pause"
              : s.downloaded
                ? "Resume download"
                : "Get meeting model"}
          </button>
        )}
        {(s.fetching || s.downloaded > 0) && (
          <span>
            {s.downloaded}% {!s.online || !s.fetching ? "· Paused" : ""}
          </span>
        )}
      </div>
    </div>
  );
}
function FieldSetup({ ctx, begin }: { ctx: Context; begin: () => void }) {
  const { s, set } = ctx;
  const both = s.source === "both";
  const close = () => set({ showSetup: false, restoreCaret: true });
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const ref = first.current;
    const scope = ref?.closest(".sim");
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        !scope ||
        scope.classList.contains("opened") ||
        scope.querySelector(".test-scrim")
      )
        return;
      if (
        scope.contains(document.activeElement) ||
        (document.activeElement === document.body &&
          document.querySelectorAll(".sim").length === 1)
      ) {
        e.preventDefault();
        close();
      }
    };
    if (
      document.activeElement?.classList.contains("stage") ||
      document.activeElement === document.body
    )
      ref?.focus({ preventScroll: true });
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  return (
    <section aria-label="Recording setup" className="n-setup fn-setup">
      <div className="a-mast">
        <h2>What should we record?</h2>
        <button className="a-link" aria-label="Close setup" onClick={close}>
          <X size={17} />
        </button>
      </div>
      <div className="fn-sources" role="group" aria-label="Audio source">
        <button
          ref={first}
          className="btn2"
          data-meeting="only"
          aria-pressed={!both}
          onClick={() => set({ source: "mic" })}
        >
          <Mic size={15} /> Mic only
        </button>
        <button
          className="btn2"
          data-meeting="both"
          aria-pressed={both}
          onClick={() => set({ source: "both" })}
        >
          <Video size={15} /> Mic + computer
        </button>
      </div>
      <p>
        {both
          ? "Includes calls and other apps. Silence private alerts."
          : "For people in the room. Call audio stays out."}
      </p>
      <div className="fn-access">
        {s.mic ? (
          <span className="a-flex">
            <Check size={15} /> Microphone ready
          </span>
        ) : (
          <>
            {s.deniedMic && (
              <p role="status">Microphone is off. Your note is saved.</p>
            )}
            <div className="a-actions">
              <button
                className="btn2"
                data-meeting="mic"
                onClick={() => set({ mic: true, deniedMic: false })}
              >
                {s.deniedMic ? "Restore microphone" : "Allow microphone"}
              </button>
              {!s.deniedMic && (
                <button
                  className="a-link"
                  data-meeting="deny"
                  onClick={() => set({ deniedMic: true })}
                >
                  Don’t allow
                </button>
              )}
            </div>
          </>
        )}
        {both &&
          (s.system ? (
            <span className="a-flex">
              <Check size={15} /> Computer audio ready
            </span>
          ) : (
            <button
              className="btn2"
              data-meeting="system"
              onClick={() => set({ system: true })}
            >
              Allow computer audio
            </button>
          ))}
        {(!s.personal || s.screen) && (
          <label className="a-flex">
            <input
              type="checkbox"
              checked={s.screen}
              onChange={(e) =>
                set({
                  screen: e.target.checked,
                  screenReady: s.screenReady || e.target.checked,
                  screenLost: false,
                })
              }
            />{" "}
            Add screen context · Teams window only
          </label>
        )}
        {s.screen && (
          <p>
            Only Launch review. Frames are discarded after analysis. Pause stops
            screen capture.
          </p>
        )}
      </div>
      <div className="fn-confirm">
        <p>Ask everyone before recording.</p>
        <div className="a-actions">
          <button
            data-meeting="record"
            className="act"
            disabled={!s.mic || (both && !s.system) || !!s.startup}
            onClick={begin}
          >
            <Mic size={16} /> Record
          </button>
          <button className="a-link" onClick={close}>
            Keep writing
          </button>
        </div>
      </div>
      <Model ctx={ctx} />
    </section>
  );
}
function Setup({ ctx, begin }: { ctx: Context; begin: () => void }) {
  const { s, set } = ctx;
  return (
    <section className="n-setup">
      <div className="a-mast">
        <h2>Recording setup</h2>
        <button
          className="a-link"
          aria-label="Close setup"
          onClick={() => set({ showSetup: false })}
        >
          <X size={17} />
        </button>
      </div>
      <p>Check with everyone before you start.</p>
      {!s.mic ? (
        <div className="n-grant">
          <b>Microphone</b>
          <p>
            {s.deniedMic
              ? "Microphone access is off. Your writing is safe."
              : "Capture your voice or a conversation in the room."}
          </p>
          <div className="a-actions">
            <button
              className="btn2"
              data-meeting="mic"
              onClick={() => set({ mic: true, deniedMic: false })}
            >
              {s.deniedMic ? "Restore microphone" : "Allow microphone"}
            </button>
            <button
              className="a-link"
              data-meeting="deny"
              onClick={() => set({ deniedMic: true })}
            >
              Don’t allow
            </button>
          </div>
        </div>
      ) : (
        <span className="a-flex">
          <Check size={15} /> Microphone ready
        </span>
      )}
      <div className="a-actions">
        {(["mic", "both"] as const).map((k) => (
          <button
            key={k}
            data-meeting={k === "mic" ? "only" : "both"}
            aria-pressed={s.source === k}
            className="btn2"
            onClick={() => set({ source: k })}
          >
            {s.source === k && <Check size={14} />}
            {k === "mic" ? "Mic only" : "Mic + computer"}
          </button>
        ))}
      </div>
      {s.source === "both" && !s.system ? (
        <div>
          <p>To include remote voices, allow computer audio.</p>
          <button
            className="btn2"
            data-meeting="system"
            onClick={() => set({ system: true })}
          >
            Allow computer audio
          </button>
        </div>
      ) : (
        <p>
          {s.source === "mic"
            ? "You may miss people on the call."
            : "Includes other apps. Silence private alerts."}
        </p>
      )}
      <label className="a-flex">
        <input
          type="checkbox"
          checked={s.screen}
          onChange={(e) =>
            set({
              screen: e.target.checked,
              screenReady: s.screenReady || e.target.checked,
              screenLost: false,
            })
          }
        />{" "}
        Add screen context from Teams · Launch review only
      </label>
      {s.screen && (
        <p>
          We keep text and speaker cues, then discard the images. Pausing stops
          screen capture.
        </p>
      )}
      <Model ctx={ctx} />
      <div className="a-actions">
        <button
          data-meeting="record"
          className="act"
          disabled={!s.mic || (s.source === "both" && !s.system) || !!s.startup}
          onClick={begin}
        >
          <Mic size={16} />
          Record
        </button>
        <button className="a-link" onClick={() => set({ showSetup: false })}>
          Keep writing
        </button>
      </div>
    </section>
  );
}
function Saved({ ctx }: { ctx: Context }) {
  const { s, set, go, id } = ctx;
  const open = (reader?: string) => {
    set({
      review: { ...s.review, selected: "launch", reader, matched: undefined },
    });
    go("review");
  };
  return (
    <div className="n-saved">
      <div className="a-flex">
        <Check size={17} /> Audio saved · {clock(s.time)} ·{" "}
        {s.source === "mic" ? "Mic only" : "Mic + computer"}
      </div>
      {s.job === "ready" ? (
        <>
          {id !== "A1" && <small>Sample times follow the full call.</small>}
          <h2>
            {s.recapMissing
              ? "Transcript ready. Recap unavailable."
              : "Transcript ready"}
          </h2>
          <p>
            {s.recapMissing
              ? "Read the transcript now or retry the recap."
              : id === "A1"
                ? "Timestamps follow the full sample call."
                : s.autoNotes
                  ? "Check what Sam promised at 09:05."
                  : "Your transcript is separate from your private writing."}
          </p>
          <div className="a-actions">
            <button
              className="act"
              data-meeting="review"
              onClick={() => open(s.recapMissing ? "Transcript" : undefined)}
            >
              Open review <ArrowRight size={16} />
            </button>
            {id === "A1" && !s.recapMissing && (
              <button
                className="a-link"
                data-meeting="promise"
                onClick={() => {
                  set({
                    review: {
                      ...s.review,
                      selected: "launch",
                      reader: "Transcript",
                      matched: 4,
                    },
                  });
                  go("review");
                }}
              >
                {launchPassage(ctx, 4).person} · 09:05 <ArrowRight size={15} />
              </button>
            )}
            {s.recapMissing && (
              <button
                className="btn2"
                onClick={() => set({ recapMissing: false, autoNotes: true })}
              >
                Retry recap
              </button>
            )}
          </div>
        </>
      ) : s.job === "running" ? (
        <>
          <h2 role="status">Transcribing on this Mac…</h2>
          <progress aria-label="Transcribing" />
        </>
      ) : (
        <>
          <h2>{s.reason || "Ready to transcribe"}</h2>
          {!s.meetingModel ? (
            <Model ctx={ctx} />
          ) : (
            <button
              data-meeting="process"
              className="act"
              onClick={() => set({ job: "running" })}
            >
              {s.job === "failed" ? "Retry transcription" : "Transcribe now"}{" "}
              <ArrowRight size={16} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function Meeting({ ctx }: { ctx: Context }) {
  const { s, id, set, go } = ctx;
  const { capture, source, time, fault } = s;
  const isCall = s.route === "call";
  const [more, expand] = useState(true);
  const [highlight, choose] = useState("Mira");
  const [focus, hide] = useState(false);
  const [prior, show] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const on = capture === "recording",
    waiting = capture === "starting",
    failed = capture === "error",
    paused = capture === "paused",
    saving = capture === "saving",
    active = capture !== "idle";
  const either = source === "both";
  const setupNeeded =
    !s.mic ||
    (either && !s.system) ||
    s.screen ||
    s.showSetup ||
    (!s.meetingUsed && !s.meetingDone);
  const silent = fault === "silent",
    soft = fault === "quiet";
  const signal = recordingSignal(
    {
      document_id: "launch",
      paused,
      seconds: time,
      microphone_level: soft ? 0.04 : silent ? 0 : 0.69,
      system_level: soft ? 0.07 : 0.39,
      error: failed ? s.reason || "Microphone disconnected" : null,
      mic_gated: s.gated,
      microphone_only: !either,
      waiting_for_audio: waiting || !active,
      mic_silent: silent,
    },
    saving ? "save" : null,
    fault === "stale",
  );
  const name = either ? "Mic + computer" : "Mic only";
  const current = lines[Math.min(lines.length - 1, Math.floor(time / 4))];
  const begin = () =>
    set({
      capture: "starting",
      reason: "",
      showSetup: false,
      screenLost: false,
      finish: "",
      written: false,
    });
  const end = (finish: string) => {
    set({ capture: "saving", finish });
    if (isCall) go("note");
  };
  const status = failed
    ? "Audio stopped"
    : paused
      ? "Paused"
      : saving
        ? "Saving audio…"
        : waiting
          ? "Waiting for audio…"
          : signal.noMicSignal
            ? "No mic signal"
            : on
              ? "Recording"
              : "Ready";
  const reset = () => {
    set({
      fault: "none",
      mic: true,
      system: s.system || either,
      capture: s.time > 0 ? "paused" : "idle",
      showSetup: s.time === 0,
      reason: "",
    });
  };
  const shift = () => {
    if (on) set({ capture: "paused" });
    else if (paused) begin();
  };
  const place = (v: string) => {
    const start = field.current?.selectionStart ?? s.note.length;
    const next =
      s.note.slice(0, start) +
      v +
      s.note.slice(field.current?.selectionEnd ?? start);
    set({ note: next, noteCaret: start + v.length, noteEnd: start + v.length });
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(start + v.length, start + v.length);
    });
  };
  useLayoutEffect(() => {
    if (s.noteCaret !== undefined && field.current)
      field.current.setSelectionRange(
        s.noteCaret,
        id === "A1" ? (s.noteEnd ?? s.noteCaret) : s.noteCaret,
      );
  }, [isCall, focus]);
  useLayoutEffect(() => {
    if (id === "A1" && s.restoreCaret && field.current) {
      const n = field.current;
      n.focus();
      const pos = s.noteCaret ?? n.value.length;
      n.setSelectionRange(pos, s.noteEnd ?? pos);
      set({ restoreCaret: false });
    }
  }, [s.restoreCaret]);
  const help =
    !s.meetingDone &&
    !s.meetingDismissed &&
    !s.meetingUsed &&
    !active &&
    !s.audio;
  const meter = (label: string, v: number) => (
    <div className="n-meter">
      <span>{label}</span>
      <meter min="0" max="1" value={v} aria-label={label} />
    </div>
  );
  const captureBar = (
    <div className="n-capture" data-capture={capture}>
      <div className="n-session">
        <div className="n-signal">
          <button
            className="n-orb"
            title={isCall ? "Toggle controls" : "Open floating controls"}
            aria-label={isCall ? "Toggle controls" : "Open floating controls"}
            aria-expanded={isCall ? more : undefined}
            onClick={() => (isCall ? expand(!more) : go("call"))}
          >
            <GlowOrb state={signal.state} level={signal.level} size={46} />
          </button>
          <div>
            <div role="status" data-meeting="status">
              <b>
                {id === "A1" && s.gated && on ? "Meeting mic excluded" : status}
              </b>
            </div>
            <small>
              {id === "A1" && s.gated && on
                ? either
                  ? "Computer audio only"
                  : "No meeting audio"
                : name}
              {s.screen ? (on ? " · Teams window" : " · Screen off") : ""}
            </small>
          </div>
          <time data-meeting="time">{clock(time)}</time>
        </div>
        <div className="a-actions">
          {!failed && (
            <button
              data-meeting="pause"
              className="btn2"
              onClick={shift}
              aria-disabled={!paused && !on}
            >
              {paused || waiting ? <Play size={15} /> : <Pause size={15} />}{" "}
              {paused ? "Resume" : waiting ? "Starting…" : "Pause"}
            </button>
          )}
          {(on || paused || (failed && time > 0)) && (
            <button
              data-meeting="stop"
              className="act n-stop"
              onClick={() => end("transcribe")}
            >
              <Square size={13} fill="currentColor" /> Stop
            </button>
          )}
          {waiting && (
            <button
              className="btn2"
              onClick={() =>
                set({ capture: time ? "paused" : "idle", fault: "none" })
              }
            >
              Cancel
            </button>
          )}
        </div>
      </div>
      {failed && (
        <div className="n-warning">
          <AlertCircle size={18} />
          <div>
            <b>{s.reason || "Microphone disconnected"}</b>
            <p>
              {time
                ? "Earlier audio is safe. Reconnect to resume."
                : "Recording hasn’t started. Your note is safe."}
            </p>
          </div>
          <button className="btn2" data-meeting="repair" onClick={reset}>
            Repair audio
          </button>
        </div>
      )}
      {on && signal.noMicSignal && (
        <div className="n-warning">
          <AlertCircle size={18} />
          <span>
            Mic input is silent.{either ? " Computer audio continues." : ""}
          </span>
          <button className="btn2" onClick={() => set({ fault: "none" })}>
            Check mic
          </button>
        </div>
      )}
      {on && soft && <small>Quiet room · Low input detected</small>}
      {s.screenLost && <p>Window changed. Screen capture stopped.</p>}
      {(!isCall || more) && !saving && (
        <div className="n-toggles">
          {on && (
            <div className="a-flex">
              {meter(
                id === "A1" && s.gated ? "Excluded mic" : "Mic",
                signal.microphone,
              )}
              {either && meter("Computer", signal.computer)}
            </div>
          )}
          {paused && <span>Inputs paused</span>}
          {(on || paused) && (
            <button
              data-meeting="later"
              className="a-link"
              onClick={() => end("later")}
            >
              Save for later
            </button>
          )}
        </div>
      )}
    </div>
  );
  const mail = (
    <button
      className="a-link"
      data-meeting="dictate"
      onClick={() => go("dictate")}
    >
      <Feather size={16} />
      Dictate in Mail
    </button>
  );
  if (isCall)
    return (
      <section className="n-call">
        <header className="a-mast">
          <b>
            <Video size={18} /> Teams · {s.title}
          </b>
          <button className="btn2" onClick={() => go("note")}>
            <ArrowLeft size={16} /> Back to note
          </button>
        </header>
        <div className="n-tiles">
          {["Mira", "Sam", "Dev", "You"].map((k) => (
            <div key={k}>
              <Face name={k} size={96} speaking={on && current[0] === k} />
              <span>{k}</span>
            </div>
          ))}
        </div>
        <div className="n-floating">
          {active ? (
            captureBar
          ) : (
            <button className="btn2" onClick={() => go("note")}>
              Prepare note
            </button>
          )}
          <div className="a-mast">
            {mail}
            <button className="a-link" onClick={() => go("note")}>
              Open note <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>
    );
  if (s.trashed)
    return (
      <section className="a-page">
        <h1 className="a-title">This note is in Trash.</h1>
        <button className="act" onClick={() => set({ trashed: false })}>
          Restore note
        </button>
      </section>
    );
  const tags = (
    <div className="n-tools">
      {id === "B3" && (
        <button className="a-link" onClick={() => hide(!focus)}>
          {focus ? "Show details" : "Focus on writing"}
        </button>
      )}
      {active && (
        <button
          data-meeting="call"
          className="a-link"
          onClick={() => go("call")}
        >
          <Video size={16} /> Switch to Teams
        </button>
      )}
      {mail}
    </div>
  );
  const actions = (
    <div className="a-actions">
      {setupNeeded ? (
        <button
          className="act"
          data-meeting="setup"
          onClick={() => set({ showSetup: true })}
        >
          <Mic size={16} />
          Set up recording
        </button>
      ) : (
        <button
          className="act"
          data-meeting="record"
          disabled={!!s.startup}
          onClick={begin}
        >
          <Mic size={16} />
          Record
        </button>
      )}
      {(id !== "A1" || !setupNeeded) && (
        <button
          className="btn2"
          onClick={() => set({ showSetup: true })}
          data-meeting="source"
        >
          <SlidersHorizontal size={15} />
          {either && !s.system ? "Check computer audio" : name}
        </button>
      )}
      <button
        className="a-link"
        onClick={() => set({ meetingHint: !s.meetingHint })}
      >
        How it works
      </button>
    </div>
  );
  const append = (
    <button
      className="a-link"
      onClick={() => place((s.note ? "\n" : "") + clock(s.time) + "  ")}
    >
      <Bookmark size={14} />
      Mark {clock(time)}
    </button>
  );
  const subjects = [
    "Confirm launch date",
    "Check budget approval",
    "Assign the plan",
  ];
  const hasVoice =
    id === "A1" && (s.practiced || s.voiceDone || s.savedVoice?.note);
  const repairVoice = !s.mic || !s.access || !s.voiceModel || s.conflict;
  const inline = hasVoice && s.inlineVoice && !repairVoice;
  const privateNote = (
    <section className="n-page">
      <div className="a-mast">
        <span className="a-kicker">
          <Lock size={13} /> {id === "A1" ? "Private notes" : "Your notes"}
        </span>
        {s.note && (id !== "A1" || !active) && <small>Saved on this Mac</small>}
        {hasVoice && (
          <button
            className="a-link fn-dictate"
            aria-expanded={!!inline}
            onClick={() => {
              if (repairVoice) {
                go("setup");
                return;
              }
              set({ inlineVoice: !inline, restoreCaret: !!inline });
            }}
          >
            <Feather size={15} />
            {repairVoice
              ? "Fix voice typing"
              : inline
                ? "Hide dictation"
                : s.savedVoice?.note
                  ? "Recover text"
                  : "Dictate here"}
          </button>
        )}
        {id !== "B1" && id !== "C2" && active && append}
      </div>
      {inline ? (
        <Draft ctx={ctx} practice={false} noteField={field} />
      ) : (
        <textarea
          ref={field}
          value={s.note}
          onChange={(e) =>
            set({
              note: e.target.value,
              noteCaret: e.target.selectionStart,
              noteEnd: e.target.selectionEnd,
            })
          }
          onSelect={(e) => {
            let caret = e.currentTarget.selectionStart;
            if (
              caret !== s.noteCaret ||
              e.currentTarget.selectionEnd !== s.noteEnd
            )
              set({ noteCaret: caret, noteEnd: e.currentTarget.selectionEnd });
          }}
          aria-label="Private meeting note"
          placeholder="What do you want to remember?"
        />
      )}
      {id === "B3" && (
        <div className="a-actions">
          <button className="btn2" onClick={() => place("• ")}>
            Bullet
          </button>
          <button className="btn2" onClick={() => place("☐ ")}>
            Task
          </button>
        </div>
      )}
    </section>
  );
  const extras = (
    <>
      {id === "B1" && (
        <div className="n-day">
          <b>10:00</b>
          <span>Weekly launch review</span>
          {active ? (
            append
          ) : (
            <button className="a-link" onClick={() => go("home")}>
              Daybook
            </button>
          )}
        </div>
      )}
      {id === "B2" && (
        <div className="n-by">
          <div className="a-actions">
            {["Mira", "Dev", "Sam"].map((k) => (
              <button
                key={k}
                aria-pressed={highlight === k}
                onClick={() => choose(k)}
              >
                <Face name={k} size={34} speaking={on && k === current[0]} />
                {k}
              </button>
            ))}
          </div>
          <button
            className="a-link"
            onClick={() => place("Ask " + highlight + " about ")}
          >
            + Question for {highlight}
          </button>
        </div>
      )}
      {id === "C2" && (
        <div className="n-tape">
          <span className="a-kicker">Track 01 · {name}</span>
          <Bars count={95} active={on && !silent} />
          {active ? append : <span>Ready</span>}
        </div>
      )}
      {id === "C3" && (
        <div className="n-checks">
          {subjects.map((text, i) => (
            <label key={text}>
              <input
                type="checkbox"
                checked={!!s["check" + i]}
                onChange={(e) => set({ ["check" + i]: e.target.checked })}
              />
              {text}
            </label>
          ))}
        </div>
      )}
    </>
  );
  return (
    <section
      className={"n-document n-" + id + (focus ? " n-focus" : "")}
      data-joined={s.joined}
    >
      <div className="n-inner">
        <header className="a-mast n-heading">
          <span className="a-kicker">
            {id === "A3" && <img src="art/guide.webp" alt="Pip" />}
            {id === "A1" && s.personal
              ? "Wednesday · April 14"
              : s.joined
                ? "Teams · Weekly · Apr 14"
                : id === "B1"
                  ? "Wednesday 14 April"
                  : "Wednesday · 10:00"}
          </span>
          {id === "A1" && s.personal ? (
            <button className="a-link" onClick={() => go("home")}>
              <ArrowLeft size={14} /> Home
            </button>
          ) : (
            <button
              className="a-link"
              data-meeting="history"
              onClick={() => show(!prior)}
            >
              {prior ? "Close context" : "Meeting details"}{" "}
              <ChevronDown size={15} />
            </button>
          )}
        </header>
        <input
          className="n-title"
          data-blank={id === "A1" && !s.title}
          aria-label="Meeting title"
          value={s.title}
          placeholder={
            id === "A1" && s.personal ? "Untitled note" : "Untitled meeting"
          }
          onChange={(e) => set({ title: e.target.value })}
        />
        {prior && (
          <div className="n-history">
            <div className="a-flex">
              {["Mira", "Sam", "Dev"].map((name) => (
                <Face key={name} name={name} size={38} />
              ))}
              <span>Weekly · Launch review · Teams</span>
            </div>
            <button className="a-link" onClick={() => go("library")}>
              Browse library <ArrowRight size={15} />
            </button>
          </div>
        )}
        {id === "A1" && s.showSetup && !active && !s.audio ? null : id ===
            "A1" &&
          !active &&
          !s.audio ? (
          <div className="fn-toolbar">{actions}</div>
        ) : active ? (
          captureBar
        ) : s.audio ? (
          <Saved ctx={ctx} />
        ) : s.showSetup ? (
          <Setup ctx={ctx} begin={begin} />
        ) : (
          actions
        )}
        {id !== "C1" && (id !== "A1" || active) && tags}
        {(id !== "A1" || (!active && !s.audio && !s.showSetup)) &&
        (s.meetingHint || (id !== "A1" && help && !s.showSetup)) ? (
          <div className="n-help">
            <div>
              {id === "A1" ? (
                "Your notes stay private. Ask everyone before you record."
              ) : (
                <>
                  {id === "A3" && <strong>Pip · </strong>}Start writing now. Ask
                  everyone before recording.
                </>
              )}
            </div>
            <button
              aria-label="Dismiss tip"
              className="a-link"
              onClick={() =>
                set({ meetingHint: false, meetingDismissed: true })
              }
            >
              <X size={17} />
            </button>
          </div>
        ) : null}
        {!focus && extras}
        <div className="n-work">
          {privateNote}
          {id === "A1" && s.showSetup && !s.audio && !active && (
            <FieldSetup ctx={ctx} begin={begin} />
          )}
          {!focus && active && (
            <aside className="n-aside">
              <div className="a-mast">
                <span className="a-kicker">Live text</span>
                <button
                  className="a-link"
                  onClick={() => set({ live: !s.live })}
                >
                  {s.live ? "Hide" : "Show"}
                </button>
              </div>
              {!s.live ? (
                <p>Preview hidden</p>
              ) : !s.voiceModel ? (
                <p>Install voice typing for a live preview.</p>
              ) : !on ? (
                <p>
                  {paused
                    ? "Paused. New words stay out."
                    : failed
                      ? "Waiting for recovery."
                      : "Waiting for audio…"}
                </p>
              ) : silent && !either ? (
                <p>Listening for mic input…</p>
              ) : id === "A1" ? (
                <div className="fn-live">
                  {lines
                    .slice(0, Math.floor(time / 4) + 1)
                    .slice(-3)
                    .map(([name, words]) => (
                      <div
                        className="n-quote"
                        key={words}
                        data-current={words === current[1]}
                      >
                        <Face
                          name={name}
                          size={34}
                          speaking={on && words === current[1]}
                        />
                        <div>
                          <b>{name}</b>
                          <p>{words}</p>
                        </div>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="n-quote" key={current[1]}>
                  <Face name={current[0]} size={40} speaking={on} />
                  <div>
                    <b>{current[0]}</b>
                    <p>{current[1]}</p>
                  </div>
                </div>
              )}
              {(id !== "A1" || s.live) && (
                <small>
                  {id === "A1"
                    ? "Draft transcript"
                    : "Wording can change after transcription."}
                </small>
              )}
            </aside>
          )}
        </div>
        {id === "C1" && tags}
        {id !== "A1" && !active && !s.audio && !s.showSetup && (
          <p className="n-foot">
            {s.meetingModel
              ? "Local transcription ready"
              : s.fetching
                ? "Downloading meeting model · " + s.downloaded + "%"
                : "No setup needed to write."}{" "}
            · {s.language}
          </p>
        )}
      </div>
    </section>
  );
}
