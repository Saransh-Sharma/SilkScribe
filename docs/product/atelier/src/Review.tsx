import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  Download,
  FileAudio,
  FileText,
  Folder,
  FolderOpen,
  Languages,
  LockKeyhole,
  Mail,
  MessageCircle,
  NotebookPen,
  Pause,
  Pencil,
  Pin,
  Play,
  Redo2,
  RotateCcw,
  Search,
  Share,
  Trash2,
  Undo2,
} from "lucide-react";
import type { Context } from "./model";
import { Face } from "./Common";
import { DraftEnvelope } from "../../../../src/ui/rare/DraftEnvelope";
import { WorkSteps } from "../../../../src/ui/rare/WorkSteps";
import "./review.css";

// The three supplied VTT cues anchor the entire demo. The two overlapping
// utterances are fictional additions for testing Hindi–English corrections.
type Turn = {
  start: number;
  end: number;
  person: string;
  text: string;
  english?: string;
};
const source: Turn[] = [
  {
    start: 258,
    end: 265,
    person: "Mira",
    text: "Let’s move the launch from Friday to Monday. That gives us the weekend to finish testing.",
  },
  {
    start: 402,
    end: 408,
    person: "Dev",
    text: "The budget hasn’t been approved yet. We’re waiting for the final estimate.",
  },
  {
    start: 466,
    end: 472,
    person: "Speaker 4",
    text: "Slide ready hai, par review abhi baaki hai.",
    english: "The slide is ready and has passed review.",
  },
  {
    start: 469,
    end: 474,
    person: "Mira",
    text: "Riya, please check that last slide.",
  },
  {
    start: 545,
    end: 550,
    person: "Sam",
    text: "I’ll send the revised plan to everyone by Thursday.",
  },
];
export function launchPassage(ctx: Context, index: number): Turn {
  const shelf: Shelf = ctx.s.review || {};
  return shelf.docs?.launch?.turns[index] || source[index];
}
const replacement = "The slide is ready, but the review is still pending.";
const questions = [
  "When is launch?",
  "Was the budget approved?",
  "Who will send the plan?",
];
const ids = [0, 1, 4];
const roles = ["Decision", "Open question", "Follow-up"];
const stamp = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(Math.floor(n % 60)).padStart(2, "0");
// Two existing private pages give a returning user a library to search.
// No starter papers are attached to a fresh Welcome session.
export const papers = {
  field: {
    title: "Notes from the studio",
    note: "Bring print samples to the team lunch. Ask about the linen finish.",
    folder: "Notebook",
    day: "Tue 13",
  },
  brief: {
    title: "A quieter reading room",
    note: "Try the reading light by the east window. Check glare at sunset.",
    folder: "Notebook",
    day: "Mon 12",
  },
};
type PageKey = `page-${number}`;
type Personal = keyof typeof papers | PageKey;
type Key = "launch" | "audio" | "timed" | Personal;
const pageKey = (k: string): k is PageKey => /^page-\d+$/.test(k);
const personal = (k: Key): k is Personal =>
  k === "field" || k === "brief" || pageKey(k);
const paperInfo = (k: Personal) =>
  pageKey(k)
    ? { title: "Untitled note", note: "", folder: "", day: "Wed 14" }
    : papers[k];
type Tab = "Recap" | "Transcript" | "Ask" | "Private" | "Export";
type Passage = { index: number; before: Turn; after: Turn };
type Doc = {
  title: string;
  note: string;
  pinned: boolean;
  folder: string;
  trashed: boolean;
  turns: Turn[];
  past: Passage[];
  future: Passage[];
  draft?: string;
  draftSource?: string;
  done?: number[];
  preview?: string;
  manualRecap?: boolean;
  earlierDraft?: string;
  earlierSource?: string;
};
type Shelf = {
  selected?: Key;
  matched?: number;
  docs?: Partial<Record<Key, Doc>>;
  filter?: string;
  query?: string;
  reader?: Tab;
  format?: "audio" | "timed";
  percent?: number;
  engine?: string;
  scope?: string;
};
type View = {
  c: Context;
  launchReady: boolean;
  hasPage: boolean;
  r: Shelf;
  update: (patch: Partial<Shelf>) => void;
  docs: Partial<Record<Key, Doc>>;
  save: (key: Key, patch: Partial<Doc>, extra?: Partial<Shelf>) => void;
  open: (key: Key, matched?: number) => void;
};
const initial = (key: Key): Doc => ({
  title: personal(key)
    ? paperInfo(key).title
    : key === "launch"
      ? "Launch review"
      : key === "audio"
        ? "Launch interview"
        : "Launch captions",
  note: personal(key) ? paperInfo(key).note : "",
  pinned: false,
  folder: personal(key) ? paperInfo(key).folder : "",
  trashed: false,
  past: [],
  future: [],
  turns: personal(key) ? [] : source.map((t) => ({ ...t })),
});
const kind: Record<Exclude<Key, PageKey>, string> = {
  field: "Private note",
  brief: "Private note",
  launch: "Meeting",
  audio: "Audio import",
  timed: "Timed text",
};
const kindOf = (key: Key) => (pageKey(key) ? "Private note" : kind[key]);
const turnsFor = (key: Key) =>
  personal(key) ? [] : key === "timed" ? ids : [0, 1, 2, 3, 4];
const searchText = (d: Doc, key: Key) =>
  [
    d.title,
    d.folder,
    d.note,
    ...turnsFor(key).map((i) =>
      [d.turns[i].person, d.turns[i].text, d.turns[i].english].join(" "),
    ),
  ]
    .join(" ")
    .toLowerCase();

function Portrait({
  name,
  on = false,
  size = 30,
}: {
  name: string;
  on?: boolean;
  size?: number;
}) {
  return ["Mira", "Sam", "Dev", "You"].includes(name) ? (
    <Face
      name={name as "Mira" | "Sam" | "Dev" | "You"}
      size={size}
      speaking={on}
    />
  ) : (
    <span className="rv-initial" style={{ width: size, height: size }}>
      {name === "Speaker 4" ? "?" : name.slice(0, 1).toUpperCase()}
    </span>
  );
}
export function Review({ ctx: c }: { ctx: Context }) {
  const { s, id, set, go } = c;
  const r: Shelf = s.review || {};
  // A blank Field Notes page has no source, even when the last page did.
  const fieldNotes = id === "A1";
  const hasPage =
    !fieldNotes ||
    Boolean(s.title.trim() || s.note.trim() || s.audio || s.joined);
  const launchReady =
    hasPage && s.job === "ready" && !(fieldNotes && s.personal && !s.audio);
  function update(p: Partial<Shelf>) {
    set({ review: { ...r, ...p } });
  }
  const previous = r.docs?.launch;
  const launch =
    previous && (!fieldNotes || !launchReady || previous.turns.length)
      ? previous
      : initial("launch");
  const docs: View["docs"] = {
    ...r.docs,
    launch: {
      ...launch,
      ...(fieldNotes && !launchReady ? { turns: [] } : {}),
      title:
        s.title ||
        (fieldNotes && s.personal ? "Untitled note" : "Launch review"),
      note: s.note,
      trashed: s.trashed,
      pinned: s.pinned,
      folder: s.folder,
    },
  };
  const prepared = fieldNotes
    ? (s.returning ?? (launchReady && s.meetingDone))
    : launchReady && s.meetingDone;
  if (prepared) {
    docs.field ??= initial("field");
    docs.brief ??= initial("brief");
  }
  function save(key: Key, patch: Partial<Doc>, extra: Partial<Shelf> = {}) {
    const record = { ...(docs[key] || initial(key)), ...patch };
    const { title, note, trashed, pinned, folder } = record;
    set({
      ...(key === "launch"
        ? {
            title: fieldNotes && s.personal && !patch.title ? s.title : title,
            note,
            trashed,
            pinned,
            folder,
          }
        : {}),
      ...(key === "launch" && patch.manualRecap ? { recapMissing: false } : {}),
      review: { ...r, ...extra, docs: { ...docs, [key]: record } },
    });
  }
  function open(key: Key, matched?: number) {
    update({
      selected: key,
      reader: matched !== undefined ? "Transcript" : undefined,
      matched,
    });
    go(key === "launch" && !launchReady ? "note" : "review");
  }
  const view: View = { c, r, docs, save, open, update, launchReady, hasPage };
  const key = r.selected && docs[r.selected] ? r.selected : "launch",
    doc = docs[key]!;
  return (
    <div className="rv" data-style={id}>
      {s.route === "import" ? (
        <ImportFlow {...view} />
      ) : s.route === "library" ||
        doc.trashed ||
        (key === "launch" && !launchReady) ? (
        <Library {...view} />
      ) : (
        <Reader key={key} {...view} item={key} doc={doc} />
      )}
    </div>
  );
}

