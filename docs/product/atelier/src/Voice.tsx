import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Accessibility,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Download,
  Keyboard,
  Mail,
  Mic,
  MicOff,
  Pause,
  Pencil,
  Play,
  NotebookPen,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Stamp,
  Undo2,
  X,
} from "lucide-react";
import { WorkSteps } from "../../../../src/ui/rare/WorkSteps";
import type { Context } from "./model";
import { Face } from "./Common";
import "./voice.css";

type Phase =
  | "idle"
  | "held"
  | "locked"
  | "typing"
  | "sent"
  | "lost"
  | "cancelled";
type Fault = "none" | "slow" | "failure" | "revoke";
type Take = {
  start: number;
  end: number;
  value: string;
  phrase: string;
  fault: Fault;
  moved: boolean;
};
const phrases = [
  "We’re moving the launch to Monday.",
  "Can you check the estimate?",
  "I’ll send the revised plan by Thursday.",
];
const captions = ["Microphone", "Accessibility", "Voice model", "Shortcut"];
const notes = [
  "You decide when SilkScribe uses your mic.",
  "Accessibility lets SilkScribe type at your cursor.",
  "Download once to dictate offline. Meetings use a separate model.",
];

/** Preserve both sides of a selection and the caret between them. */
function splice(t: Take) {
  const before = t.value.slice(0, t.start),
    after = t.value.slice(t.end);
  const left = /[\p{Letter}\d.,!?]$/u.test(before) ? " " : "";
  const right = /^[\p{Letter}\d]/u.test(after) ? " " : "";
  const inserted = left + t.phrase + right;
  return {
    text: before + inserted + after,
    next: before.length + inserted.length,
  };
}

function Signal({ run }: { run: boolean }) {
  return (
    <span className="v-signal" aria-hidden data-run={run}>
      {[3, 5, 8, 5, 9, 18, 11, 7, 4, 13, 24, 14, 7, 12, 6, 8, 12, 4, 6, 3].map(
        (h, i) => (
          <i
            key={i}
            style={{ height: run ? h : 3, animationDelay: `-${i * 61}ms` }}
          />
        ),
      )}
    </span>
  );
}

const options = ["fn", "⌃ M", "⌥ Space", "F8"];
const prompts = {
  A1: ["Voice typing", "Your first postcard", "There’s your first line"],
  A2: ["Dictation", "Test your shortcut", "Shortcut ready"],
  A3: ["Pip’s guide", "Try it with Pip", "How does that read?"],
  B1: ["Before the call", "A note for today", "Ready for your daybook"],
  B2: ["Practice with Mira", "Reply to Mira", "Your draft reply"],
  B3: ["Writing desk", "Start a page", "Your opening line"],
  C1: ["Dictation", "Try it here", "Ready to use in Mail"],
  C2: ["Track 01", "Your first take", "Take complete"],
  C3: ["Voice typing", "Dictate one sentence", "First sentence done"],
};
const opening = {
  A1: "Write with your voice",
  A2: "Microphone access",
  A3: "Ready to talk?",
  B1: "Dictate a quick note",
  B2: "Reply by voice",
  B3: "Start with a sentence",
  C1: "Dictate in other apps",
  C2: "Set up your mic",
  C3: "Enable voice typing",
};
const stepTitles = [
  "Microphone",
  "Type where you click",
  "Dictate offline",
  "Choose a shortcut",
];
const stepIcons = [Mic, Accessibility, Download, Keyboard];

