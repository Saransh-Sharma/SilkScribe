import { type ReactNode, useState, useRef } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  CalendarPlus,
  ChevronRight,
  CornerDownLeft,
  FileAudio,
  Mic,
  PenLine,
  Play,
  Plus,
  Radio,
  X,
} from "lucide-react";
import { type Context, type State } from "./model";
import { Brand, Face } from "./Common";
import { papers } from "./Review";

function cast(size: number) {
  return (
    <span className="friends">
      {["Mira", "Dev", "Sam"].map((name) => (
        <Face key={name} name={name} size={size} />
      ))}
    </span>
  );
}
function page(s: State, title: string, note: string) {
  const docs = { ...s.review?.docs };
  let number = 1;
  while (docs["page-" + number]) number++;
  const key = "page-" + number;
  docs[key] = {
    title:
      title.trim() ||
      note.trim().split("\n")[0].slice(0, 55) ||
      "Untitled note",
    note,
    folder: "",
    pinned: false,
    trashed: false,
    turns: [],
    past: [],
    future: [],
  };
  return { docs, key };
}

// Preparing the sample call must never put an unrelated page in its notes.
export function prepareCall(s: State): Partial<State> {
  if (!s.personal || s.audio || s.capture !== "idle") return {};
  const { docs, key } = page(s, s.title, s.note);
  if (!s.title.trim() && !s.note.trim()) delete docs[key];
  else
    Object.assign(docs[key], {
      folder: s.folder,
      pinned: s.pinned,
      trashed: s.trashed,
    });
  delete docs.launch;
  const pending = s.savedVoice?.note;
  if (pending) {
    const recovery = page(
      { ...s, review: { docs } },
      "Unplaced dictation",
      pending.phrase,
    );
    Object.assign(docs, recovery.docs);
  }
  return {
    personal: false,
    noteEnd: 0,
    inlineVoice: false,
    savedVoice: { ...s.savedVoice, note: undefined },
    ...(s.recoveryField === "note"
      ? { recoveryField: undefined, voiceRecovery: "", voiceRange: undefined }
      : {}),
    title: "Launch review",
    note: "",
    noteCaret: 0,
    folder: "",
    pinned: false,
    trashed: false,
    showSetup: false,
    review: {
      ...s.review,
      docs,
      selected: "launch",
      matched: undefined,
      reader: undefined,
    },
  };
}

export function FirstPage({ ctx }: { ctx: Context }) {
  const { s, go, set } = ctx;
  const line = useRef<HTMLInputElement>(null);
  const fresh = s.personal && !s.audio && s.capture === "idle" && !s.trashed;
  const [focused, focus] = useState(false);
  const open = () => {
    if (fresh)
      set({
        noteCaret: line.current?.selectionStart ?? s.note.length,
        noteEnd: line.current?.selectionEnd ?? s.note.length,
        showSetup: false,
      });
    go("note");
  };
  return (
    <>
      <header className="a-mast">
        <button
          className="fn-word"
          aria-label="Install guide"
          title="Install guide"
          onClick={() => go("site")}
        >
          <Brand />
        </button>
        <div className="a-flex">
          <button
            className="a-link"
            onClick={() => go("import")}
            aria-label="Import audio"
          >
            <FileAudio size={16} /> <span>Import audio</span>
          </button>
          <button className="a-link" onClick={() => go("home")}>
            Open Home <ArrowUpRight size={16} />
          </button>
        </div>
      </header>
      <div className="fn-intro">
        <div className="fn-star" data-tilt={focused}>
          <Face size={78} />
        </div>
        <h1>What’s on your mind?</h1>
        <form
          className="fn-line"
          onSubmit={(e) => {
            e.preventDefault();
            open();
          }}
        >
          <PenLine size={19} strokeWidth={1.65} />
          {fresh ? (
            <input
              ref={line}
              aria-label="First line of a private note"
              placeholder="Start a private note…"
              value={s.note}
              onChange={(e) =>
                set({
                  note: e.target.value,
                  noteCaret: e.target.selectionStart ?? undefined,
                })
              }
              onFocus={() => focus(true)}
              onBlur={() => focus(false)}
            />
          ) : (
            <span>{s.title || "Continue writing"}</span>
          )}
          <button type="submit" aria-label="Open a note" title="Open a note">
            {focused || s.note ? (
              <CornerDownLeft size={17} />
            ) : (
              <ArrowRight size={18} />
            )}
          </button>
        </form>
        <div className="a-actions">
          <button
            className="act"
            onClick={() => go(s.voiceDone ? "dictate" : "setup")}
          >
            <Mic size={17} />
            {s.voiceDone ? "Dictate in Mail" : "Try voice typing"}
          </button>
          <button
            className="btn2"
            onClick={() => {
              set({ showSetup: !s.audio && s.capture === "idle" });
              go("note");
            }}
          >
            <Radio size={18} />
            {s.audio || s.capture !== "idle"
              ? "Open meeting"
              : "Set up recording"}
          </button>
        </div>
      </div>
      <button
        className="fn-taste"
        onClick={() => go("sample")}
        aria-label="Explore a meeting"
      >
        {cast(29)}
        <span>Explore a meeting</span>
        <Play size={12} fill="currentColor" />
        15s
      </button>
    </>
  );
}