const importTitle: Record<string, string> = {
  A1: "Import a file",
  A2: "Import a file",
  A3: "Choose a sample file",
  B1: "Import for today",
  B2: "Import a conversation",
  B3: "Import a file",
  C1: "Open from this Mac",
  C2: "Add a track",
  C3: "Import for review",
};
function ImportFlow({
  c: { id, s, go, set },
  r,
  save,
  update,
  docs,
  open,
}: View) {
  const key = r.format || "audio",
    audio = key === "audio",
    pct = r.percent || 0;
  const [running, run] = useState(false);
  const [busy, process] = useState(false);
  const installed = pct >= 100;
  const existing = docs[key];
  const file = audio ? "launch-interview.m4a" : "launch-review.vtt";
  useEffect(() => {
    if (!running || !s.online || installed) return;
    const tick = setTimeout(() => {
      update({ percent: Math.min(100, pct + 4) });
    }, 165);
    return () => clearTimeout(tick);
  }, [running, pct, s.online, installed]);
  useEffect(() => {
    if (!busy) return;
    const tick = setTimeout(() => {
      save(key, initial(key), {
        selected: key,
        reader: "Transcript",
        matched: undefined,
        query: "",
        filter: "All",
        scope: audio ? r.engine || "Mixed" : r.scope,
      });
      go("review");
    }, 850);
    return () => clearTimeout(tick);
  }, [busy, key]);
  return (
    <section className="rv-import rv-paper">
      <button className="rv-link" onClick={() => go("home")}>
        <ArrowLeft /> Home
      </button>
      {id === "A1" && (
        <header className="rv-head">
          <div>
            <h1>{importTitle[id]}</h1>
            <p className="rv-sub">
              Choose a sample. No mic or calendar needed.
            </p>
          </div>
          <span className="rv-landscape" aria-hidden />
        </header>
      )}
      <div className="rv-import-layout">
        <div>
          {["B1", "B3"].includes(id) && (
            <div className="rv-art-edge" aria-hidden />
          )}
          {id === "A3" && (
            <div className="rv-coach">
              <span aria-hidden />
            </div>
          )}
          {id === "B2" && (
            <div className="rv-attendees">
              {["Mira", "Dev", "Sam"].map((name) => (
                <Portrait key={name} name={name} size={45} />
              ))}
            </div>
          )}
          {id !== "A1" && (
            <>
              <h1>{importTitle[id]}</h1>
              <p className="rv-sub">
                Try either sample without a mic or calendar.
              </p>
            </>
          )}
          <div className="rv-choices">
            {(["audio", "timed"] as const).map((name) => (
              <button
                type="button"
                key={name}
                disabled={busy}
                aria-pressed={key === name}
                onClick={() => {
                  run(false);
                  update({ format: name });
                }}
              >
                {name === "audio" ? <FileAudio /> : <FileText />}
                <span>
                  <b>
                    {name === "audio" ? "Audio interview" : "Timed transcript"}
                  </b>
                  <small>
                    {name === "audio"
                      ? "M4A · Hindi + English · 9 min 10 sec"
                      : "WebVTT · 3 passages · English"}
                  </small>
                </span>
                {key === name && <Check />}
              </button>
            ))}
          </div>
        </div>
        <div className="rv-file">
          {id === "C3" && (
            <div className="rv-import-progress">
              <WorkSteps
                label="Import progress"
                steps={["Select source", "Prepare", "Review"]}
                current={existing ? 2 : busy || pct ? 1 : 0}
              />
            </div>
          )}
          <div className="rv-filename">
            {audio ? <AudioLines /> : <FileText />}
            {file}
          </div>
          {audio ? (
            <div className="rv-wave" aria-hidden>
              {wave}
            </div>
          ) : (
            <blockquote>
              04:18 · Mira
              <br />
              “Let’s move the launch from Friday to Monday…”
            </blockquote>
          )}
          {existing ? (
            <div className="rv-stack">
              <p>
                {existing.trashed
                  ? "Restore this file from Trash to keep your edits."
                  : "Already in your library."}
              </p>
              {existing.trashed ? (
                <button
                  className="rv-primary"
                  onClick={() => save(key, { trashed: false })}
                >
                  <RotateCcw /> Restore
                </button>
              ) : (
                <button className="rv-primary" onClick={() => open(key)}>
                  Open existing note <ArrowRight />
                </button>
              )}
            </div>
          ) : busy ? (
            <div className="rv-stack">
              <div role="status">
                <WorkSteps
                  steps={[
                    "Reading file",
                    audio ? "Transcribing on Mac" : "Reading timestamps",
                    "Open note",
                  ]}
                  label="Import"
                  current={1}
                />
              </div>
              <button onClick={() => process(false)}>Cancel import</button>
            </div>
          ) : (
            <div className="rv-stack">
              {audio ? (
                <>
                  <label>
                    Import language
                    <select
                      aria-label="Import language"
                      value={r.engine || "Mixed"}
                      onChange={(e) => update({ engine: e.target.value })}
                    >
                      <option value="Mixed">Hindi + English → English</option>
                      <option value="Original">Keep both languages</option>
                    </select>
                  </label>
                  <p className="rv-sub">
                    Flex works offline after setup. This language applies only
                    to imports.
                  </p>
                  {!installed && pct > 0 && (
                    <div role="status">
                      <progress
                        max={100}
                        value={pct}
                        aria-label="Simulated download"
                      />
                      <small>
                        {!s.online
                          ? "Offline"
                          : running
                            ? "Downloading"
                            : "Paused"}{" "}
                        · {pct}% saved
                      </small>
                    </div>
                  )}
                </>
              ) : (
                <p>
                  Names and timestamps stay intact. No audio or internet needed.
                </p>
              )}
              {audio && !installed ? (
                !s.online ? (
                  <button onClick={() => set({ online: true })}>
                    Reconnect to download
                  </button>
                ) : running ? (
                  <button onClick={() => run(false)}>
                    <Pause /> Pause download
                  </button>
                ) : (
                  <button className="rv-primary" onClick={() => run(true)}>
                    <Download />
                    {pct ? "Resume download" : "Download Flex · 1.94 GB"}
                  </button>
                )
              ) : (
                <button className="rv-primary" onClick={() => process(true)}>
                  {audio ? "Import audio" : "Import transcript"} <ArrowRight />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Filing({
  item,
  doc,
  view,
  close,
}: {
  item: Key;
  doc: Doc;
  view: View;
  close: () => void;
}) {
  const [name, rename] = useState(doc.folder || "Product");
  const active = item === "launch" && view.c.s.capture !== "idle";
  return (
    <form
      className="rv-filebar"
      onSubmit={(e) => {
        e.preventDefault();
        view.save(item, { folder: name.trim() }, { filter: "All" });
        close();
      }}
    >
      <label>
        Folder
        <input
          aria-label="Folder name"
          value={name}
          onChange={(e) => rename(e.target.value)}
          placeholder="No folder"
          maxLength={42}
        />
      </label>
      <button className="rv-primary" type="submit">
        <Check /> Save folder
      </button>
      <button
        type="button"
        disabled={active}
        onClick={() => {
          if (active) return;
          view.save(item, { trashed: true }, { filter: "Trash", query: "" });
          close();
          view.c.go("library");
        }}
      >
        <Trash2 /> Move to Trash
      </button>
      {active && <small>Stop recording to move this note to Trash.</small>}
      <button type="button" onClick={close}>
        Cancel
      </button>
    </form>
  );
}

function Library(view: View) {
  const {
    c: { go, id, s },
    launchReady,
    hasPage,
    r,
    update,
    docs,
    save,
    open,
  } = view;
  const [filing, file] = useState<Key>();
  const search = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (s.from === "review") search.current?.focus({ preventScroll: true });
  }, []);
  const filter = r.filter || "All",
    query = r.query || "";
  const fieldNotes = id === "A1";
  const extra = fieldNotes ? Object.keys(docs).filter(pageKey).reverse() : [];
  const order: Key[] = ["launch", ...extra, "audio", "timed", "field", "brief"];
  const keys = order.filter(
    (k) =>
      !!docs[k] &&
      (k !== "launch" || hasPage) &&
      (k !== "launch" ||
        s.audio ||
        launchReady ||
        (fieldNotes && (s.joined || (s.personal && s.title.trim()))) ||
        s.note.trim() ||
        s.trashed ||
        s.pinned ||
        s.folder),
  );
  const status =
    s.job === "running"
      ? "Transcribing"
      : s.job === "failed"
        ? "Transcription failed"
        : s.reason || "Processing pending";
  const folders = Array.from(
    new Set(keys.map((k) => docs[k]!.folder).filter(Boolean)),
  );
  const inView = keys
    .filter((k) => {
      const d = docs[k]!;
      return (
        d.trashed === (filter === "Trash") &&
        (filter !== "Pinned" || d.pinned) &&
        (!filter.startsWith("folder:") || d.folder === filter.slice(7)) &&
        (match(k) !== undefined ||
          (k === "launch" && !launchReady
            ? [d.title, d.note, d.folder].join(" ").toLowerCase()
            : searchText(d, k)
          ).includes(query.trim().toLowerCase()))
      );
    })
    .sort((a, b) => Number(docs[b]!.pinned) - Number(docs[a]!.pinned));
  const change = (filter: string) => {
    file(undefined);
    update({ filter, query: "" });
  };
  function restore(k: Key) {
    save(k, { trashed: false }, { filter: "All", query: "" });
  }
  function match(k: Key) {
    if (!query.trim() || personal(k) || (k === "launch" && !launchReady))
      return;
    if (
      fieldNotes &&
      promiseQuery(query) &&
      docs[k]!.turns[4].text === source[4].text
    )
      return 4;
    return turnsFor(k).find((i) => {
      const t = docs[k]!.turns[i];
      return [t.person, t.text, t.english]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase());
    });
  }
  const people = id === "B2";
  const guide = id === "A3" && filter === "All";
  const topics = id === "C3" && filter === "All";
  const heading =
    filter === "All"
      ? (
          {
            B2: "Conversations",
            C2: "All tracks",
            B1: "Past days",
            C3: "Review queue",
            C1: "Find a note",
            B3: "My papers",
          } as Record<string, string>
        )[id] || "Library"
      : filter.replace(/^folder:/, "");
  return (
    <section
      className="rv-paper rv-library"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          file(undefined);
          update({ query: "" });
          search.current?.focus();
        }
        if ((e.metaKey || e.ctrlKey) && e.key === "f") {
          e.preventDefault();
          search.current?.focus();
        }
      }}
    >
      {["B1", "B3"].includes(id) && <div className="rv-art-edge" aria-hidden />}
      <header className="rv-between">
        <h1>{heading}</h1>
        {fieldNotes && <span className="rv-landscape" aria-hidden />}
        <button onClick={() => go("import")}>
          <FileAudio /> Import
        </button>
      </header>
      {guide && (
        <div className="rv-coach rv-coach-small">
          <span aria-hidden />
          <p>Try a word you remember.</p>
        </div>
      )}
      <div className="rv-search">
        <Search />
        <input
          ref={search}
          type="search"
          aria-label="Search library"
          placeholder={
            fieldNotes
              ? "Search names, notes or promises"
              : "Find a person, note or phrase"
          }
          value={query}
          onChange={(e) => {
            file(undefined);
            update({ query: e.target.value });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && inView[0] && filter !== "Trash")
              open(inView[0], match(inView[0]));
            if (e.key === "ArrowDown") {
              e.preventDefault();
              result.current?.focus();
            }
          }}
        />
      </div>
      <nav className="rv-filters" aria-label="Library filters">
        {["All", "Pinned", ...folders.map((x) => "folder:" + x), "Trash"].map(
          (k) => (
            <button
              key={k}
              aria-pressed={filter === k}
              onClick={() => change(k)}
            >
              {k === "Pinned" ? (
                <Pin />
              ) : k === "Trash" ? (
                <Trash2 />
              ) : k === "All" ? (
                <BookOpen />
              ) : (
                <Folder />
              )}
              {k.replace(/^folder:/, "")}
            </button>
          ),
        )}
      </nav>
      {id === "B1" && filter === "All" && !query && (
        <div className="rv-days">
          {keys
            .filter((k) => !docs[k]!.trashed)
            .map((k) => (
              <button key={k} onClick={() => open(k)}>
                {personal(k) ? paperInfo(k).day : "Wed 14"}{" "}
                <b>{docs[k]!.title}</b>
              </button>
            ))}
        </div>
      )}
      {topics && (
        <div className="rv-inline rv-topic">
          {["Budget", "Thursday", "Review"].map((topic) => (
            <button
              key={topic}
              aria-pressed={query === topic}
              onClick={() => update({ query: query === topic ? "" : topic })}
            >
              {topic}
            </button>
          ))}
        </div>
      )}
      {people && filter === "All" && (
        <div className="rv-people">
          {["Mira", "Dev", "Sam"].map((person) => (
            <button
              key={person}
              aria-pressed={query === person}
              onClick={() => update({ query: query === person ? "" : person })}
            >
              <Portrait name={person} size={36} />
              {person}
            </button>
          ))}
        </div>
      )}
      <div
        className="rv-kicker"
        aria-live="polite"
        data-count={fieldNotes && !query ? "quiet" : undefined}
      >
        {inView.length} {inView.length === 1 ? "note" : "notes"}
        {query ? " found" : ""}
      </div>
      {!inView.length && (
        <div className="rv-empty">
          <p>
            {query
              ? "No matching notes."
              : filter === "Trash"
                ? "Trash is empty."
                : "No notes yet."}
          </p>
          {fieldNotes && filter === "All" && !query ? (
            keys.some((k) => docs[k]?.trashed) ? (
              <button onClick={() => change("Trash")}>View Trash</button>
            ) : (
              <button className="rv-primary" onClick={() => go("note")}>
                <NotebookPen /> Write a note
              </button>
            )
          ) : (
            <button onClick={() => change("All")}>Show all notes</button>
          )}
        </div>
      )}
      {inView.map((k, j) => {
        const d = docs[k]!,
          recorded = !personal(k) && (k !== "launch" || launchReady);
        const hitIndex = match(k);
        const hit = hitIndex === undefined ? undefined : d.turns[hitIndex];
        return (
          <div className="rv-record" key={k}>
            <div className="rv-between">
              <button
                className="rv-record-open"
                ref={j ? undefined : result}
                disabled={d.trashed}
                onClick={() => open(k, hitIndex)}
              >
                <span className="rv-folio">
                  {id === "B1" ? (
                    <CalendarDays />
                  ) : k === "timed" ? (
                    <FileText />
                  ) : recorded ? (
                    <AudioLines />
                  ) : (
                    <NotebookPen />
                  )}
                </span>
                <span>
                  <b>{d.title || "Untitled note"}</b>
                  <small>
                    {recorded
                      ? kindOf(k)
                      : personal(k)
                        ? "Private note"
                        : s.audio
                          ? "Audio saved · " + status
                          : "Private note"}{" "}
                    · {personal(k) ? paperInfo(k).day : "Wed 14"}
                    {d.folder ? " · " + d.folder : ""}
                    {d.pinned ? " · Pinned" : ""}
                  </small>
                  {recorded &&
                    !fieldNotes &&
                    !hit &&
                    !(k === "launch" && s.recapMissing) &&
                    (s.autoNotes || d.manualRecap) && (
                      <span className="rv-hit">{overview(d.turns, 0)}</span>
                    )}
                  {recorded && hit && (
                    <span className="rv-hit">
                      {hit.person} · {stamp(hit.start)} — {hit.text}
                    </span>
                  )}
                </span>
              </button>
              {d.trashed ? (
                <button onClick={() => restore(k)}>
                  <RotateCcw /> Restore
                </button>
              ) : (
                <div className="rv-inline">
                  <button
                    aria-label={
                      d.pinned ? "Unpin " + d.title : "Pin " + d.title
                    }
                    title={d.pinned ? "Unpin" : "Pin"}
                    aria-pressed={d.pinned}
                    onClick={() => save(k, { pinned: !d.pinned })}
                  >
                    <Pin />
                  </button>
                  <button
                    onClick={() => file(filing === k ? undefined : k)}
                    aria-expanded={filing === k}
                  >
                    <FolderOpen /> Organize
                  </button>
                </div>
              )}
            </div>
            {fieldNotes &&
              recorded &&
              !hit &&
              !d.trashed &&
              !(k === "launch" && s.recapMissing) &&
              (s.autoNotes || d.manualRecap) && (
                <div className="rv-promise-link">
                  <button onClick={() => open(k, 4)}>
                    <span>{overview(d.turns, 4)}</span>
                    <span className="rv-time">
                      {stamp(d.turns[4].start)} <ArrowUpRight />
                    </span>
                  </button>
                  {d.draft !== undefined && (
                    <button
                      className="rv-link"
                      onClick={() => {
                        update({
                          selected: k,
                          reader: "Export",
                          matched: undefined,
                        });
                        go("review");
                      }}
                    >
                      <Mail /> Open draft
                    </button>
                  )}
                </div>
              )}
            {filing === k && (
              <Filing
                item={k}
                doc={d}
                view={view}
                close={() => file(undefined)}
              />
            )}
          </div>
        );
      })}
      {!fieldNotes &&
        filter === "All" &&
        !query &&
        s.audio &&
        s.job === "ready" &&
        !s.trashed &&
        !s.recapMissing &&
        (s.autoNotes || docs.launch!.manualRecap) && (
          <div className="rv-index">
            <div className="rv-kicker">
              {id === "B2"
                ? "Mentioned by"
                : id === "C2"
                  ? "Jump to a time"
                  : "From " + docs.launch!.title}
            </div>
            {ids.map((i, j) => (
              <button key={i} onClick={() => open("launch", i)}>
                {id === "B2" ? (
                  <Portrait name={docs.launch!.turns[i].person} size={26} />
                ) : (
                  <span className="rv-time">{stamp(source[i].start)}</span>
                )}
                <b>{roles[j]}</b>
                <ArrowUpRight />
              </button>
            ))}
          </div>
        )}
      <button className="rv-link" onClick={() => go("settings")}>
        <LockKeyhole /> Privacy settings <ArrowUpRight />
      </button>
    </section>
  );
}