function Binding({
  ctx,
  disabled = false,
}: {
  ctx: Context;
  disabled?: boolean;
}) {
  const { s, set } = ctx;
  return (
    <div className="v-binding">
      <label>
        <span>Shortcut</span>
        <select
          aria-label="Shortcut key"
          value={s.binding}
          disabled={disabled}
          onChange={(e) =>
            set({ binding: e.currentTarget.value, conflict: false })
          }
        >
          {Array.from(new Set([s.binding, ...options])).map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={s.handsFree}
          onChange={(e) => set({ handsFree: e.currentTarget.checked })}
          disabled={disabled}
        />
        Tap to lock
      </label>
    </div>
  );
}

type Mood = "setup" | "ready" | "success" | "listen" | "issue";

/** The first line gets a keepsake made from the same local landscape. */
function Postmark() {
  return (
    <span className="v-stamp v-postmark" aria-hidden="true">
      <span className="v-postage" />
      <svg
        viewBox="0 0 96 54"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
      >
        {[0, 6, 12].map((y) => (
          <path
            key={y}
            transform={`translate(0 ${y})`}
            d="M1 20c11-11 23 11 36 0 5-4 9-4 13-3"
          />
        ))}
        <circle cx="70" cy="27" r="23" />
        <circle cx="70" cy="27" r="19" strokeDasharray="1.3 2.2" />
        <path d="M59 32h22m-19 4h16M64 29a6 6 0 0 1 12 0m-6-15v5m-9-2 3 4m15-4-3 4m-18 3 3 1m21-1-3 1" />
      </svg>
    </span>
  );
}

function Print({
  ctx,
  mood,
  step,
  track,
}: {
  ctx: Context;
  mood: Mood;
  step?: number;
  track?: {
    selected: number;
    select: (index: number) => void;
    disabled: boolean;
  };
}) {
  const { id } = ctx;
  const Icon =
    step !== undefined ? stepIcons[step] : mood === "success" ? Check : Mic;
  const active = mood === "listen";
  switch (id) {
    case "A1":
      return (
        <div className="v-horizon">
          <div className="v-horizon-cast">
            <Face name="You" size={86} speaking={active} />
            {mood === "success" && (
              <svg
                className="v-sunburst"
                viewBox="0 0 150 72"
                aria-hidden="true"
              >
                <path d="M35 25 23 12M25 41 7 35M26 55 14 59M115 25l12-13m-2 29 18-6m-19 20 12 4" />
              </svg>
            )}
          </div>
        </div>
      );
    case "A2":
      return (
        <div className="v-native">
          <Icon size={27} strokeWidth={1.7} />
        </div>
      );
    case "A3":
      return (
        <div className="v-guide" aria-hidden="true">
          <span className="v-pip">
            <Icon size={22} />
          </span>
        </div>
      );
    case "B1":
      return (
        <div className="v-date">
          <span>Morning</span>
          <b>
            9<em>:</em>15
          </b>
          <span className="v-date-line" />
          <span>
            Launch review
            <br />
            10 am
          </span>
        </div>
      );
    case "B2":
      return (
        <div className="v-host">
          <Face name="Mira" size={65} speaking={!active && mood === "setup"} />
          <span>Mira</span>
        </div>
      );
    case "B3":
      return <div className="v-lamp" aria-hidden="true" />;
    case "C1":
      return (
        <div className="v-inline-symbol">
          <Icon size={16} />
        </div>
      );
    case "C2":
      return (
        <div className="v-track">
          <div className="v-markers">
            <span>00:00</span>
            <span>00:02</span>
            <span>00:04</span>
            <span>00:06</span>
          </div>
          <div className="v-track-rail">
            {phrases.map((phrase, i) =>
              track ? (
                <button
                  key={i}
                  disabled={track.disabled}
                  aria-pressed={track.selected === i}
                  title={phrase}
                  aria-label={"Use sample at " + i * 2 + " seconds. " + phrase}
                  onClick={() => track.select(i)}
                >
                  <Signal run={track.selected === i} />
                </button>
              ) : (
                <Signal key={i} run={active || mood === "success"} />
              ),
            )}
          </div>
          <i
            style={{
              left:
                (step !== undefined
                  ? 6 + step * 22
                  : track
                    ? track.selected * 33 + (active ? 18 : 2)
                    : 9) + "%",
            }}
          />
        </div>
      );
    case "C3":
      return (
        <div className="v-queue">
          <span>{mood === "success" ? "Done" : "Next up"}</span>
          <b>{step !== undefined ? "0" + (step + 1) : "01"}</b>
          <span>{step !== undefined ? captions[step] : "sentence"}</span>
        </div>
      );
    default:
      return null;
  }
}

function Setup({
  ctx,
  confirm,
  onConfirm,
}: {
  ctx: Context;
  confirm: boolean;
  onConfirm: () => void;
}) {
  const { id, s, set, go } = ctx;
  const needed = !s.mic ? 0 : !s.access ? 1 : !s.voiceModel ? 2 : 3;
  const [editing, edit] = useState<number | null>(null);
  const step = editing ?? needed;
  const [denied, deny] = useState<number | null>(null);
  const [loading, load] = useState(false);
  const done = [s.mic, s.access, s.voiceModel, confirm && !s.conflict];
  const remaining = done.filter((x) => !x).length;
  const blocked = step === 3 && s.conflict;
  const paused = !s.voiceModel && s.voiceProgress > 0;
  const percent = s.voiceModel ? 100 : s.voiceProgress;
  const title = blocked
    ? s.binding + " is in use"
    : denied === step
      ? captions[step] + " is off"
      : step === 2 && !s.online && !done[2]
        ? "You’re offline"
        : step === 2 && loading
          ? "Downloading…"
          : step === 0
            ? opening[id]
            : id === "A1" && step === 1
              ? "Write in other apps"
              : stepTitles[step];
  const note = blocked
    ? "Choose another shortcut."
    : denied === step
      ? "You can still type by hand."
      : step === 2 && !s.online && !s.voiceModel
        ? "Reconnect to download, or try the sample meeting."
        : step === 3
          ? s.handsFree
            ? "Tap once to start and again to finish."
            : "Hold the key while you speak. Release to type."
          : id === "A1" && step === 0
            ? "Allow mic access now. Your shortcut starts and stops dictation."
            : notes[step];
  const Icon = stepIcons[step];
  const firstAction = done[step]
    ? "Continue"
    : denied === step
      ? "Restore access"
      : step === 0
        ? "Allow microphone"
        : step === 1
          ? "Allow Accessibility"
          : step === 2
            ? !s.online
              ? "Reconnect"
              : loading
                ? "Pause download"
                : paused
                  ? "Resume download"
                  : "Download model"
            : blocked
              ? "Use ⌃ M instead"
              : "Try my shortcut";

  useEffect(() => {
    if (!loading || !s.online || s.voiceModel) return;
    const timer = window.setTimeout(() => {
      const progress = Math.min(100, s.voiceProgress + 5);
      if (progress === 100) {
        load(false);
        set({
          voiceProgress: 100,
          voiceModel: true,
          voiceShortcutChosen: confirm,
        });
        if (editing === 2) edit(null);
      } else set({ voiceProgress: progress });
    }, 120);
    return () => clearTimeout(timer);
  }, [s.voiceProgress, s.online, s.voiceModel, loading]);

  function next() {
    if (step === 2 && !s.voiceModel) {
      if (!s.online) {
        set({ online: true });
        load(true);
      } else load(!loading);
      return;
    }
    if (blocked) {
      set({ binding: s.binding === "⌃ M" ? "F8" : "⌃ M", conflict: false });
      return;
    }
    if (step === 3) onConfirm();
    if (step === 0) set({ mic: true });
    if (step === 1) set({ access: true });
    deny(null);
    edit(null);
  }

  const checklist = ["A2", "B1", "C2", "C3"].includes(id);
  const steps = checklist ? (
    <nav className="v-checks" aria-label="Voice setup">
      {captions.map((item, index) => {
        const Symbol = stepIcons[index];
        return (
          <button
            key={item}
            aria-current={step === index ? "step" : undefined}
            onClick={() => edit(index)}
          >
            <Symbol size={16} />
            <span>{item}</span>
            {done[index] ? (
              <>
                <Check size={16} />
                <span className="v-hidden">Ready</span>
              </>
            ) : (
              <ChevronRight size={16} />
            )}
          </button>
        );
      })}
    </nav>
  ) : (
    <WorkSteps
      label="Voice setup"
      steps={captions}
      current={step}
      onSelect={edit}
    />
  );

  return (
    <div
      className="v-inner v-onboard"
      data-step={step}
      data-complete={done.map((ok, i) => (ok ? i + 1 : 0)).join(" ")}
    >
      <Print
        ctx={ctx}
        mood={blocked || denied === step ? "issue" : "setup"}
        step={step}
      />
      <section className="v-sheet">
        {id !== "A1" && (
          <header className="v-tag">
            <span>{prompts[id][0]}</span>
            <i /> {remaining} {remaining === 1 ? "step" : "steps"} left
          </header>
        )}
        <div className="v-check-layout" data-rail={checklist}>
          {steps}
          <section className="v-step" key={step}>
            {id === "B2" && step === 0 && denied === null && (
              <p className="v-reply">“When can we launch?”</p>
            )}
            <h2 aria-live="polite">{title}</h2>
            <p className="v-tips">{note}</p>
            {step === 2 && (
              <>
                <div className="v-pack">
                  <Download size={15} />
                  <span>Example model · 240 MB</span>
                  <strong>{percent}%</strong>
                </div>
                <progress
                  aria-label="Voice model download"
                  value={percent}
                  max={100}
                />
              </>
            )}
            {step === 3 && <Binding ctx={ctx} />}
            <div className="v-actions">
              <button className="v-primary" data-voice="next" onClick={next}>
                {step === 2 && loading ? (
                  <Pause size={16} />
                ) : done[step] ? (
                  <Check size={16} />
                ) : (
                  <Icon size={16} />
                )}
                {blocked && s.binding === "⌃ M"
                  ? "Use F8 instead"
                  : firstAction}
              </button>
              {step < 2 && denied !== step && !done[step] && (
                <button className="v-link" onClick={() => deny(step)}>
                  Deny
                </button>
              )}
              {step === 3 && !blocked && (
                <button
                  className="v-link"
                  onClick={() => set({ conflict: true })}
                >
                  Try a conflict
                </button>
              )}
            </div>
          </section>
        </div>
        <footer className="v-foot">
          <button onClick={() => go("home")}>Set up later</button>
          <button onClick={() => go("sample")}>
            <Play size={13} /> Try a sample meeting
          </button>
        </footer>
      </section>
    </div>
  );
}

export function Draft({
  ctx,
  practice,
  noteField,
}: {
  ctx: Context;
  practice: boolean;
  noteField?: React.RefObject<HTMLTextAreaElement>;
}) {
  const { id, s, set, go } = ctx;
  const stationery = id === "A1";
  const latest = useRef(s);
  latest.current = s;
  const ownField = useRef<HTMLTextAreaElement>(null);
  const field = noteField || ownField;
  const inline = !!noteField;
  // Only the review checkpoint supplies a completed first take.
  const postcard =
    practice && s.practiced && s.postcard === true && !!s.practice;
  const [phase, changePhase] = useState<Phase>(postcard ? "sent" : "idle");
  const [fault, setFault] = useState<Fault>("none");
  const [viewTools, toggleTools] = useState(false);
  const [index, choose] = useState(postcard ? 1 : 0);
  const [queued, wait] = useState(false);
  const [singleWin, win] = useState(postcard);
  const [undo, remember] = useState<Take | undefined>(() =>
    postcard
      ? {
          value: "",
          start: 0,
          end: 0,
          phrase: s.practice,
          fault: "none",
          moved: false,
        }
      : undefined,
  );
  const [custom, setCustom] = useState<string>(() =>
    stationery && !inline && !practice && !s.voiceDone
      ? (s.practicePhrase ?? "")
      : "",
  );
  const [released, releaseNote] = useState(false);
  const [review, showReview] = useState(false);
  const [showCaret, suggestCaret] = useState(true);
  const priorPhrase = useRef("");
  const status = useRef<Phase>(phase);
  const take = useRef<Take>();
  const placement = useRef<{
    text: string;
    start: number;
    end: number;
    queue?: "held" | "locked" | null;
  }>();
  const timer = useRef<number>();
  const pressing = useRef(false);
  const since = useRef(0);
  const queue = useRef<"held" | "locked" | null>(null);
  const enabled = useRef(true);
  const target = inline ? "note" : practice ? "setup" : "dictate";
  const position = inline
    ? "noteSelection"
    : practice
      ? "practiceSelection"
      : "messageSelection";
  const recovery =
    s.recoveryField === target
      ? s.voiceRecovery
      : s.savedVoice?.[target]?.phrase;
  const value = inline ? s.note : practice ? s.practice : s.message;
  const edit = (text: string) =>
    inline ? { note: text } : practice ? { practice: text } : { message: text };
  const current = custom.trim() || phrases[index % phrases.length];
  const sent = phase === "sent",
    input = phase === "held" || phase === "locked";
  const busy = input || phase === "typing";
  const meeting = s.capture === "recording";
  const seen = practice ? s.practiced : s.voiceDone;
  const title =
    singleWin && practice
      ? prompts[id][2]
      : practice
        ? seen
          ? stationery && value.trim()
            ? "Your postcard"
            : "Practice again"
          : prompts[id][1]
        : "Launch timing";
  const mode = s.handsFree ? "Tap" : "Hold";
  const mainLabel = input
    ? phase === "held"
      ? "Release to insert"
      : "Tap to finish"
    : phase === "typing"
      ? queued
        ? s.handsFree
          ? "Tap to cancel"
          : "Release to cancel"
        : mode + " again"
      : mode + " " + s.binding;
  const statusCopy = input
    ? phase === "locked"
      ? "Hands-free"
      : "Listening…"
    : phase === "typing"
      ? queued
        ? "Next sentence queued"
        : released
          ? "Next take cancelled · Transcribing…"
          : "Transcribing…"
      : recovery
        ? "Couldn’t insert the text."
        : sent
          ? practice
            ? "You can edit this line."
            : "Inserted"
          : phase === "cancelled"
            ? "Dictation cancelled"
            : released
              ? "Next take cancelled"
              : seen && !practice
                ? "Ready to dictate"
                : s.handsFree
                  ? "Tap once to start, again to finish."
                  : "Release to insert.";
  const track = {
    selected: index,
    select: (i: number) => {
      choose(i);
      setCustom("");
    },
    disabled: !!recovery || busy,
  };
  function saved(t: Take) {
    const el = field.current;
    const range = {
      start: el?.selectionStart ?? t.start,
      end: el?.selectionEnd ?? t.end,
    };
    return {
      gated: false,
      voiceRecovery: t.phrase,
      recoveryField: target as "setup" | "dictate" | "note",
      voiceRange: range,
      savedVoice: {
        ...latest.current.savedVoice,
        [target]: { ...range, phrase: t.phrase },
      },
    };
  }
  function removeSaved() {
    return {
      ...(latest.current.recoveryField === target
        ? { voiceRecovery: "", recoveryField: undefined, voiceRange: undefined }
        : {}),
      savedVoice: { ...latest.current.savedVoice, [target]: undefined },
    };
  }
  function phaseChange(p: Phase) {
    status.current = p;
    changePhase(p);
  }
  function clearQueue() {
    queue.current = null;
    wait(false);
  }
  function cancel() {
    window.clearTimeout(timer.current);
    take.current = undefined;
    pressing.current = false;
    clearQueue();
    phaseChange("cancelled");
    set({ gated: false });
  }
  useEffect(() => {
    enabled.current = true;
    const away = () => {
      if (take.current) take.current.moved = true;
      if (["held", "locked"].includes(status.current)) cancel();
    };
    window.addEventListener("blur", away);
    return () => {
      enabled.current = false;
      clearTimeout(timer.current);
      window.removeEventListener("blur", away);
      if (status.current === "typing" && take.current) set(saved(take.current));
      else if (latest.current.gated) set({ gated: false });
    };
  }, []);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    if (postcard) set({ postcard: false });
    const prior = recovery
      ? (s.savedVoice?.[target] ?? s.voiceRange)
      : inline
        ? {
            start: s.noteCaret ?? s.note.length,
            end: s.noteEnd ?? s.noteCaret ?? s.note.length,
          }
        : s[position];
    if (prior) {
      el.setSelectionRange(prior.start, prior.end);
    } else {
      const gap = el.value.indexOf("\n\n");
      const caret = practice || gap < 0 ? el.value.length : gap + 1;
      el.setSelectionRange(caret, caret);
    }
    if (inline) {
      el.focus({ preventScroll: true });
      return;
    }
    return () =>
      set({ [position]: { start: el.selectionStart, end: el.selectionEnd } });
  }, [practice]);

  useLayoutEffect(() => {
    const el = field.current;
    if (inline || !stationery || !el) return;
    // Fit the draft as text wraps. Long letters still scroll inside the page.
    const fit = () => {
      el.style.height = "auto";
      const height = el.scrollHeight;
      el.style.height = height + "px";
    };
    fit();
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== el.clientWidth) {
        width = el.clientWidth;
        fit();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, stationery, singleWin]);

  useLayoutEffect(() => {
    const pending = placement.current,
      el = field.current;
    placement.current = undefined;
    if (
      !pending ||
      !el ||
      el.value !== pending.text ||
      document.activeElement !== el
    )
      return;
    el.setSelectionRange(pending.start, pending.end);
    if (
      pending.queue === "locked" ||
      (pending.queue === "held" && pressing.current)
    ) {
      start(pending.queue, current, "none");
    }
  }, [value]);

  function put(t: Take, manual = false) {
    const el = field.current;
    if (!el || !enabled.current) return;
    const access = latest.current.access && t.fault !== "revoke";
    if (
      !access ||
      t.moved ||
      (!manual &&
        (document.activeElement !== el ||
          t.start !== el.selectionStart ||
          t.end !== el.selectionEnd)) ||
      el.value !== t.value ||
      t.fault === "failure"
    ) {
      set({ ...saved(t), access });
      clearQueue();
      phaseChange("lost");
      return;
    }
    const { text, next } = splice(t);
    if (text === t.value) {
      clearQueue();
      phaseChange("idle");
      return;
    }
    if (practice && !latest.current.practiced) win(true);
    const patch = inline
      ? { note: text, noteCaret: next, noteEnd: next, voiceDone: true }
      : practice
        ? { practice: text, practiced: true }
        : { message: text, voiceDone: true };
    placement.current = { text, start: next, end: next, queue: queue.current };
    set({
      ...patch,
      ...(stationery && !inline && !practice && s.practicePhrase
        ? { practicePhrase: undefined }
        : {}),
      ...(recovery ? removeSaved() : {}),
      gated: false,
    });
    phaseChange("sent");
    remember(t);
    choose(
      (n) =>
        ((phrases.includes(t.phrase) ? phrases.indexOf(t.phrase) : n) + 1) %
        phrases.length,
    );
    setCustom("");
    if (stationery) showReview(false);
    clearQueue();
  }
  function refocus(el: HTMLTextAreaElement) {
    const a = el.selectionStart,
      b = el.selectionEnd;
    el.focus({ preventScroll: true });
    el.setSelectionRange(a, b);
  }
  function start(mode: "held" | "locked", phrase = current, failure = fault) {
    const el = field.current;
    if (!el || !enabled.current || recovery) return;
    if (document.activeElement !== el) refocus(el);
    if (document.activeElement !== el) return;
    win(false);
    releaseNote(false);
    take.current = {
      value: el.value,
      start: el.selectionStart,
      end: el.selectionEnd,
      phrase,
      fault: failure,
      moved: false,
    };
    phaseChange(mode);
    set({ gated: true });
  }
  function stop() {
    const t = take.current;
    if (!t) return;
    phaseChange("typing");
    set({ gated: false });
    if (t.fault !== "none") setFault("none");
    timer.current = window.setTimeout(
      () => {
        if (!enabled.current || take.current !== t) return;
        take.current = undefined;
        put(t);
      },
      t.fault === "slow" ? 3200 : 720,
    );
  }
  function down() {
    if (pressing.current || recovery) return;
    since.current = performance.now();
    pressing.current = true;
    if (status.current === "locked") {
      stop();
      return;
    }
    if (status.current === "typing") {
      if (queue.current === "locked") {
        clearQueue();
        releaseNote(true);
      } else {
        queue.current = "held";
        wait(true);
      }
      return;
    }
    if (status.current !== "held") start("held");
  }
  function up() {
    if (!pressing.current) return;
    pressing.current = false;
    const latch = s.handsFree && performance.now() - since.current < 350;
    if (status.current === "typing" && queue.current === "held") {
      if (latch) queue.current = "locked";
      else {
        clearQueue();
        releaseNote(true);
      }
      return;
    }
    if (status.current !== "held") return;
    if (latch) phaseChange("locked");
    else stop();
  }
  function retry() {
    const el = field.current;
    if (!el || !recovery) return;
    refocus(el);
    put(
      {
        value: el.value,
        start: el.selectionStart,
        end: el.selectionEnd,
        phrase: recovery,
        moved: false,
        fault: "none",
      },
      true,
    );
  }
  function revert() {
    if (!undo || !field.current || busy) return;
    const el = field.current;
    if (el.value !== splice(undo).text) return;
    placement.current = { text: undo.value, start: undo.start, end: undo.end };
    set({
      ...edit(undo.value),
      ...(inline ? { noteCaret: undo.start, noteEnd: undo.end } : {}),
    });
    win(false);
    remember(undefined);
    phaseChange("idle");
    el.focus({ preventScroll: true });
  }
  function isShortcut(e: React.KeyboardEvent) {
    return (
      (e.key === "Fn" && s.binding.toLowerCase() === "fn") ||
      (e.code === "KeyM" && e.ctrlKey && s.binding === "⌃ M") ||
      (e.code === "Space" && e.altKey && s.binding === "⌥ Space") ||
      (e.code === "F8" && s.binding === "F8")
    );
  }
  function tryInMail() {
    // Offer the edited line as speech. Only a fresh gesture inserts it.
    if (stationery && !s.voiceDone) set({ practicePhrase: s.practice.trim() });
    go("dictate");
  }
  function editSample() {
    if (stationery && !review) {
      priorPhrase.current = custom;
      setCustom(current);
    }
    showReview(!review);
  }
  const keyControl = (
    <button
      className="v-key"
      data-voice="key"
      data-down={input}
      disabled={!!recovery}
      aria-label={mainLabel}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        down();
      }}
      onPointerUp={(e) => {
        if (e.isPrimary) up();
      }}
      onPointerCancel={() => cancel()}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          if (!e.repeat) down();
        }
      }}
      onClick={(e) => {
        if (e.detail === 0 && !pressing.current) {
          down();
          up();
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {input ? <Square size={13} fill="currentColor" /> : <Mic size={16} />}
      {stationery && !busy ? (
        <>
          {mode} <kbd>{s.binding}</kbd>
        </>
      ) : (
        <span>{mainLabel}</span>
      )}
    </button>
  );
  const editor = (
    <textarea
      data-voice="field"
      ref={field}
      aria-label={
        inline
          ? "Private meeting note"
          : practice
            ? "Practice sentence"
            : "Message to Mira"
      }
      onSelect={
        inline
          ? (e) => {
              const el = e.currentTarget;
              if (
                el.selectionStart !== s.noteCaret ||
                el.selectionEnd !== s.noteEnd
              )
                set({ noteCaret: el.selectionStart, noteEnd: el.selectionEnd });
            }
          : undefined
      }
      rows={practice ? 2 : 5}
      spellCheck={false}
      placeholder={
        inline
          ? "What do you want to remember?"
          : practice
            ? stationery
              ? "Your words go here…"
              : "Your sentence…"
            : "Reply to Mira…"
      }
      value={value}
      onChange={(e) => {
        const text = e.currentTarget.value;
        set(edit(text));
        if (stationery && practice && !text.trim()) win(false);
        remember(undefined);
        if (sent) phaseChange("idle");
      }}
      onBlur={() => {
        if (take.current) take.current.moved = true;
      }}
      onFocus={stationery && !practice ? () => suggestCaret(false) : undefined}
      onKeyDown={(e) => {
        if (isShortcut(e)) {
          e.preventDefault();
          if (!e.repeat) down();
        }
      }}
    />
  );
  const message = stationery ? (
    <section className="v-mail" aria-label="Sample Mail draft">
      <header>
        <Face name="Mira" size={36} />
        <span>
          To <b>Mira Patel</b>
        </span>
        <small>
          <Mail size={15} /> Mail draft
        </small>
      </header>
      <h2 className="v-subject">{title}</h2>
      <div className="v-letter">
        {editor}
        {showCaret &&
          !s.messageSelection &&
          value === "Hi Mira,\n\nThanks,\nAlex" && (
            <span className="v-slot" aria-hidden="true">
              {!seen && "Your sentence goes here"}
            </span>
          )}
      </div>
    </section>
  ) : (
    <section className="v-mail">
      <header>
        {id === "B2" ? (
          <Face name="Mira" size={32} />
        ) : id === "A2" ? (
          <span aria-hidden="true" className="v-lights" />
        ) : (
          <Mail size={17} />
        )}
        <span>{id === "B2" ? "Mira" : "Mail · Draft"}</span>
        <small>Sample</small>
      </header>
      {id === "C3" && (
        <button
          className="v-task"
          aria-pressed={!!s.reviewedDraft}
          onClick={() => set({ reviewedDraft: !s.reviewedDraft })}
        >
          {s.reviewedDraft ? <CircleCheck size={16} /> : <Square size={16} />}{" "}
          {s.reviewedDraft ? "Reviewed · Undo" : "Review launch date with Mira"}
        </button>
      )}
      {id !== "B2" && (
        <div className="v-to">
          To <b>Mira Patel</b>
        </div>
      )}
      <div className="v-subject">
        {id === "B2" ? "“When can we launch?”" : title}
      </div>
      {editor}
    </section>
  );
  const hint = (
    <div className="v-status" role="status" data-issue={!!recovery}>
      {id === "A3" && !practice && (
        <span className="v-bird" aria-hidden="true" />
      )}
      {input ? (
        <Signal run={true} />
      ) : recovery ? (
        <CircleAlert size={16} />
      ) : sent ? (
        <CircleCheck size={16} />
      ) : phase === "typing" ? (
        <span className="v-ink" />
      ) : (
        <Keyboard size={16} />
      )}
      <span>
        {stationery && phase === "idle" && !recovery
          ? practice && !seen
            ? "Mic off for practice"
            : "Ready to dictate"
          : statusCopy}
      </span>
      {sent && !practice && s.preview !== false && undo && (
        <span className="v-preview">{undo.phrase}</span>
      )}
    </div>
  );
  const recoveryPanel = recovery && (
    <section className="v-recover">
      <b>Saved for this draft</b>
      <p>{recovery}</p>
      <div className="v-actions">
        <button className="v-primary" data-voice="retry" onClick={retry}>
          <RotateCcw size={14} />
          Insert at cursor
        </button>
        <button
          className="v-link"
          onClick={() => {
            set(removeSaved());
            phaseChange("idle");
          }}
        >
          Discard
        </button>
      </div>
    </section>
  );
  const controls = (
    <div className="v-controls">
      {meeting && (
        <div className="v-meeting" aria-live="polite">
          {input ? <MicOff size={15} /> : <Mic size={15} />}
          <span>
            {inline
              ? input
                ? "Dictating · Call mute unchanged"
                : "Mute your call before dictating privately."
              : input
                ? "Meeting mic excluded." +
                  (s.source === "both" ? " Computer audio continues." : "") +
                  " Your call’s mute setting is unchanged."
                : "Meeting mic active" +
                  (s.source === "both" ? " · Computer audio on" : "")}
          </span>
        </div>
      )}
      {(!stationery || recovery) && hint}
      {recoveryPanel || (
        <div className="v-keys">
          {keyControl}
          {busy && (
            <button className="v-link" data-voice="cancel" onClick={cancel}>
              <X size={15} />
              Cancel
            </button>
          )}
          {!busy && undo && (
            <button className="v-link" data-voice="undo" onClick={revert}>
              <Undo2 size={15} />
              Undo
            </button>
          )}
          {!busy && (
            <button
              className="v-icon"
              aria-label="Shortcut settings"
              title="Shortcut settings"
              data-voice="tools"
              aria-expanded={viewTools}
              onClick={() => toggleTools(!viewTools)}
            >
              <SlidersHorizontal size={16} />
            </button>
          )}
        </div>
      )}
      {stationery && !recovery && hint}
      {viewTools && (
        <div className="v-settings">
          <Binding ctx={ctx} disabled={busy} />
          <button
            className="v-link"
            disabled={busy}
            onClick={() => {
              set({ conflict: true });
              toggleTools(false);
            }}
          >
            Try a conflict
          </button>
        </div>
      )}
    </div>
  );

  const phraseInput = review && (
    <input
      className="v-phrase"
      aria-label="Custom test phrase"
      autoFocus={stationery}
      onFocus={stationery ? (e) => e.currentTarget.select() : undefined}
      value={custom}
      onChange={(e) => setCustom(e.currentTarget.value)}
      onKeyDown={
        stationery
          ? (e) => {
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                if (e.key === "Escape") setCustom(priorPhrase.current);
                showReview(false);
                field.current?.focus({ preventScroll: true });
              }
            }
          : undefined
      }
      placeholder="Type a sample"
      disabled={busy}
    />
  );
  const simulation = (
    <div className="v-sim">
      <div className="v-tape">
        <span>{stationery ? "Sample" : "Sample phrase"}</span>
        {stationery && phraseInput}
        <button
          className="v-text"
          aria-expanded={review}
          disabled={busy || !!recovery}
          onClick={editSample}
          title={stationery && !review ? "Change the sample phrase" : undefined}
        >
          {stationery ? review ? "Done" : <em>{current}</em> : current}
          {stationery ? (
            review ? (
              <Check size={13} />
            ) : (
              <Pencil size={13} />
            )
          ) : (
            <ChevronDown size={13} />
          )}
        </button>
      </div>
      {!stationery && phraseInput}
      <select
        aria-label="Simulate dictation"
        disabled={busy || !!recovery}
        value={fault}
        data-voice="fault"
        onChange={(e) => setFault(e.target.value as Fault)}
      >
        <option value="none">
          {stationery ? "Test options" : "Normal speed"}
        </option>
        <option value="slow">Slow insertion</option>
        <option value="failure">Failed insertion</option>
        <option value="revoke">Revoke access</option>
      </select>
    </div>
  );

  return (
    <div
      className={
        inline
          ? "fn-voice-editor"
          : "v-inner " + (practice ? "v-practice" : "v-dictate")
      }
      data-sent={sent}
      data-celebrate={singleWin}
      data-active={input}
      data-used={stationery ? seen : undefined}
      onKeyDownCapture={(e) => {
        if (e.key === "Escape" && busy) {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        }
      }}
      onKeyUp={(e) => {
        if (
          pressing.current &&
          ["Space", "Enter", "KeyM", "KeyK", "F8", "Fn"].includes(e.code)
        ) {
          e.preventDefault();
          up();
        }
      }}
    >
      {inline ? (
        <>
          {editor}
          <div className="v-stage fn-inset" data-v="A1">
            {controls}
            {simulation}
          </div>
        </>
      ) : (
        <>
          {practice && (
            <Print
              ctx={ctx}
              track={track}
              mood={
                input
                  ? "listen"
                  : recovery
                    ? "issue"
                    : singleWin
                      ? "success"
                      : "ready"
              }
            />
          )}
          <section className="v-sheet">
            {practice ? (
              <>
                {!stationery && (
                  <header className="v-tag">
                    {id === "C2" ? "Track 01" : "Voice typing"} <i />{" "}
                    {sent ? "Draft" : "Practice"}
                  </header>
                )}
                <h2>{title}</h2>
                {id === "B2" && (
                  <p className="v-reply">“When can we launch?”</p>
                )}
                {stationery && !seen ? (
                  <p className="v-tips">
                    {s.handsFree ? (
                      <>
                        Tap <strong>{s.binding}</strong> below to start. Tap
                        again to write.
                      </>
                    ) : (
                      <>
                        Hold <strong>{s.binding}</strong> below, then release to
                        write the sample.
                      </>
                    )}
                  </p>
                ) : (
                  !sent &&
                  !seen && (
                    <p className="v-tips">
                      {id === "C2"
                        ? "Pick a clip, then use the on-screen key."
                        : "Use the on-screen key."}{" "}
                      Your mic stays off.
                    </p>
                  )
                )}
                <div className="v-line">
                  {editor}
                  {singleWin &&
                    (stationery ? (
                      <Postmark />
                    ) : (
                      <Stamp className="v-stamp" size={28} />
                    ))}
                </div>
                {controls}
                {s.practiced && !busy && !recovery && (
                  <div className="v-actions">
                    <button
                      className="v-primary"
                      data-voice="mail"
                      onClick={tryInMail}
                    >
                      Try in Mail <ArrowRight size={15} />
                    </button>
                    {stationery && value.trim() && !s.trashed && !s.audio ? (
                      <button
                        className="v-link"
                        data-voice="keep"
                        onClick={() => {
                          const note = s.note.split("\n").includes(value.trim())
                            ? s.note
                            : [s.note, value.trim()].filter(Boolean).join("\n");
                          set({
                            note,
                            noteCaret: note.length,
                            noteEnd: note.length,
                            restoreCaret: true,
                            showSetup: false,
                          });
                          go("note");
                        }}
                      >
                        <NotebookPen size={14} />{" "}
                        {s.note.split("\n").includes(value.trim())
                          ? "View my note"
                          : s.note
                            ? "Add to my note"
                            : "Keep as a note"}
                      </button>
                    ) : ["B1", "B3"].includes(id) &&
                      value.trim() &&
                      !s.trashed ? (
                      <button
                        className="v-link"
                        onClick={() => {
                          set({
                            note: [s.note, value].filter(Boolean).join("\n"),
                          });
                          go("note");
                        }}
                      >
                        <NotebookPen size={14} />
                        Add to {id === "B1" ? "today’s" : "private"} note
                      </button>
                    ) : id === "B2" && value.trim() ? (
                      <button
                        className="v-link"
                        onClick={() => {
                          set({
                            message: [s.message, value]
                              .filter(Boolean)
                              .join("\n"),
                          });
                          go("dictate");
                        }}
                      >
                        Add reply to draft
                      </button>
                    ) : (
                      <button className="v-link" onClick={() => go("sample")}>
                        Try a sample meeting
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                {id === "C2" && (
                  <Print
                    ctx={ctx}
                    track={track}
                    mood={input ? "listen" : sent ? "success" : "ready"}
                  />
                )}
                {stationery ? (
                  <div className="v-mail-paper">
                    {message}
                    {controls}
                  </div>
                ) : (
                  <>
                    {message}
                    {controls}
                  </>
                )}
                {!stationery && !seen && !busy && !recovery && (
                  <p className="v-tips">
                    Click where you want the sentence to go.
                  </p>
                )}
              </>
            )}
            {simulation}
            <footer className="v-foot">
              <button onClick={() => go("home")}>
                <ArrowLeft size={13} /> Home
              </button>
              {practice ? (
                <button
                  onClick={() => go(s.practiced ? "settings" : "dictate")}
                >
                  {s.practiced ? "Voice settings" : "Try in Mail"}{" "}
                  <ArrowRight size={13} />
                </button>
              ) : (
                <button onClick={() => go("setup")}>
                  Practice again <ArrowRight size={13} />
                </button>
              )}
            </footer>
          </section>
        </>
      )}
    </div>
  );
}

export function Voice({ ctx }: { ctx: Context }) {
  const { s, id } = ctx;
  const [confirmed, confirm] = useState(
    s.voiceModel && !s.conflict && s.voiceShortcutChosen !== false,
  );
  const ready = s.voiceModel && s.access && s.mic && !s.conflict && confirmed;
  return (
    <div data-v={id} data-reduced={s.quiet} className="v-stage">
      {ready ? (
        <Draft key={s.route} ctx={ctx} practice={s.route === "setup"} />
      ) : (
        <Setup
          ctx={ctx}
          confirm={confirmed}
          onConfirm={() => {
            confirm(true);
            ctx.set({ voiceShortcutChosen: true });
          }}
        />
      )}
    </div>
  );
}
