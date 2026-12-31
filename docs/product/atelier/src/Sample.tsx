import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Pause,
  PenLine,
  Play,
  RotateCcw,
  VolumeX,
} from "lucide-react";
import { Face, Still, clock } from "./Common";
import type { Context } from "./model";
import "./sample.css";

// The elapsed time belongs to a 15-second silent lesson, not the original VTT.
const turns = [
  {
    who: "Mira",
    when: "04:18",
    key: "Friday to Monday",
    words:
      "Let’s move the launch from Friday to Monday. That gives us the weekend to finish testing.",
  },
  {
    who: "Dev",
    when: "06:42",
    key: "hasn’t been approved yet",
    words:
      "The budget hasn’t been approved yet. We’re waiting for the final estimate.",
  },
  {
    who: "Sam",
    when: "09:05",
    key: "by Thursday",
    words: "I’ll send the revised plan to everyone by Thursday.",
  },
];
const questions = [
  {
    title: "When do we launch?",
    answer: "Monday, after weekend testing.",
    sources: [0],
  },
  {
    title: "Was the budget approved?",
    answer: "Approval is still pending.",
    sources: [1],
  },
  {
    title: "Who will send the plan?",
    answer: "Sam will send it by Thursday.",
    sources: [2],
  },
  {
    title: "What should go in the follow-up?",
    answer: "Launch on Monday. Budget pending. Sam’s plan is due Thursday.",
    sources: [0, 1, 2],
  },
];
const lenses = {
  A1: "Launch review",
  A2: "Quick review",
  A3: "Follow the conversation",
  B1: "Wednesday · 14 April",
  B2: "Three voices",
  B3: "From the notebook",
  C1: "At your cursor",
  C2: "Three excerpts",
  C3: "Decision brief",
};