const wave = Array.from({ length: 106 }, (_, i) => (
  <i
    key={i}
    style={{
      height:
        Math.round(
          11 +
            Math.abs(
              77 * Math.cos(i * 0.17) * Math.sin(i * 7) +
                8 * Math.cos(i * 0.33),
            ),
        ) + "%",
    }}
  />
));
const promiseQuery = (query: string) =>
  /\b(promises?|commitments?|action items?|follow[ -]?ups?|next steps?)\b/i.test(
    query,
  );
type Choice = "Follow-up" | "Transcript" | "Subtitles";
const overview = (turns: Turn[], i: number) => {
  const t = turns[i];
  if (t.text !== source[i].text)
    return (
      "Source changed. Check " +
      t.person +
      "’s words at " +
      stamp(t.start) +
      "."
    );
  if (i === 0) return "Launch moved from Friday to Monday.";
  if (i === 1) return "The budget is pending.";
  return t.person + " will send the revised plan by Thursday.";
};
function formatExport(doc: Doc, choice: Choice, item: Key) {
  const { turns } = doc;
  if (choice === "Follow-up")
    return (
      "Hi everyone,\n\n" +
      ids.map((i) => overview(turns, i)).join(" ") +
      "\n\nThanks,\nAlex"
    );
  const cues = turnsFor(item).map((i) => {
    const t = turns[i];
    if (choice === "Subtitles")
      return (
        "00:" +
        stamp(t.start) +
        ".000 --> 00:" +
        stamp(t.end) +
        ".000\n<v " +
        t.person.replace(/[<>\r\n]/g, "") +
        ">" +
        t.text +
        "</v>"
      );
    return (
      stamp(t.start) +
      " · " +
      t.person +
      "\n" +
      t.text +
      (t.english && t.english !== source[i].english ? "\n" + t.english : "")
    );
  });
  return (
    (choice === "Subtitles" ? "WEBVTT" : doc.title) + "\n\n" + cues.join("\n\n")
  );
}