export function FieldHome({
  ctx,
  daybar,
  recentImports,
  open,
}: {
  ctx: Context;
  daybar: ReactNode;
  recentImports: ReactNode;
  open: (reader?: string) => void;
}) {
  const { s, go, set } = ctx;
  const [creating, create] = useState(false);
  const canDictate =
    s.voiceDone ||
    (s.practiced && s.mic && s.access && s.voiceModel && !s.conflict);
  const current = s.capture !== "idle";
  const meeting = s.calendar && s.day === 2 && (!s.trashed || s.personal);
  const held = !!(
    s.audio ||
    current ||
    s.joined ||
    s.title.trim() ||
    s.note.trim() ||
    s.trashed
  );
  const ready = s.job === "ready";
  const audioStatus = ready
    ? "Transcript ready"
    : s.job === "running"
      ? "Transcribing…"
      : s.reason === "Saved for later"
        ? "Saved for later"
        : s.reason || "Audio saved";
  const action = current
    ? "Return to meeting"
    : ready
      ? "Review meeting"
      : s.audio
        ? "Open saved audio"
        : s.joined
          ? "Open note"
          : "Join";
  const hasPrivatePage = s.personal && !s.audio && !current;
  const display =
    s.title.trim() ||
    s.note.trim().split("\n")[0].slice(0, 55) ||
    "Untitled note";
  const goToPage = (key: string, docs = s.review?.docs) => {
    set({
      review: {
        ...s.review,
        docs,
        selected: key,
        reader: "Private",
        matched: undefined,
      },
    });
    go("review");
  };
  const openCall = (join = false) => {
    if (!hasPrivatePage && (current || s.audio || s.trashed)) return open();
    set({ ...prepareCall(s), joined: join || s.joined, showSetup: false });
    go("note");
  };
  const createNote = () => {
    if (held) {
      create(true);
      return;
    }
    set({ personal: true, showSetup: false });
    go("note");
  };
  const extras = Object.keys(s.review?.docs || {})
    .filter((k) => /^page-\d+$/.test(k))
    .reverse();
  if (s.returning) extras.push("field", "brief");
  const recent = (
    title: string,
    text: string,
    when: string,
    fn: () => void,
    key: string,
  ) => (
    <button className="h-item fn-page" onClick={fn} key={key}>
      {key === "launch" && (s.audio || current) ? (
        <AudioLines size={17} />
      ) : (
        <PenLine size={17} />
      )}
      <span>
        <strong>{title}</strong>
        <small>{text === title ? "Private note" : text}</small>
      </span>
      <time>{when}</time>
      <ChevronRight size={15} />
    </button>
  );
  const visible = extras.filter((key) => !s.review?.docs[key]?.trashed);
  const imported = ["audio", "timed"].some(
    (k) => s.review?.docs?.[k] && !s.review.docs[k].trashed,
  );
  const showMain = !s.trashed && held && (!meeting || hasPrivatePage);
  return (
    <>
      <div className="h-horizon">
        <h1 className="a-title">
          {s.returning
            ? s.dark
              ? "Good evening, Alex."
              : "Good morning, Alex."
            : "Your notebook"}
        </h1>
        <p>Wednesday, April 14</p>
      </div>
      <div className="a-actions fn-tools">
        <button className="act" onClick={createNote}>
          <Plus size={17} /> New note
        </button>
        <button
          className="btn2"
          onClick={() => go(canDictate ? "dictate" : "setup")}
        >
          <AudioLines size={17} />
          {canDictate ? "Dictate" : "Try voice typing"}
          {canDictate && <kbd>{s.binding}</kbd>}
        </button>
        {!s.calendar && !s.audio && !current && (
          <button
            className="btn2"
            onClick={() => {
              set({ showSetup: true });
              go("note");
            }}
          >
            <Mic size={16} /> Set up recording
          </button>
        )}
        <button className="a-link" onClick={() => go("import")}>
          <FileAudio size={16} /> Import
        </button>
      </div>
      {creating && (
        <form
          className="fn-create a-flex"
          onSubmit={(e) => {
            e.preventDefault();
            const text = s.pageDraft?.trim();
            if (!text) return;
            const { docs, key } = page(s, "", text);
            set({ pageDraft: "" });
            goToPage(key, docs);
          }}
        >
          <PenLine size={18} />
          <input
            autoFocus
            aria-label="Start a private note"
            placeholder="Start a private note…"
            value={s.pageDraft || ""}
            onChange={(e) => set({ pageDraft: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape") create(false);
            }}
          />
          <button
            type="submit"
            className="a-link"
            disabled={!s.pageDraft?.trim()}
          >
            Open note <ArrowRight size={14} />
          </button>
          <button
            type="button"
            aria-label="Close draft"
            className="a-link"
            onClick={() => create(false)}
          >
            <X size={16} />
          </button>
        </form>
      )}
      {daybar}
      {s.calendar && (
        <div className="h-row">
          <h2>
            {s.day === 2
              ? s.audio
                ? "Today"
                : "Coming up"
              : [
                  "Monday",
                  "Tuesday",
                  "Wednesday",
                  "Thursday",
                  "Friday",
                  "Saturday",
                  "Sunday",
                ][s.day]}
          </h2>
          {s.day !== 2 && (
            <button className="a-link" onClick={() => set({ day: 2 })}>
              Today <ArrowRight size={14} />
            </button>
          )}
        </div>
      )}
      {meeting ? (
        <div className="h-event">
          <button className="h-item" onClick={() => openCall()}>
            <time>10:00</time>
            <span>
              <strong>{hasPrivatePage ? "Launch review" : display}</strong>
              <small>
                Teams ·{" "}
                {current ? "In progress" : s.audio ? audioStatus : "30 min"}
              </small>
            </span>
            {cast(34)}
          </button>
          <button
            className="btn2"
            data-action="join"
            onClick={() => openCall(true)}
          >
            {action}
            {action === "Join" ? (
              <ArrowUpRight size={15} />
            ) : (
              <ChevronRight size={15} />
            )}
          </button>
        </div>
      ) : (
        <div className={"h-empty" + (!s.calendar ? " fn-calendar" : "")}>
          {s.calendar ? "No meetings scheduled." : ""}
          {!s.calendar && (
            <button
              className="a-link"
              onClick={() => set({ calendar: true, day: 2 })}
            >
              <CalendarPlus size={16} /> Try the sample calendar
            </button>
          )}
        </div>
      )}
      <div className="h-row">
        <h2>Recent</h2>
        <button onClick={() => go("library")} className="a-link">
          Library <ArrowRight size={14} />
        </button>
      </div>
      {showMain &&
        recent(
          display,
          s.audio
            ? audioStatus
            : current
              ? "Recording"
              : s.note || "Private note",
          "Today",
          () => open(),
          "launch",
        )}
      {recentImports}
      {visible.map((key) => {
        const d = s.review?.docs?.[key] || papers[key as keyof typeof papers];
        return recent(
          d.title,
          d.note || "Private note",
          papers[key as keyof typeof papers]?.day || "Today",
          () => goToPage(key),
          key,
        );
      })}
      {!visible.length && !showMain && !imported && (
        <div className="h-empty">
          <span>Your first note will appear here.</span>
          <button className="a-link" onClick={() => go("sample")}>
            <BookOpen size={16} /> Explore a meeting
          </button>
        </div>
      )}
    </>
  );
}
