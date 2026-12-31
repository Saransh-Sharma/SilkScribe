// Site views adapt Rare UI · https://rareui.com · © 2026 Swami Malode.
// Fictional data and user-driven controls only. No native or recording APIs.
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  LockKeyhole,
  NotebookPen,
  Pause,
  Play,
  Quote,
  RotateCcw,
} from "lucide-react";
import { Cast, Face } from "./cast";
import { DraftEnvelope } from "../../src/ui/rare/DraftEnvelope";
import { RecipeReel } from "../../src/ui/rare/RecipeReel";
import { RevealCard } from "../../src/ui/rare/RevealCard";
import { WorkSteps } from "../../src/ui/rare/WorkSteps";
import { WeekStrip } from "../../src/ui/rare/WeekStrip";
import { GlowOrb } from "../../src/ui/rare/GlowOrb";
import { passages, recipes } from "./content";
import "./draft.css";

const modes = ["Notes", "Transcript", "Follow-up"] as const;
const stages = ["Prepare", "Record", "Review", "Draft"];
const sampleReminder = "Has the budget been approved?";
const tasks = ["Check the final estimate", "Review Sam’s plan on Thursday"];
const recipeItems = recipes.map((r) => ({ id: r.title, title: r.title }));
const week = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
  (label, i) => ({
    label,
    number: 15 + i,
    key: String(15 + i),
    count: i === 1 ? 1 : 0,
    description:
      label +
      ", June " +
      (15 + i) +
      (i === 1 ? ", Launch review at 10 am" : ", no sample meetings"),
  }),
);
export function SampleWeek({
  day,
  setDay,
}: {
  day: string;
  setDay: (day: string) => void;
}) {
  return (
    <div className="sample-week">
      <WeekStrip
        days={week}
        selected={day}
        onSelect={setDay}
        label="Sample week in June 2026"
      />
      <div className="day-event" role="status">
        {day === "16" ? (
          <>
            <time>10:00 AM</time> Launch review <Cast size={24} />
          </>
        ) : (
          "No meetings on June " + day
        )}
      </div>
    </div>
  );
}

export function useExample() {
  const [day, setDay] = useState("16");
  const [mode, setMode] = useState<(typeof modes)[number]>("Notes");
  const [selectedSource, select] = useState<number | null>(null);
  const [currentTurn, followTurn] = useState(0);
  const source = selectedSource ?? currentTurn;
  const [recipe, choose] = useState(recipes[0].title);
  const [step, setStep] = useState<number | null>(null);
  const [reminder, setReminder] = useState(sampleReminder);
  const [prepared, setPrepared] = useState(false);
  const [draft, setDraft] = useState(recipes[0].result);
  const [epoch, restart] = useState(0);
  const [done, setDone] = useState<string[]>([]);
  const [processing, setProcessing] = useState(0);
  const [letterViews, setLetterViews] = useState(0);
  const meeting = useRef<HTMLElement>(null);
  const moveFocus = useRef<"editor" | "nav" | null>(null);
  useEffect(() => {
    if (!moveFocus.current) return;
    const editor = moveFocus.current === "editor";
    moveFocus.current = null;
    meeting.current
      ?.querySelector<HTMLElement>(
        editor
          ? ".letter-body"
          : step === null
            ? ".modes [aria-pressed=true]"
            : ".tour-head [aria-current=step]",
      )
      ?.focus({ preventScroll: !editor });
  }, [step, mode]);
  const change = (view: typeof mode, edit = false) => {
    setStep(null);
    setMode(view);
    if (view === "Follow-up") {
      if (edit) moveFocus.current = "editor";
      select(source);
      setLetterViews((v) => v + 1);
    }
  };
  function visit(index: number | null, focus = false) {
    moveFocus.current = focus ? "nav" : null;
    if (index === 0) setPrepared(true);
    setDay("16");
    setStep(index);
    setMode(index === 3 ? "Follow-up" : "Notes");
    setProcessing(0);
    if (index === 3) setLetterViews((v) => v + 1);
  }
  function reset(step: number | null) {
    setReminder(sampleReminder);
    setPrepared(false);
    setDraft(recipes[0].result);
    restart((i) => i + 1);
    select(0);
    choose(recipes[0].title);
    setDone([]);
    setLetterViews(0);
    visit(step);
  }
  return {
    day,
    setDay,
    meeting,
    mode,
    source,
    followTurn,
    select,
    recipe,
    choose,
    step,
    prepared,
    reminder,
    setReminder,
    draft,
    setDraft,
    epoch,
    done,
    setDone,
    processing,
    setProcessing,
    letterViews,
    change,
    visit,
    reset,
  };
}
type Demo = ReturnType<typeof useExample>;