export function Sample({ ctx }: { ctx: Context }) {
  const { s, go, set, id } = ctx;
  const fieldNotes = id === "A1";
  // A check belongs to this silent lesson. It never changes a saved note.
  const [checked, setChecked] = useState(false);
  const [start] = useState(() =>
    turns.findIndex((t) => t.who === s.focusPerson),
  );
  const [time, tick] = useState(Math.max(0, start) * 5000);
  const [playing, play] = useState(!s.quiet && start < 0);
  const [page, show] = useState<"player" | "questions" | "answer">("player");
  const [q, ask] = useState(0);
  const [citation, reveal] = useState(-1);
  const [seen, remember] = useState<number[]>([]);
  const clip = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const previous = useRef(page);
  const turnIndex = Math.min(Math.floor(time / 5000), 2);
  const turn = turns[turnIndex];
  const query = questions[q];
  const source = turns[citation];
  const [before, after] = source ? source.words.split(source.key) : [];
  const position = useRef(time);
  function seek(ms: number) {
    position.current = ms;
    tick(ms);
  }
  function select(i: number) {
    play(false);
    seek(i * 5000);
  }
  function advance(automatic = false) {
    restoreFocus.current =
      !automatic || !!clip.current?.contains(document.activeElement);
    play(false);
    show("questions");
    reveal(-1);
  }
  function restart() {
    seek(0);
    show("player");
    play(true);
  }
  function finish() {
    set({ focusPerson: undefined });
    go("home");
  }
  function checkSource(i: number) {
    reveal(i === citation ? -1 : i);
    if (fieldNotes && i === 2) setChecked(true);
  }

  useLayoutEffect(() => {
    if (previous.current !== page) {
      const target = page === "questions" ? items.current[q] : heading.current;
      if (restoreFocus.current) {
        target?.focus({ preventScroll: true });
        target?.closest(".stage")?.scrollTo(0, 0);
      }
      restoreFocus.current = true;
      previous.current = page;
    }
  }, [page, q]);
  useEffect(() => {
    if (s.quiet) play(false);
  }, [s.quiet]);
  useEffect(() => {
    if (!playing || page !== "player") return;
    const from = performance.now() - position.current;
    const timer = window.setInterval(() => {
      const at = Math.min(15000, performance.now() - from);
      seek(at);
      if (at >= 15000) advance(true);
    }, 100);
    return () => window.clearInterval(timer);
  }, [playing, page]);
  // Rewind during playback must reset the clock as well as the visible caption.
  function rewind() {
    play(false);
    seek(0);
  }
  const player = page === "player";
  const howMany = seen.length;
  const offerNote =
    fieldNotes &&
    checked &&
    !s.trashed &&
    !s.audio &&
    s.capture === "idle" &&
    s.job === "none" &&
    (page === "questions" || citation === 2);
  return (
    <section
      className={"sm-lesson sm-" + id}
      aria-label="Launch review sample"
      data-pane={page}
    >
      <header className="sm-header">
        <div className="sm-tag">
          {fieldNotes ? (
            <VolumeX size={17} aria-hidden="true" />
          ) : (
            <span className="sm-dot" />
          )}
          Silent sample <span>·</span> 15 sec
        </div>
        <button
          className="a-link"
          title={fieldNotes ? "Return Home" : undefined}
          onClick={finish}
        >
          Finish <ArrowUpRight size={15} />
        </button>
      </header>
      <div className="sm-body">
        <div className="sm-inner">
          {player ? (
            <div className="sm-clip" ref={clip}>
              <div className="sm-context">
                <div className="a-kicker">{lenses[id]}</div>
                <h1 ref={heading} tabIndex={-1}>
                  {fieldNotes ? "When is Sam’s plan due?" : "Launch review"}
                </h1>
                {fieldNotes && (
                  <p className="sm-prompt">
                    Choose a speaker to pause on their words.
                  </p>
                )}
              </div>
              <div
                className="sm-people"
                role="group"
                aria-label="Jump to a speaker"
              >
                {turns.map((t, i) => {
                  const portrait = (
                    <Face
                      name={t.who}
                      size={76}
                      speaking={turnIndex === i && playing}
                    />
                  );
                  return (
                    <button
                      key={t.who}
                      aria-label={"Jump to " + t.who + " at " + t.when}
                      aria-pressed={turnIndex === i}
                      onClick={() => select(i)}
                    >
                      <span className="sm-face">
                        {fieldNotes ? (
                          <Still.Provider value={s.quiet || !playing}>
                            {portrait}
                          </Still.Provider>
                        ) : (
                          portrait
                        )}
                      </span>
                      <strong>{t.who}</strong>
                    </button>
                  );
                })}
              </div>
              <div
                className="sm-caption"
                data-turn={turnIndex}
                aria-live="polite"
                aria-atomic="true"
              >
                <small>
                  {turn.who} · {turn.when}
                  {fieldNotes && " in the meeting"}
                </small>
                {turns.map((line, i) => {
                  const highlight = fieldNotes && i === 2;
                  const [prefix, suffix] = highlight
                    ? line.words.split(line.key)
                    : [];
                  return (
                    <blockquote key={i} aria-hidden={i !== turnIndex}>
                      “
                      {highlight ? (
                        <>
                          {prefix}
                          <span className="sm-ink">{line.key}</span>
                          {suffix}
                        </>
                      ) : (
                        line.words
                      )}
                      ”
                    </blockquote>
                  );
                })}
              </div>
              <div className="sm-control">
                <button aria-label="Rewind" title="Rewind" onClick={rewind}>
                  <RotateCcw size={16} />
                </button>
                <button
                  className="sm-play"
                  aria-label={playing ? "Pause" : "Play"}
                  onClick={() => play(!playing)}
                >
                  {playing ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <div
                  className="sm-time"
                  role="group"
                  aria-label="Sample timeline"
                >
                  {turns.map((t, i) => (
                    <button
                      key={i}
                      onClick={() => select(i)}
                      title={t.who}
                      aria-label={"Seek to " + i * 5 + " seconds"}
                      aria-current={turnIndex === i ? "step" : undefined}
                    >
                      <span>
                        <i
                          style={{
                            transform:
                              "scaleX(" +
                              Math.min(1, Math.max(0, time / 5000 - i)) +
                              ")",
                          }}
                        />
                      </span>
                    </button>
                  ))}
                </div>
                <time>{clock(Math.floor(time / 1000))} / 00:15</time>
              </div>
              <button className="act sm-next" onClick={() => advance()}>
                Skip to questions <ArrowRight size={16} />
              </button>
            </div>
          ) : (
            <div className="sm-qa">
              <div className="sm-context">
                <div className="a-kicker">
                  Launch review ·{" "}
                  {page === "questions"
                    ? howMany + " of 4 explored"
                    : "Question " + (q + 1)}
                </div>
                <h1 ref={heading} tabIndex={-1}>
                  {page === "questions"
                    ? fieldNotes
                      ? checked
                        ? "Sam’s plan is due Thursday."
                        : "Ask the notebook."
                      : "What did you miss?"
                    : query.title}
                </h1>
                {fieldNotes && page === "questions" && (
                  <p className="sm-prompt">
                    {checked ? (
                      <>
                        <Check size={16} /> You checked Sam’s words at 09:05.
                      </>
                    ) : (
                      "Find Sam’s deadline and check his exact words."
                    )}
                  </p>
                )}
              </div>
              {page === "questions" ? (
                <div className="sm-list">
                  {questions.map((item, i) => (
                    <button
                      key={item.title}
                      ref={(el) => {
                        items.current[i] = el;
                      }}
                      onClick={() => {
                        ask(i);
                        show("answer");
                        remember((prev) =>
                          prev.includes(i) ? prev : [...prev, i],
                        );
                      }}
                    >
                      <span>
                        {seen.includes(i) ? (
                          <Check size={18} aria-label="Explored" />
                        ) : (
                          "0" + (i + 1)
                        )}
                      </span>
                      {item.title}
                      {fieldNotes && i === 2 && !checked && (
                        <small className="sm-clue">Deadline</small>
                      )}
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <p className="sm-answer">{query.answer}</p>
                  <div
                    className="sm-cites"
                    role="group"
                    aria-label="Check exact words"
                  >
                    {query.sources.map((i) => (
                      <button
                        aria-expanded={i === citation}
                        aria-label={"Exact words from " + turns[i].who}
                        key={i}
                        onClick={() => checkSource(i)}
                      >
                        <Face size={24} name={turns[i].who} />
                        {turns[i].who} · {turns[i].when}
                      </button>
                    ))}
                  </div>
                  <div className="sm-reveal" aria-live="polite">
                    {source ? (
                      <>
                        <blockquote key={fieldNotes ? citation : undefined}>
                          “{before}
                          <mark>{source.key}</mark>
                          {after}”
                        </blockquote>
                        {fieldNotes && citation === 2 && (
                          <p className="sm-proof">
                            <Check size={15} /> Deadline confirmed in Sam’s
                            words.
                          </p>
                        )}
                      </>
                    ) : (
                      <p>
                        {fieldNotes
                          ? query.sources.length === 1
                            ? "Select " +
                              turns[query.sources[0]].who +
                              " to check the exact words."
                            : "Choose a speaker to check each detail."
                          : "Pick a speaker to see the quote."}
                      </p>
                    )}
                  </div>
                </>
              )}
              <div className="a-actions">
                {page === "answer" ? (
                  <button className="a-link" onClick={() => advance()}>
                    <ArrowLeft size={16} />
                    Ask another
                  </button>
                ) : (
                  <button className="a-link" onClick={restart}>
                    <RotateCcw size={16} />
                    Replay
                  </button>
                )}
                {offerNote ? (
                  <button className="act" onClick={() => go("note")}>
                    <PenLine size={16} />
                    {s.note ? "Return to my note" : "Write a private note"}
                  </button>
                ) : (
                  <button className="act" onClick={finish}>
                    Open Home <ArrowRight size={16} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