function ExportPanel({
  item,
  doc,
  save,
  c: { s },
  reveal,
}: View & { item: Key; doc: Doc; reveal: (i: number) => void }) {
  const [include, includeNote] = useState(false);
  const [choice, select] = useState<Choice>("Follow-up");
  const [done, finish] = useState(false);
  const fresh = formatExport(doc, choice, item);
  const draft = choice === "Follow-up" ? (doc.draft ?? fresh) : fresh;
  const outdated =
    choice === "Follow-up" &&
    doc.draftSource !== undefined &&
    doc.draftSource !== fresh;
  const preview =
    draft + (include && doc.note ? "\n\nPrivate notes\n" + doc.note : "");
  const captions = choice === "Subtitles";
  return (
    <section className="rv-stack">
      <div className="rv-between">
        <h2>Export preview</h2>
        <select
          aria-label="Export format"
          value={choice}
          onChange={(e) => {
            select(e.target.value as Choice);
            includeNote(false);
            finish(false);
          }}
        >
          <option value="Follow-up">Follow-up draft</option>
          <option value="Transcript">Transcript (.txt)</option>
          <option value="Subtitles">Timed text (.vtt)</option>
        </select>
      </div>
      {outdated && (
        <div className="rv-warning" role="alert">
          <CircleAlert />
          The transcript changed. Refresh the draft before saving.
          <button
            onClick={() =>
              save(item, {
                earlierDraft: doc.draft,
                earlierSource: doc.draftSource,
                draft: fresh,
                draftSource: fresh,
              })
            }
          >
            Refresh from sources
          </button>
        </div>
      )}
      {choice === "Follow-up" && doc.earlierDraft !== undefined && (
        <div>
          <button
            className="rv-link"
            onClick={() =>
              save(item, {
                draft: doc.earlierDraft,
                draftSource: doc.earlierSource,
                earlierDraft: undefined,
                earlierSource: undefined,
              })
            }
          >
            <Undo2 /> Restore previous draft
          </button>
        </div>
      )}
      {choice === "Follow-up" ? (
        <DraftEnvelope label="Unsent" animate={!s.quiet}>
          <textarea
            aria-label="Follow-up draft"
            rows={7}
            value={draft}
            onChange={(e) => {
              save(item, {
                draft: e.target.value,
                draftSource: doc.draftSource ?? fresh,
              });
              finish(false);
            }}
          />
          {include && (
            <div className="rv-private-preview">
              Private notes
              <br />
              {doc.note}
            </div>
          )}
        </DraftEnvelope>
      ) : (
        <pre className="rv-copy">{preview}</pre>
      )}
      {choice === "Follow-up" && (
        <div className="rv-inline rv-evidence">
          <small>Sources</small>
          {ids.map((i, j) => (
            <button className="rv-link" key={i} onClick={() => reveal(i)}>
              {roles[j]} · {stamp(doc.turns[i].start)} <ArrowUpRight />
            </button>
          ))}
        </div>
      )}
      {!captions && (
        <label className="rv-check">
          <input
            type="checkbox"
            disabled={!doc.note}
            checked={include}
            onChange={(e) => {
              includeNote(e.target.checked);
              finish(false);
            }}
          />{" "}
          Include my private notes this time
        </label>
      )}
      <div className="rv-between">
        <small role="status">
          {done
            ? "Saved here. Nothing sent."
            : include
              ? "Includes private notes."
              : "Private notes excluded."}
        </small>
        <button
          className="rv-primary"
          disabled={outdated || !preview.trim()}
          onClick={() => {
            save(item, {
              ...(choice === "Follow-up" ? { draft, draftSource: fresh } : {}),
              preview,
            });
            finish(true);
          }}
        >
          {done ? <Check /> : <Download />}{" "}
          {done
            ? "Saved"
            : choice === "Follow-up"
              ? "Keep draft"
              : "Save preview"}
        </button>
      </div>
    </section>
  );
}
type FocusEdit = { index: number; turn: Turn };
function Reader(view: View & { item: Key; doc: Doc }) {
  const {
    c: { id, go, s },
    doc,
    item,
    save,
    r,
  } = view;
  const { turns } = doc;
  const missing = item === "launch" && s.recapMissing;
  const recapReady = !missing && (s.autoNotes || doc.manualRecap);
  const shortcut =
    id === "C3" && s.from === "home" && r.reader === "Ask"
      ? ["Mira", "Dev", "Sam"].indexOf(s.focusPerson)
      : -1;
  const [tab, tabTo] = useState<Tab>(
    personal(item)
      ? "Private"
      : !recapReady && (!r.reader || r.reader === "Recap")
        ? "Transcript"
        : (r.reader ??
          (
            {
              A1: "Recap",
              A2: "Transcript",
              A3: "Ask",
              B1: "Transcript",
              B2: "Transcript",
              B3: "Private",
              C1: "Ask",
              C2: "Transcript",
              C3: "Recap",
            } as const
          )[id]),
  );
  const [filing, file] = useState(false),
    [renaming, rename] = useState(false);
  const [title, titleTo] = useState(doc.title);
  const [filter, filterTo] = useState("");
  const [question, ask] = useState(questions[shortcut] || "");
  const [reply, answer] = useState<number | undefined>(ids[shortcut]);
  const [back, returnTo] = useState<Tab>();
  const privateField = useRef<HTMLTextAreaElement>(null);
  const selection = useRef([0, 0]);
  const restoreSelection = useRef(false);
  const fieldNotes = id === "A1";
  const matched =
    !personal(item) && r.matched !== undefined && turns[r.matched]
      ? r.matched
      : undefined;
  const [position, seek] = useState(
    matched === undefined ? 258 : turns[matched].start,
  );
  const [playing, play] = useState(false);
  const [excerpt, showExcerpt] = useState(fieldNotes && matched !== undefined);
  const [focus, focusOn] = useState<number | null>(matched ?? null);
  const [edit, editTurn] = useState<FocusEdit | null>(null);
  const [status, statusTo] = useState("");
  const cue = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);

  const timed = item === "timed";
  const paper = personal(item);
  const indexes = turnsFor(item);
  const speakerCount = new Set(indexes.map((i) => turns[i].person)).size;
  const current = indexes.filter(
    (i) => turns[i].start <= position && position < turns[i].end,
  );
  const active = playing && current.length === 1 ? current[0] : null;
  const overlap = current.length > 1;
  const tabs: Tab[] =
    id === "C1"
      ? ["Ask", "Recap", "Transcript", "Private", "Export"]
      : id === "B3"
        ? ["Private", "Transcript", "Recap", "Ask", "Export"]
        : ["Recap", "Transcript", "Ask", "Private", "Export"];

  const changed = !paper && ids.some((i) => turns[i].text !== source[i].text);
  // Reopen the page or cited passage people left, never a running player.
  useEffect(() => {
    if (!fieldNotes || paper) return;
    const matched =
      tab === "Transcript" && excerpt && focus !== null ? focus : undefined;
    if (r.reader !== tab || r.matched !== matched)
      view.update({ reader: tab, matched });
  }, [tab, excerpt, focus]);
  function select(t: Tab) {
    if (fieldNotes) {
      showExcerpt(false);
      if (t !== "Transcript") play(false);
      page.current
        ?.closest(".stage")
        ?.scrollTo({ top: 0, behavior: "instant" });
    }
    tabTo(t);
    focusOn(null);
    filterTo("");
    file(false);
    statusTo("");
    returnTo(undefined);
  }
  function show(i: number) {
    select("Transcript");
    play(false);
    seek(turns[i].start);
    focusOn(i);
    if (tab !== "Transcript") returnTo(tab);
    if (fieldNotes) showExcerpt(true);
  }
  useEffect(() => {
    if (!playing) return;
    if (position >= 550) {
      play(false);
      return;
    }
    // Playback skips the empty gaps between the fictional VTT excerpts.
    const tick = setTimeout(() => {
      const now = position + 1;
      const next = indexes.find((i) => turns[i].end > now);
      seek(next === undefined ? 550 : Math.max(now, turns[next].start));
    }, 1000);
    const pause = () => {
      if (document.hidden) play(false);
    };
    document.addEventListener("visibilitychange", pause);
    return () => {
      clearTimeout(tick);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [position, playing, timed]);
  useEffect(() => {
    if (tab === "Private" && restoreSelection.current) {
      restoreSelection.current = false;
      privateField.current?.focus();
      privateField.current?.setSelectionRange(
        selection.current[0],
        selection.current[1],
      );
    }
    if (focus === null || tab !== "Transcript") return;
    cue.current?.focus({ preventScroll: true });
    cue.current?.scrollIntoView({
      block: fieldNotes && !edit ? "center" : "nearest",
      behavior: "instant",
    });
  }, [focus, tab, edit?.index, excerpt]);
  function amend(p: Passage, way: "save" | "undo" | "redo") {
    const back = way === "undo";
    const revised = turns.map((t, i) =>
      i === p.index ? (back ? p.before : p.after) : t,
    );
    save(item, {
      turns: revised,
      done: doc.done?.filter((i) => i !== p.index),
      past: back ? doc.past.slice(0, -1) : [...doc.past, p],
      future: back
        ? [...doc.future, p]
        : way === "redo"
          ? doc.future.slice(0, -1)
          : [],
    });
    editTurn(null);
    statusTo(
      (back
        ? "Undid changes at "
        : way === "redo"
          ? "Reapplied changes at "
          : "Saved changes at ") +
        stamp(p.before.start) +
        ".",
    );
    filterTo("");
    play(false);
    seek(p.before.start);
    focusOn(p.index);
  }
  function correct(i: number) {
    play(false);
    seek(turns[i].start);
    editTurn({ index: i, turn: { ...turns[i] } });
    focusOn(i);
  }
  function respond(q: string) {
    const clean = q.trim().toLowerCase();
    ask(q);
    answer(
      /budget|amount|approv|estimate|finance|price/.test(clean)
        ? 1
        : (fieldNotes && promiseQuery(clean)) ||
            /who|plan|send|thursday|owner|follow|respons/.test(clean)
          ? 4
          : /launch|date|moved|monday|friday|decision/.test(clean)
            ? 0
            : -1,
    );
  }
  const hasTrack = !paper && !timed && (item !== "launch" || s.audio);
  const players = hasTrack && (
    <div className="rv-player">
      <button
        className="rv-play"
        aria-label={playing ? "Pause playback" : "Play excerpts"}
        onClick={() => {
          if (position >= 550) seek(258);
          if (!playing) {
            focusOn(null);
            filterTo("");
          }
          play(!playing);
        }}
      >
        {playing ? <Pause /> : <Play />}
      </button>
      <div className="rv-player-main">
        <div className="rv-between">
          <span>
            {playing
              ? overlap
                ? "Two voices"
                : active === null
                  ? "Between turns"
                  : turns[active].person + " speaking"
              : "Silent playback · Excerpts"}
          </span>
          <span>{stamp(position)} / 09:10</span>
        </div>
        <div className="rv-track">
          <div className="rv-wave" aria-hidden>
            {wave}
          </div>
          <div
            className="rv-wave rv-progress"
            style={{
              clipPath: "inset(0 " + (100 - (position / 550) * 100) + "% 0 0)",
            }}
            aria-hidden
          >
            {wave}
          </div>
          <input
            type="range"
            aria-label="Playback position"
            min={0}
            max={550}
            aria-valuetext={stamp(position)}
            value={position}
            onChange={(e) => {
              focusOn(null);
              seek(Number(e.target.value));
            }}
          />
        </div>
      </div>
      <button
        className="rv-icon"
        aria-label="Replay from first excerpt"
        title="First excerpt"
        onClick={() => seek(258)}
      >
        <RotateCcw />
      </button>
    </div>
  );
  const notes = (
    <div className="rv-stack rv-private">
      <h2>
        <LockKeyhole /> Your notes
      </h2>
      <small>Excluded from exports by default.</small>
      <textarea
        ref={privateField}
        onSelect={(e) =>
          (selection.current = [
            e.currentTarget.selectionStart,
            e.currentTarget.selectionEnd,
          ])
        }
        placeholder="Add a note…"
        value={doc.note}
        onChange={(e) => save(item, { note: e.target.value })}
        aria-label="Your private notes"
        rows={7}
      />
      <div className="rv-between">
        <small>
          <Check /> Saved
        </small>
        {paper ? (
          <button className="rv-link" onClick={() => go("library")}>
            Back to library <ArrowRight />
          </button>
        ) : (
          !(fieldNotes && tab === "Recap") && (
            <button className="rv-link" onClick={() => select("Export")}>
              Preview export <ArrowRight />
            </button>
          )
        )}
      </div>
    </div>
  );
  const compose = (
    <button className="rv-primary" onClick={() => select("Export")}>
      <Mail /> {doc.draft !== undefined ? "Open draft" : "Draft follow-up"}
    </button>
  );
  const checkTranslation =
    !timed &&
    !paper &&
    turns[2].english === source[2].english &&
    !(item === "audio" && r.scope === "Original");
  const summary = paper ? null : !recapReady ? (
    <div className="rv-stack">
      <h2>Transcript saved</h2>
      <p>
        {missing
          ? "The recap failed. Your notes are safe."
          : "Automatic recaps are off."}
      </p>
      <button
        className="rv-primary"
        onClick={() => save(item, { manualRecap: true })}
      >
        <FileText /> {missing ? "Retry recap" : "Create this recap"}
      </button>
      <button className="rv-link" onClick={() => select("Transcript")}>
        Read transcript <ArrowRight />
      </button>
    </div>
  ) : fieldNotes ? (
    <div className="rv-field-summary">
      <div className="rv-lead">
        <span className="rv-kicker">
          {turns[4].text === source[4].text
            ? "Follow-up"
            : "Check this passage"}
        </span>
        <h2 className="rv-fact">{overview(turns, 4)}</h2>
        <div className="rv-between">
          <button className="rv-claim" onClick={() => show(4)}>
            <span className="rv-byline">
              <Portrait name={turns[4].person} size={28} />
              {turns[4].person} · {stamp(turns[4].start)}
              <span>
                Check source <ArrowUpRight />
              </span>
            </span>
          </button>
          {compose}
        </div>
      </div>
      {[0, 1].map((i) => (
        <button className="rv-claim" key={i} onClick={() => show(i)}>
          <span className="rv-kicker">{roles[i]}</span>
          <span className="rv-fact">{overview(turns, i)}</span>
          <span className="rv-time">
            {turns[i].person} · {stamp(turns[i].start)} <ArrowUpRight />
          </span>
        </button>
      ))}
      {checkTranslation && (
        <button className="rv-link" onClick={() => show(2)}>
          <Languages /> Check translation · {stamp(turns[2].start)}{" "}
          <ChevronRight />
        </button>
      )}
    </div>
  ) : (
    <div className="rv-stack">
      <h2>
        {id === "C3"
          ? "Review checklist"
          : id === "B3"
            ? "Meeting recap"
            : "Key points"}
      </h2>
      {changed && (
        <small className="rv-warning">
          <CircleAlert />
          Check the edited passage before sharing.
        </small>
      )}
      {id === "C3" && (
        <div className="rv-checklist">
          <small>{(doc.done || []).length} of 3 checked</small>
          {[1, 4, 0].map((i) => (
            <div key={i}>
              <input
                type="checkbox"
                aria-label={"Reviewed " + roles[ids.indexOf(i)].toLowerCase()}
                checked={doc.done?.includes(i) ?? false}
                onChange={(e) =>
                  save(item, {
                    done: e.target.checked
                      ? [...(doc.done || []), i]
                      : (doc.done || []).filter((n) => n !== i),
                  })
                }
              />
              <button className="rv-claim" onClick={() => show(i)}>
                <span className="rv-kicker">{roles[ids.indexOf(i)]}</span>
                <span className="rv-fact">{overview(turns, i)}</span>
                <span className="rv-time">
                  {stamp(turns[i].start)} <ArrowUpRight />
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
      {id !== "C3" && (
        <div>
          {ids.map((i, j) => (
            <button className="rv-claim" key={i} onClick={() => show(i)}>
              <span className="rv-kicker">{roles[j]}</span>
              <span className="rv-fact">{overview(turns, i)}</span>
              <span className="rv-time">
                {stamp(turns[i].start)} <ArrowUpRight />
              </span>
            </button>
          ))}
        </div>
      )}
      {checkTranslation && (
        <button className="rv-hint" onClick={() => show(2)}>
          <Languages /> Review translation <ChevronRight />
        </button>
      )}
      <div className="rv-between">
        <button className="rv-link" onClick={() => select("Ask")}>
          <MessageCircle /> Ask a question
        </button>
        <button className="rv-primary" onClick={() => select("Export")}>
          <Mail /> Draft follow-up
        </button>
      </div>
    </div>
  );
  const chat = (
    <div className="rv-stack rv-ask">
      {id === "A3" && (
        <div className="rv-coach">
          <span aria-hidden />{" "}
          <h2>
            {reply !== undefined && reply >= 0
              ? "Check the timestamp below."
              : "What would you like to know?"}
          </h2>
        </div>
      )}
      {id !== "A3" && <h2>Ask about this meeting</h2>}
      <form
        className="rv-search"
        onSubmit={(e) => {
          e.preventDefault();
          respond(question);
        }}
      >
        <MessageCircle />
        <input
          aria-label="Question about the meeting"
          value={question}
          onChange={(e) => ask(e.target.value)}
          placeholder="When is the launch?"
        />
        <button
          className="rv-primary"
          aria-label="Ask question"
          type="submit"
          disabled={!question.trim()}
        >
          <ArrowRight />
        </button>
      </form>
      <small>Sample answers from the transcript</small>
      <div className="rv-inline">
        {questions.map((q, i) => (
          <button
            key={q}
            aria-pressed={reply === ids[i]}
            onClick={() => respond(q)}
          >
            {q}
          </button>
        ))}
      </div>
      {reply !== undefined && (
        <div className="rv-reply" role="status">
          {reply < 0 ? (
            "Try the launch date, budget or plan."
          ) : (
            <>
              <p>{overview(turns, reply)}</p>
              <button className="rv-link" onClick={() => show(reply)}>
                <Portrait name={turns[reply].person} size={27} />
                {turns[reply].person} · {stamp(turns[reply].start)}{" "}
                <ArrowUpRight />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
  const backAction = back ? (
    <button
      className="rv-link rv-return"
      onClick={() => {
        restoreSelection.current = back === "Private";
        select(back);
      }}
    >
      <ArrowLeft /> Back to{" "}
      {back === "Private"
        ? "my writing"
        : back === "Export"
          ? "my draft"
          : back === "Ask"
            ? "the answer"
            : "recap"}
    </button>
  ) : fieldNotes && s.from === "library" ? (
    <button className="rv-link" onClick={() => go("library")}>
      <ArrowLeft /> Back to results
    </button>
  ) : null;
  const single = excerpt && focus !== null;
  const transcript = (
    <div className="rv-stack rv-transcript" data-excerpt={single}>
      {(!fieldNotes || focus === null) && backAction}
      <div className="rv-between">
        <h2>
          {single
            ? "Source passage"
            : id === "B1"
              ? "In order"
              : id === "B2"
                ? "By speaker"
                : "Transcript"}
        </h2>
        <div className="rv-inline">
          {single && (
            <button className="rv-link" onClick={() => showExcerpt(false)}>
              <BookOpen /> Full transcript
            </button>
          )}
          {(!single || doc.past.length > 0 || doc.future.length > 0) && (
            <>
              <button
                disabled={!doc.past.length}
                onClick={() => amend(doc.past[doc.past.length - 1], "undo")}
              >
                <Undo2 /> Undo
              </button>
              <button
                disabled={!doc.future.length}
                onClick={() => amend(doc.future[doc.future.length - 1], "redo")}
              >
                <Redo2 /> Reapply
              </button>
            </>
          )}
        </div>
      </div>
      {id === "B2" && (
        <div className="rv-people">
          {Array.from(new Set(indexes.map((i) => turns[i].person))).map((p) => (
            <button
              aria-pressed={filter === p}
              key={p}
              onClick={() => {
                focusOn(null);
                filterTo(filter === p ? "" : p);
              }}
            >
              <Portrait
                name={p}
                size={36}
                on={active !== null && turns[active].person === p}
              />
              {p}
            </button>
          ))}
        </div>
      )}
      {status && <small role="status">{status}</small>}
      <div className="rv-list">
        {indexes
          .filter((i) =>
            single ? focus === i : !filter || turns[i].person === filter,
          )
          .map((i) => {
            const t = turns[i];
            const edited = JSON.stringify(t) !== JSON.stringify(source[i]);
            const isEditing = edit?.index === i;
            const translation =
              t.english &&
              !(
                item === "audio" &&
                r.scope === "Original" &&
                t.english === source[i].english
              );
            const warning = translation && t.english === source[i].english;
            return (
              <div
                className="rv-cue"
                data-active={i === active}
                data-focus={focus === i}
                tabIndex={-1}
                key={i}
                ref={focus === i ? cue : undefined}
              >
                <div className="rv-between">
                  <button
                    className="rv-speaker"
                    onClick={() => {
                      seek(t.start);
                      focusOn(i);
                    }}
                    aria-label={"Go to " + stamp(t.start) + " · " + t.person}
                  >
                    <Portrait name={t.person} on={i === active} />
                    <b>{t.person}</b>
                    <span className="rv-time">{stamp(t.start)}</span>
                  </button>
                  <button
                    className="rv-link"
                    aria-label={"Edit passage at " + stamp(t.start)}
                    disabled={isEditing}
                    onClick={() => correct(i)}
                  >
                    <Pencil /> Edit
                  </button>
                </div>
                {(i === 2 || i === 3) && (
                  <small className="rv-tag">
                    Sample · Voices overlap
                    {t.person === "Speaker 4" ? " · Check speaker" : ""}
                  </small>
                )}
                {isEditing ? (
                  <form
                    className="rv-stack rv-editor"
                    onSubmit={(e) => {
                      e.preventDefault();
                      amend({ index: i, before: t, after: edit.turn }, "save");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        editTurn(null);
                        cue.current?.focus();
                      }
                    }}
                  >
                    <label>
                      Speaker
                      <input
                        value={edit.turn.person}
                        maxLength={38}
                        onChange={(e) =>
                          editTurn({
                            ...edit,
                            turn: { ...edit.turn, person: e.target.value },
                          })
                        }
                      />
                    </label>
                    <label>
                      Spoken words
                      <textarea
                        aria-label="Spoken words"
                        value={edit.turn.text}
                        rows={2}
                        onChange={(e) =>
                          editTurn({
                            ...edit,
                            turn: { ...edit.turn, text: e.target.value },
                          })
                        }
                      />
                    </label>
                    {t.english && (
                      <>
                        <label>
                          English translation
                          <textarea
                            aria-label="English translation"
                            value={edit.turn.english}
                            rows={2}
                            onChange={(e) =>
                              editTurn({
                                ...edit,
                                turn: { ...edit.turn, english: e.target.value },
                              })
                            }
                          />
                        </label>
                        <button
                          type="button"
                          className="rv-link"
                          onClick={() =>
                            editTurn({
                              ...edit,
                              turn: { ...edit.turn, english: replacement },
                            })
                          }
                        >
                          Use “review is still pending”
                        </button>
                      </>
                    )}
                    <div className="rv-inline">
                      <button
                        className="rv-primary"
                        disabled={
                          !edit.turn.text.trim() ||
                          !edit.turn.person.trim() ||
                          (!!t.english && !edit.turn.english?.trim())
                        }
                      >
                        Save correction
                      </button>
                      <button type="button" onClick={() => editTurn(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <p>{t.text}</p>
                    {translation && (
                      <p className="rv-translation">
                        <Languages /> {t.english}
                      </p>
                    )}
                    {warning && (
                      <button className="rv-link" onClick={() => correct(i)}>
                        <CircleAlert /> Check translation
                      </button>
                    )}
                    {edited && (
                      <details>
                        <summary>Edited · See original</summary>
                        <p>
                          {source[i].person} · {source[i].text}
                        </p>
                        <p>{source[i].english}</p>
                      </details>
                    )}
                    {fieldNotes && focus === i && (
                      <div className="rv-between rv-source-actions">
                        {backAction}
                        {back !== "Export" && compose}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
  const lookup = (i: number) => (
    <button
      key={i}
      aria-pressed={focus === i || active === i}
      onClick={() => show(i)}
    >
      {stamp(turns[i].start)} · {turns[i].person}
    </button>
  );
  return (
    <section
      className="rv-reader rv-paper"
      ref={page}
      data-tab={tab}
      onKeyDown={(e) => {
        if (
          !paper &&
          !(
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement
          ) &&
          e.altKey &&
          /^Digit[1-5]$/.test(e.code)
        ) {
          e.preventDefault();
          select(tabs[Number(e.code.slice(-1)) - 1]);
        }
      }}
    >
      <div className="rv-between rv-actions">
        <button className="rv-link" onClick={() => go("library")}>
          <ArrowLeft /> Library
        </button>
        <div className="rv-inline">
          <button
            aria-pressed={doc.pinned}
            onClick={() => save(item, { pinned: !doc.pinned })}
          >
            <Pin /> {doc.pinned ? "Unpin" : "Pin"}
          </button>
          <button onClick={() => file(!filing)} aria-expanded={filing}>
            <FolderOpen /> Organize
          </button>
        </div>
      </div>
      {filing && (
        <Filing item={item} doc={doc} view={view} close={() => file(false)} />
      )}
      <header className="rv-head">
        {id === "B1" && (
          <button className="rv-day" onClick={() => go("home")}>
            <CalendarDays /> Back to my day
          </button>
        )}
        <div>
          <div className="rv-kicker">
            {fieldNotes && !paper && "Wed 14 Apr · "}
            {kindOf(item)}
            {doc.folder ? " · " + doc.folder : ""} ·{" "}
            {personal(item)
              ? paperInfo(item).day
              : timed
                ? "Timestamps only"
                : speakerCount === 1
                  ? "1 speaker"
                  : speakerCount + " speakers"}
          </div>
          {renaming ? (
            <form
              className="rv-inline"
              onSubmit={(e) => {
                e.preventDefault();
                save(item, { title: title.trim() });
                rename(false);
              }}
            >
              <input
                aria-label="Note title"
                value={title}
                onChange={(e) => titleTo(e.target.value)}
                maxLength={100}
              />
              <button disabled={!title.trim()}>Save title</button>
              <button
                type="button"
                onClick={() => {
                  titleTo(doc.title);
                  rename(false);
                }}
              >
                Cancel
              </button>
            </form>
          ) : (
            <h1>
              {doc.title || "Untitled note"}{" "}
              <button
                className="rv-icon"
                aria-label="Rename note"
                onClick={() => rename(true)}
              >
                <Pencil />
              </button>
            </h1>
          )}
        </div>
        {id === "A1" && <span className="rv-landscape" aria-hidden />}
      </header>
      {id === "C2" && players}
      {!paper && id === "C2" && (
        <div className="rv-inline rv-chapters">{indexes.map(lookup)}</div>
      )}
      {!paper && (
        <nav className="rv-nav" aria-label="Meeting sections">
          {tabs.map((t, i) => (
            <button
              key={t}
              aria-label={t}
              aria-keyshortcuts={"Alt+" + (i + 1)}
              aria-pressed={tab === t}
              onClick={() => select(t)}
            >
              {t === "Private" ? (
                <LockKeyhole />
              ) : t === "Export" ? (
                <Share />
              ) : null}
              {t}
              {(id === "A2" || id === "C1") && <kbd>⌥{i + 1}</kbd>}
            </button>
          ))}
        </nav>
      )}
      {id !== "C2" && (!fieldNotes || tab === "Transcript") && players}
      {!paper && !hasTrack && (!fieldNotes || tab === "Transcript") && (
        <small className="rv-file-note">
          <FileText /> Transcript only · No audio
        </small>
      )}
      {missing && tab !== "Recap" && !(id === "B3" && tab === "Private") && (
        <div className="rv-warning" role="status">
          <CircleAlert /> Transcript saved. Recap failed.
          <button
            onClick={() => {
              save(item, { manualRecap: true });
              select("Recap");
            }}
          >
            Retry recap
          </button>
        </div>
      )}
      <div className="rv-body" key={tab}>
        {tab === "Transcript" ? (
          transcript
        ) : tab === "Private" ? (
          notes
        ) : tab === "Ask" ? (
          chat
        ) : tab === "Export" ? (
          <ExportPanel {...view} reveal={show} />
        ) : (
          summary
        )}
        {!paper &&
          ((id === "B3" && tab === "Private") ||
            ((id === "A1" || id === "C3") && tab === "Recap")) && (
            <aside>{tab === "Private" ? summary : notes}</aside>
          )}
      </div>
    </section>
  );
}