function Passage({ demo }: { demo: Demo }) {
  const { mode, source } = demo;
  const item = passages[source];
  return (
    <aside className="evidence" id="sample-source" aria-label="Source passage">
      <div className="metadata">
        <Quote />
        {mode === "Transcript" ? "From the notebook" : "Source passage"}
      </div>
      <div className="speaker">
        <Face name={item.who} state="reading" size={36} />
        <strong>{item.who}</strong>
        <time>{item.time}</time>
      </div>
      {mode === "Transcript" ? (
        <>
          <strong>Linked note</strong>
          <blockquote>{item.note}</blockquote>
        </>
      ) : (
        <blockquote>“{item.text}”</blockquote>
      )}
      {mode !== "Follow-up" && demo.step !== 2 && (
        <button
          className="text-link draft-link"
          onClick={() => demo.change("Follow-up", true)}
        >
          Draft follow-up <ArrowRight size={15} />
        </button>
      )}
    </aside>
  );
}

// A bounded sample clock updates only this small strip. A hidden or off-screen
// demo is suspended and must be resumed explicitly.
function SampleRecording() {
  const [paused, pause] = useState(false);
  const [time, tick] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const ended = time >= 20;
  useEffect(() => {
    if (paused || ended) return;
    const stop = () => {
      if (document.hidden) pause(true);
    };
    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) pause(true);
          })
        : null;
    if (root.current) observer?.observe(root.current);
    document.addEventListener("visibilitychange", stop);
    const timer = window.setInterval(() => tick((t) => t + 1), 1000);
    return () => {
      clearInterval(timer);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", stop);
    };
  }, [paused, ended]);
  const level = [0.3, 0.94, 0.6, 0.18, 0.25, 0.7][time % 6];
  return (
    <div className="sample-recording" ref={root}>
      <div className="record-strip">
        <GlowOrb
          state={paused || ended ? "paused" : "recording"}
          level={paused || ended ? 0 : level}
          size={44}
        />
        <div>
          <strong>
            {ended
              ? "Sample ended"
              : paused
                ? "Sample paused"
                : "Sample recording"}
          </strong>
          <br />
          <time>00:{String(time).padStart(2, "0")}</time>
        </div>
        <button
          className="small-button"
          onClick={() => {
            if (ended) tick(0);
            else pause(!paused);
          }}
        >
          {paused || ended ? <Play size={14} /> : <Pause size={14} />}{" "}
          {ended
            ? "Restart example"
            : paused
              ? "Resume example"
              : "Pause example"}
        </button>
      </div>
      <p>Illustrative activity only. No microphone or screen access.</p>
    </div>
  );
}
function TourPage({ demo, children }: { demo: Demo; children: ReactNode }) {
  return (
    <div className="tour-page">
      {children}
      {demo.day !== "16" ? (
        <button className="text-link" onClick={() => demo.setDay("16")}>
          Return to June 16 <ArrowRight size={15} />
        </button>
      ) : (
        <button
          className="text-link"
          onClick={() => demo.visit((demo.step ?? 0) + 1, true)}
        >
          {demo.step === 0 ? "Start example recording" : "Review the sample"}{" "}
          <ArrowRight size={15} />
        </button>
      )}
    </div>
  );
}

