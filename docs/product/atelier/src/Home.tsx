import { useState } from "react";
import { WeekStrip } from "../../../../src/ui/rare/WeekStrip";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  AudioLines,
  ChevronRight,
  Mic,
  NotebookPen,
  FileAudio,
  CalendarPlus,
  Search,
  Command,
  AlertCircle,
  Inbox,
  Shield,
} from "lucide-react";
import { Face, Bars } from "./Common";
import { launchPassage } from "./Review";
import { type Context } from "./model";
import { FieldHome } from "./FieldNotes";
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const names = ["Mira", "Dev", "Sam"];
const quotes = [
  "Launch is moving to Monday.",
  "Budget approval is pending.",
  "I’ll send the revised plan by Thursday.",
];
export function Home({ ctx }: { ctx: Context }) {
  const { s, set, go, id } = ctx;
  const [q, filter] = useState("");
  const [person, select] = useState(0);
  const [topic, choose] = useState(0);
  const [cursor, seek] = useState(1);
  const [mode, section] = useState<"Now" | "Later">("Now");
  const ready = s.job === "ready" && !s.trashed;
  const open = (reader?: string, matched?: number) => {
    if (s.trashed) {
      set({ review: { ...s.review, filter: "Trash", query: "" } });
      go("library");
      return;
    }
    set({ review: { ...s.review, selected: "launch", reader, matched } });
    go(s.job === "ready" ? "review" : "note");
  };
  const room = s.capture !== "idle";
  const status = room
    ? "In progress"
    : s.job === "ready"
      ? "Transcript ready"
      : s.audio
        ? "Audio saved"
        : s.joined
          ? "Note ready"
          : "";
  const join = () => {
    if (s.audio || s.trashed || room || ready) {
      open();
      return;
    }
    set({ joined: true, notice: "" });
    go("note");
  };
  const readNote = () => open("Private");
  const label = s.trashed
    ? "View Trash"
    : room
      ? "Return to meeting"
      : ready
        ? "Review meeting"
        : s.audio
          ? "Open saved audio"
          : null;
  const sourceIndex = [0, 1, 4][person];
  const passage = launchPassage(ctx, sourceIndex);
  const recentImports = (["audio", "timed"] as const).map((key) => {
    const doc = s.review?.docs?.[key];
    if (!doc || doc.trashed) return null;
    return (
      <button
        className="h-item"
        key={key}
        onClick={() => {
          set({
            review: {
              ...s.review,
              selected: key,
              reader: undefined,
              matched: undefined,
            },
          });
          go("review");
        }}
      >
        <FileAudio size={18} />
        <span>
          <strong>{doc.title}</strong>
          <small>
            {key === "audio" ? "Audio import" : "Timed text"}
            {doc.folder ? " · " + doc.folder : ""}
          </small>
        </span>
        <ChevronRight />
      </button>
    );
  });
  const display = s.title || "Launch review";
  const voice = () => go(s.voiceDone ? "dictate" : "setup");
  const quick = (
    <div className="a-actions">
      {(id !== "A3" || topic !== 0) && (
        <button className="act" onClick={readNote}>
          <NotebookPen size={16} />{" "}
          {s.trashed
            ? "View Trash"
            : room
              ? "Return to meeting"
              : s.note
                ? "Open note"
                : "Write a note"}
        </button>
      )}
      {(id !== "A3" || topic !== 1) && (
        <button className="btn2" onClick={voice}>
          <AudioLines size={17} />
          {s.voiceDone ? "Dictate" : "Try voice typing"}
        </button>
      )}
      <button className="a-link" onClick={() => go("import")}>
        <FileAudio size={16} /> Import
      </button>
    </div>
  );
  const people = (
    <span className="friends">
      {names.map((name) => (
        <Face key={name} name={name} size={34} />
      ))}
    </span>
  );
  const daybar = (
    <WeekStrip
      label="Week of 12 April"
      selected={String(s.day)}
      onSelect={(v) => set({ day: +v })}
      days={days.map((d, i) => ({
        key: String(i),
        label: d,
        number: i + 12,
        today: i === 2,
        count: i === 2 && s.calendar && !s.trashed ? 1 : 0,
        description: d + " April " + (i + 12),
      }))}
    />
  );
  const meeting =
    s.calendar && s.day === 2 && !s.trashed ? (
      <div className="h-event">
        <button className="h-item" onClick={() => open()}>
          <time>10:00</time>
          <span>
            <strong>{display}</strong>
            <small>{status ? status + " · " : ""}Teams</small>
          </span>
          {people}
        </button>
        {!ready && !s.audio && !room && (
          <button data-action="join" className="btn2" onClick={join}>
            Join <ArrowUpRight size={16} />
          </button>
        )}
      </div>
    ) : (
      <div className="a-flex h-empty">
        {!s.calendar ? (
          <>
            <span>Calendar is off.</span>
            <button
              className="a-link"
              onClick={() => set({ calendar: true, day: 2 })}
            >
              <CalendarPlus size={16} />
              Try the sample calendar
            </button>
          </>
        ) : (
          <>
            <span>
              {s.trashed ? "Note in Trash." : "No meetings scheduled."}
            </span>
            {s.trashed ? (
              <button className="a-link" onClick={() => open()}>
                View Trash
              </button>
            ) : (
              <button className="a-link" onClick={() => set({ day: 2 })}>
                Today
              </button>
            )}
          </>
        )}
      </div>
    );
  const recent = (
    <>
      <div className="h-row">
        <h2>Recent</h2>
        <button onClick={() => go("library")} className="a-link">
          Library <ArrowRight size={14} />
        </button>
      </div>
      {recentImports}
      {(s.note || s.audio || ready) && !s.trashed && (
        <button className="h-item" onClick={() => open()}>
          <NotebookPen size={19} />
          <span>
            <strong>{display}</strong>
            <small>
              {s.audio || ready ? status : "Private note"}
              {s.folder ? " · " + s.folder : ""}
              {s.pinned ? " · Pinned" : ""}
            </small>
          </span>
          <ChevronRight />
        </button>
      )}
      <button className="h-item" onClick={() => go("sample")}>
        <BookOpen size={19} />
        <span>
          <strong>Sample meeting</strong>
          <small>15 seconds · No mic needed</small>
        </span>
        <ChevronRight />
      </button>
    </>
  );
  const shortcuts = [
    [label || "Prepare for a meeting", "M", join],
    ["Dictate in Mail", s.binding, voice],
    [s.note ? "Open note" : "Write a note", "N", readNote],
    ["Open library", "L", () => go("library")],
    ["Import audio", "I", () => go("import")],
    ["Try the sample meeting", "S", () => go("sample")],
    ["Settings", ",", () => go("settings")],
  ] as const;
  const matching = shortcuts.filter((row) =>
    row[0].toLowerCase().includes(q.toLowerCase()),
  );
  const needs =
    s.conflict ||
    s.voiceRecovery ||
    (s.practiced && (!s.mic || !s.access || !s.voiceModel));
  const banner = (
    <>
      {ready && s.recapMissing && (
        <button className="h-alert" onClick={() => open("Transcript")}>
          <AlertCircle size={17} />
          Transcript saved · Retry the recap <ChevronRight size={16} />
        </button>
      )}
      {(s.external || s.remote) && (
        <button className="h-alert" onClick={() => go("settings")}>
          <Shield size={17} />
          {s.external && s.remote
            ? "Library access and external dictation cleanup are on."
            : s.external
              ? "External tools can read your notes."
              : "An external provider receives your dictation."}{" "}
          Review <ChevronRight size={16} />
        </button>
      )}
      {needs && (
        <button
          className="h-alert"
          onClick={() => go(s.recoveryField || "setup")}
        >
          <AlertCircle size={17} />
          {s.conflict
            ? "Shortcut unavailable"
            : s.voiceRecovery
              ? "Text didn’t insert"
              : "Check voice setup"}{" "}
          · Fix now <ChevronRight size={16} />
        </button>
      )}
      {s.audio &&
        s.job !== "ready" &&
        !s.trashed &&
        (id !== "A1" ||
          s.job === "failed" ||
          /interrupted/i.test(s.reason)) && (
          <button className="h-alert" onClick={() => open()}>
            <Mic size={16} />
            {s.job === "running"
              ? "Transcribing"
              : s.reason || "Audio saved"} · {display}
            <ArrowRight size={16} />
          </button>
        )}
    </>
  );
  return (
    <section className={"a-page landing home-" + id}>
      {banner}
      {id === "A1" && (
        <FieldHome
          ctx={ctx}
          daybar={daybar}
          recentImports={recentImports}
          open={open}
        />
      )}
      {id === "A2" && (
        <>
          <h1 className="a-title">
            <Command size={32} /> Quick actions
          </h1>
          <div className="command-box">
            <label className="a-search">
              <Search size={18} />
              <input
                aria-label="Search actions"
                placeholder="Find an action…"
                value={q}
                onChange={(e) => filter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") matching[0]?.[2]();
                  if (e.key === "Escape") filter("");
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    e.currentTarget
                      .closest(".command-box")
                      ?.querySelector<HTMLButtonElement>("button")
                      ?.focus();
                  }
                }}
              />
            </label>
            <div
              className="c-list"
              onKeyDown={(e) => {
                if (!["ArrowDown", "ArrowUp", "Escape"].includes(e.key)) return;
                e.preventDefault();
                const row = e.target as HTMLButtonElement;
                const next = (
                  e.key === "ArrowDown"
                    ? row.nextElementSibling
                    : e.key === "ArrowUp"
                      ? row.previousElementSibling
                      : null
                ) as HTMLButtonElement | null;
                if (next) next.focus();
                else
                  e.currentTarget.parentElement
                    ?.querySelector("input")
                    ?.focus();
              }}
            >
              {matching.map(([text, key, fn]) => (
                <button key={key + text} onClick={fn}>
                  {text}
                  <kbd>{fn === voice ? s.binding : "↵"}</kbd>
                </button>
              ))}
              {!matching.length && (
                <button onClick={() => filter("")}>Show all actions</button>
              )}
            </div>
          </div>
          {meeting}
          {recent}
        </>
      )}
      {id === "A3" && (
        <>
          <h1 className="a-title">Today with Pip</h1>
          <div className="pip-story">
            <div className="wren-image" />
            <section>
              <span className="a-kicker">{topic + 1} of 3</span>
              <h2>
                {
                  [
                    s.trashed ? "Note in Trash" : display,
                    "Message to Mira",
                    "Was the budget approved?",
                  ][topic]
                }
              </h2>
              <p>
                {
                  [
                    s.trashed
                      ? "Restore the note to keep writing."
                      : ready
                        ? "Check the new launch date."
                        : room
                          ? "Your meeting is open."
                          : s.audio
                            ? "Your audio is saved."
                            : "Jot down a question before the call.",
                    "Dictate the first line.",
                    "Check what Dev said in the sample.",
                  ][topic]
                }
              </p>
              <div className="a-actions">
                <button
                  className="act"
                  onClick={() => [join, voice, () => go("sample")][topic]()}
                >
                  {[label || "Open note", "Dictate", "Check sample"][topic]}
                </button>
                <button
                  className="a-link"
                  onClick={() => choose((topic + 1) % 3)}
                >
                  Next idea <ArrowRight size={15} />
                </button>
              </div>
            </section>
          </div>
          {quick}
          {recent}
        </>
      )}
      {id === "B1" && (
        <>
          <div className="h-kicker">April 2027</div>
          <h1 className="a-title">
            {
              [
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
                "Saturday",
                "Sunday",
              ][s.day]
            }
            , {12 + s.day}
          </h1>
          {daybar}
          <div className="day-lines">
            <time>09:15</time>
            <div>
              <h2>Morning pages</h2>
              <textarea
                key={s.day}
                aria-label="Journal entry"
                placeholder="Write a morning note…"
                value={s["journal" + s.day] || ""}
                onChange={(e) => set({ ["journal" + s.day]: e.target.value })}
              />
              <button className="a-link" onClick={voice}>
                Dictate a message <ArrowRight size={14} />
              </button>
            </div>
            <time>10:00</time>
            <div>{meeting}</div>
            <time>Later</time>
            <div>{quick}</div>
          </div>
          {recent}
        </>
      )}
      {id === "B2" && (
        <>
          <h1 className="a-title">Conversations</h1>
          <div className="h-people">
            {names.map((name, i) => (
              <button
                key={name}
                aria-pressed={person === i}
                onClick={() => select(i)}
              >
                <Face name={name} size={62} />
                {name}
              </button>
            ))}
          </div>
          <div className="h-quote">
            <p>
              {ready
                ? display + " · " + passage.person
                : "Sample · " + names[person]}
            </p>
            <h2>“{ready ? passage.text : quotes[person]}”</h2>
            <button
              className="a-link"
              onClick={() => {
                if (ready) open("Transcript", sourceIndex);
                else {
                  set({ focusPerson: names[person] });
                  go("sample");
                }
              }}
            >
              Check the source <ArrowRight size={17} />
            </button>
          </div>
          {quick}
          <h2>With {names[person]}</h2>
          {meeting}
          {recent}
        </>
      )}
      {id === "B3" && (
        <div className="writing">
          <h1 className="a-title">{display}</h1>
          <span className="a-kicker">Wednesday, April 14 · Private</span>
          <textarea
            disabled={s.trashed}
            className="lined"
            aria-label="Private writing"
            placeholder={
              s.trashed
                ? "Restore this note from Trash."
                : "Questions for the meeting…"
            }
            value={s.trashed ? "" : s.note}
            onChange={(e) => set({ note: e.target.value })}
          />
          <div className="a-actions">
            <button className="act" onClick={join}>
              {label || "Open meeting"}
            </button>
            <button className="a-link" onClick={voice}>
              <AudioLines size={16} /> Dictate
            </button>
          </div>
          {recent}
        </div>
      )}
      {id === "C1" && (
        <div className="cursor-panel">
          <div className="a-kicker">Mail</div>
          <h1 className="a-title">Draft to Mira</h1>
          <textarea
            value={s.message}
            aria-label="Message draft"
            onChange={(e) => set({ message: e.target.value })}
          />
          <div className="bubblebar">
            <button onClick={voice}>
              <Mic size={16} />
              Dictate <kbd>{s.binding}</kbd>
            </button>
            <button onClick={join}>{label || "Open call"}</button>
            <button aria-label="Find notes" onClick={() => go("library")}>
              <Search size={15} />
            </button>
          </div>
        </div>
      )}
      {id === "C2" && (
        <>
          <div className="tape-label">Wednesday, April 14</div>
          <h1 className="a-title">Today’s timeline</h1>
          <div className="reel">
            {["09:15 · Voice", "10:00 · Meeting", "11:30 · Review"].map(
              (name, i) => (
                <button
                  key={i}
                  aria-pressed={cursor === i}
                  onClick={() => seek(i)}
                >
                  <Bars count={40} active={cursor === i} />
                  {name}
                </button>
              ),
            )}
          </div>
          <input
            aria-label="Scrub timeline"
            type="range"
            min={0}
            max={2}
            value={cursor}
            onChange={(e) => seek(+e.target.value)}
          />
          <div className="h-row">
            <h2>
              {
                [
                  "Message to Mira",
                  display,
                  ready ? "Follow-ups" : "Sample meeting",
                ][cursor]
              }
            </h2>
            <button
              className="act"
              onClick={() =>
                cursor === 0
                  ? voice()
                  : cursor === 1
                    ? open()
                    : ready
                      ? open("Ask")
                      : go("sample")
              }
            >
              {["Dictate", label || "Open note", "Review"][cursor]}{" "}
              <ArrowRight size={16} />
            </button>
          </div>
          {recent}
        </>
      )}
      {id === "C3" && (
        <>
          <div className="a-kicker">
            <Inbox size={17} /> Wednesday 14
          </div>
          <h1 className="a-title">Open questions</h1>
          <div className="a-actions">
            {(["Now", "Later"] as const).map((k) => (
              <button
                className={mode === k ? "act" : "a-link"}
                onClick={() => section(k)}
                key={k}
              >
                {k}
              </button>
            ))}
          </div>
          {[
            "What changed for launch?",
            "Is the budget approved?",
            "Who will send the plan?",
          ]
            .map((name, i) => ({ name, i }))
            .filter(({ i }) => !!s["later" + i] === (mode === "Later"))
            .map(({ name, i }) => (
              <div className="queue-row" key={i}>
                <button
                  onClick={() => {
                    set({ focusPerson: names[i] });
                    ready ? open("Ask") : go("sample");
                  }}
                >
                  <small>
                    {ready ? display : "Sample"} · 0{i + 1}
                  </small>
                  {name}
                </button>
                <button
                  className="a-link"
                  onClick={() => set({ ["later" + i]: mode === "Now" })}
                >
                  {mode === "Now" ? "Later" : "Return"}
                </button>
              </div>
            ))}
          {![0, 1, 2].some((i) => !!s["later" + i] === (mode === "Later")) && (
            <p className="a-body">
              {mode === "Now"
                ? "No open questions."
                : "Nothing saved for later."}
            </p>
          )}
          <h2>{s.audio || ready ? "Today’s meeting" : "Next meeting"}</h2>
          {meeting}
          {quick}
          {recentImports}
        </>
      )}
    </section>
  );
}