function Draft({ demo }: { demo: Demo }) {
  const editor = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="sample-letter">
      <DraftEnvelope
        label="Edit draft · Nothing sent"
        animate={demo.letterViews < 2}
      >
        <div className="recipients">
          <Cast size={26} /> Launch review
        </div>
        <textarea
          ref={editor}
          className="letter-body"
          aria-label="Follow-up draft"
          dir="auto"
          autoComplete="off"
          spellCheck={false}
          rows={5}
          value={demo.draft}
          onChange={(e) => demo.setDraft(e.target.value)}
        />
      </DraftEnvelope>
      <div className="draft-actions">
        <button className="text-link" onClick={() => demo.visit(null, true)}>
          Check the notes <ArrowRight size={15} />
        </button>
        {demo.draft !== recipes[0].result && (
          <button
            className="reset-link"
            onClick={() => {
              demo.setDraft(recipes[0].result);
              editor.current?.focus();
            }}
          >
            Restore draft
          </button>
        )}
      </div>
    </div>
  );
}
const statusLabels = [
  "Separating speakers",
  "Transcribing turns",
  "Writing English notes",
];
export function Meeting({ demo }: { demo: Demo }) {
  const { step, source, mode } = demo;
  const replay = step !== null;
  const early = step === 0 || step === 1;
  const preparing = step === 0;
  const empty = preparing && demo.day !== "16";
  const processing = step === 2 && demo.processing < 2;
  const currentMode = modes.indexOf(mode);
  const selected = passages[source];
  const replayRef = useRef<HTMLButtonElement>(null);
  const showReminder =
    !empty && mode !== "Follow-up" && (replay || demo.prepared);
  return (
    <section
      ref={demo.meeting}
      id="meeting"
      aria-label="Interactive example meeting"
      className="meeting"
    >
      <div className="app-bar">
        <span className="lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>SilkScribe</span>
        <button
          className="replay"
          ref={replayRef}
          onClick={() => demo.reset(replay ? null : 0)}
        >
          <RotateCcw size={14} />
          {replay ? "Reset example" : "Replay example"}
        </button>
      </div>
      {step !== null && (
        <fieldset className="tour-head" disabled={empty}>
          <WorkSteps
            steps={stages}
            current={step}
            onSelect={demo.visit}
            label="Example stages"
          />
        </fieldset>
      )}
      <div className="app-body">
        <div className="document">
          <button
            className="metadata sample-date"
            onClick={() => demo.visit(preparing ? null : 0)}
            aria-expanded={preparing}
          >
            <CalendarDays />
            {empty ? (
              "June " + demo.day
            ) : (
              <>
                Tuesday, June 16 <span>·</span> 10:00 AM
              </>
            )}{" "}
            <ChevronRight />
          </button>
          <h2>{empty ? "No scheduled calls" : "Launch review"}</h2>
          {!early && !processing && (
            <div
              role="group"
              aria-label="Example meeting view"
              className="modes"
            >
              <span
                aria-hidden
                className="mode-highlight"
                style={{ transform: "translateX(" + currentMode * 100 + "%)" }}
              />
              {modes.map((m) => (
                <button
                  key={m}
                  aria-pressed={mode === m}
                  onClick={() => demo.change(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
          {showReminder && (
            <label className="private-line">
              <span className="metadata">
                <LockKeyhole /> Private reminder
              </span>
              <textarea
                className="reminder"
                aria-label="Private reminder"
                dir="auto"
                autoComplete="off"
                spellCheck={false}
                rows={2}
                value={demo.reminder}
                onChange={(e) => demo.setReminder(e.target.value)}
              />
            </label>
          )}
        </div>
        <div className="passages">
          {early ? (
            <>
              <TourPage demo={demo}>
                {preparing ? (
                  <p>
                    {empty
                      ? "Your reminder is with the June 16 meeting."
                      : "Your reminder stays out of the follow-up."}
                  </p>
                ) : (
                  <SampleRecording />
                )}
              </TourPage>
              {preparing ? (
                <aside className="evidence">
                  <div className="metadata">
                    <CalendarDays /> June 2026
                  </div>
                  <SampleWeek day={demo.day} setDay={demo.setDay} />
                </aside>
              ) : (
                <aside className="evidence">
                  <div className="metadata">Live transcript · Dev</div>
                  <blockquote>
                    <Face name="Dev" size={40} state="speaking" /> “
                    {passages[1].text}”
                  </blockquote>
                  <p>Review the note beside Dev’s words.</p>
                </aside>
              )}
            </>
          ) : mode === "Follow-up" ? (
            <>
              <Draft demo={demo} />
              {step === 3 ? (
                <aside className="evidence">
                  <div className="metadata">Your follow-up checklist</div>
                  <div className="checklist">
                    {tasks.map((task) => (
                      <label key={task}>
                        <input
                          type="checkbox"
                          checked={demo.done.includes(task)}
                          onChange={() =>
                            demo.setDone((prev) =>
                              prev.includes(task)
                                ? prev.filter((value) => value !== task)
                                : [...prev, task],
                            )
                          }
                        />
                        <Check size={16} aria-hidden />
                        <span>{task}</span>
                        {task.includes("Sam") && (
                          <Face
                            name="Sam"
                            state={
                              demo.done.includes(task) ? "success" : "waiting"
                            }
                            size={28}
                          />
                        )}
                      </label>
                    ))}
                  </div>
                  <p>Your private reminder stays out of the draft.</p>
                </aside>
              ) : (
                <Passage demo={demo} />
              )}
            </>
          ) : (
            <>
              {step === 2 && (
                <div className="sample-status">
                  <div>
                    <span className="metadata">
                      Example stages · {demo.processing + 1} of 3
                    </span>
                    <strong>{statusLabels[demo.processing]}</strong>
                  </div>
                  <button
                    className="small-button"
                    onClick={() =>
                      demo.processing === 2
                        ? demo.visit(3, true)
                        : demo.setProcessing((x) => x + 1)
                    }
                  >
                    {demo.processing === 2 ? "Open draft" : "Next stage"}{" "}
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
              {processing ? (
                <aside className="evidence stage-paper" key={demo.processing}>
                  <div className="metadata">
                    {demo.processing === 0
                      ? "Speaker matches"
                      : "Transcript preview"}
                  </div>
                  {passages.map((line) => (
                    <div className="stage-turn" key={line.who}>
                      <Face
                        name={line.who}
                        size={44}
                        state={demo.processing ? "speaking" : "listening"}
                      />
                      <div>
                        <strong>
                          {line.who} · {line.time}
                        </strong>
                        {demo.processing ? (
                          <p>{line.text}</p>
                        ) : (
                          <div aria-hidden="true" className="wave">
                            {Array.from(line.text.slice(0, 24), (letter, i) => (
                              <i
                                key={i}
                                style={{
                                  height: 5 + (letter.charCodeAt(0) % 18),
                                }}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  <button
                    className="text-link"
                    onClick={() => demo.setProcessing(2)}
                  >
                    Skip to notes <ArrowRight size={16} />
                  </button>
                </aside>
              ) : (
                passages.map((line, i) => (
                  <Fragment key={line.time}>
                    <button
                      className="passage"
                      aria-pressed={i === source}
                      aria-controls="sample-source"
                      onClick={() => demo.select(i)}
                    >
                      <Face
                        name={line.who}
                        gesture="nod"
                        state={source === i ? "reading" : "idle"}
                        size={24}
                      />
                      <span>
                        {mode === "Notes" ? (
                          line.note
                        ) : (
                          <>
                            <strong>{line.who}</strong> {line.text}
                          </>
                        )}
                      </span>
                      <time>{line.time}</time>
                    </button>
                    {i === source && <Passage demo={demo} />}
                  </Fragment>
                ))
              )}
            </>
          )}
        </div>
      </div>
      <div className="example-foot">
        <span>Fictional meeting · No microphone used</span>
        {!replay && (
          <button
            className="reset-link"
            onClick={() => {
              demo.reset(null);
              replayRef.current?.focus();
            }}
          >
            Reset example
          </button>
        )}
      </div>
      <span className="site-sr" role="status" aria-atomic="true">
        {step === 2
          ? statusLabels[demo.processing]
          : step !== null
            ? stages[step]
            : mode === "Follow-up"
              ? "Draft for review"
              : selected.who + " " + selected.time + " " + selected.text}
      </span>
    </section>
  );
}

export function Recipes({ demo }: { demo: Demo }) {
  const example =
    recipes.find((recipe) => recipe.title === demo.recipe) ?? recipes[0];
  const index = recipes.indexOf(example);
  const quiz = [
    {
      question: "When did Sam promise to send the plan?",
      answer: "Thursday",
      who: 2,
    },
    {
      question: "What’s holding up budget approval?",
      answer: "The final estimate",
      who: 1,
    },
    {
      question: "Whose plan should we check next time?",
      answer: "Sam’s",
      who: 2,
    },
    {
      question: "Why did Mira move the launch?",
      answer: "A weekend for testing",
      who: 0,
    },
  ][index];
  const evidence = passages[quiz.who];
  return (
    <section className="recipes wrap section" id="recipes">
      <div>
        <div className="label">53 built-in recipes</div>
        <h2>
          About <em>that follow-up…</em>
        </h2>
        <p>Pick a recipe and edit the draft. You decide what to send.</p>
        <div className="choices">
          <RecipeReel
            label="Sample recipes"
            items={recipeItems}
            value={demo.recipe}
            onChange={demo.choose}
          />
        </div>
      </div>
      <div className="recipe-result">
        <div className="draft" aria-live="polite">
          <div className="metadata">
            <NotebookPen /> Example draft
          </div>
          <h3>{example.title}</h3>
          <div className="output" key={example.title + demo.epoch}>
            {index === 0 ? (
              <>
                <small>To · Launch team</small>
                <strong>Subject · Monday launch and next steps</strong>
                <textarea
                  aria-label="Edit the example email"
                  defaultValue={example.result}
                />
              </>
            ) : index === 1 ? (
              <>
                {["Revised plan", "Final estimate"].map((t, i) => (
                  <label key={t}>
                    <input type="checkbox" />
                    <span>
                      {t}
                      <small>
                        {i
                          ? "Unassigned · No date agreed"
                          : "Sam · Due Thursday"}
                      </small>
                    </span>
                  </label>
                ))}
              </>
            ) : index === 2 ? (
              <ol>
                {[
                  "Has everyone received Sam’s plan?",
                  "Who can get the final estimate?",
                  "When can we expect a budget decision?",
                ].map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
            ) : (
              <div className="timeline">
                <span>
                  Friday <small>Original launch date</small>
                </span>
                <span>
                  Weekend <small>Finish testing</small>
                </span>
                <span>
                  Monday <small>New launch date</small>
                </span>
              </div>
            )}
          </div>
          <div className="metadata">
            <BookOpen /> {example.scope}
            {passages.map(
              (line, index) =>
                example.source.includes(line.time) && (
                  <a
                    key={line.time}
                    href="#meeting"
                    aria-label={"Check " + line.who + " at " + line.time}
                    onClick={() => {
                      demo.select(index);
                      demo.change("Notes");
                    }}
                  >
                    <Face name={line.who} size={26} /> {line.time}
                  </a>
                ),
            )}
          </div>
        </div>
        <RevealCard
          key={example.title + demo.epoch}
          label={quiz.question}
          answer={quiz.answer}
          revealLabel="Show answer"
        >
          <a
            href="#meeting"
            onClick={() => {
              demo.select(quiz.who);
              demo.change("Notes");
            }}
          >
            <Face name={evidence.who} size={26} /> {evidence.who} ·{" "}
            {evidence.time} · “{evidence.text}”
          </a>
        </RevealCard>
      </div>
    </section>
  );
}
