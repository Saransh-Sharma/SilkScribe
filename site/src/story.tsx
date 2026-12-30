import { DesktopPreview } from "./examples";
import { Scenery, foldSheet } from "./scenery";
// Site adaptations of Rare UI Voice Note, Theme Selector, AI Prompt Box and
// Streaming Response. © 2026 Swami Malode. See src/ui/rare/LICENSE and site/README.md.
import { useState, useEffect, useContext, useRef } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowDown,
  RotateCcw,
  ChevronRight,
  NotebookPen,
  CalendarCheck,
  CircleDashed,
  ListTodo,
  Search,
  MessageCircle,
} from "lucide-react";
import { passages, conversations, prompts } from "./content";
import { Face, Motion } from "./cast";
import type { useExample } from "./walkthrough";

type Demo = ReturnType<typeof useExample>;
const titles = ["Launch on Monday", "Budget pending", "Sam’s plan by Thursday"];
const symbols = [CalendarCheck, CircleDashed, ListTodo];
function phrase(text: string, part: string, active: boolean) {
  const start = text.indexOf(part);
  if (!active || start < 0) return text;
  return (
    <>
      {text.slice(0, start)}
      <mark>{part}</mark>
      {text.slice(start + part.length)}
    </>
  );
}
const keyWords = ["Monday", "hasn’t been approved", "by Thursday"];
function source(demo: Demo, index: number) {
  demo.change("Notes");
  demo.select(index);
}

export function Story({ demo }: { demo: Demo }) {
  const root = useRef<HTMLDivElement>(null);
  const { reduced, paused } = useContext(Motion);
  const [turn, setTurn] = useState(0);
  const [replay, setReplay] = useState(0);
  const navigating = useRef(false);
  function jump(index: number) {
    // Anchor scrolling crosses later turns before reaching the notebook.
    navigating.current = true;
    source(demo, index);
  }
  // Scrolling the cast updates the passive preview only. A selected
  // citation or an active replay always takes precedence.
  const { followTurn, step, select } = demo;
  useEffect(() => {
    if (!navigating.current && step === null) followTurn(turn);
  }, [turn, followTurn, step]);

  useEffect(() => {
    if (paused || reduced) return;
    const frame = root.current!;
    const quote = frame.querySelector(".story-speech mark")!;
    const note = frame.querySelector(".just-written")!;
    const traveller = frame.querySelector<HTMLElement>(".traveller")!;
    let flight: Animation | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || !note.getClientRects().length) return;
        observer.disconnect();
        frame.classList.add("started");
        const start = quote.getBoundingClientRect();
        const end = note.getBoundingClientRect();
        const origin = frame.firstElementChild!.getBoundingClientRect();
        const x = start.left - origin.left,
          y = start.top - origin.top;
        const dx = end.left - origin.left + 32,
          dy = end.top - origin.top + 10;
        flight = traveller.animate(
          [
            { transform: `translate(${x}px,${y}px)`, opacity: 0 },
            {
              transform: `translate(${(x + dx) / 2}px,${Math.min(y, dy) - 20}px) rotate(-4deg)`,
              opacity: 1,
              offset: 0.52,
            },
            { transform: `translate(${dx}px,${dy}px) scale(.85)`, opacity: 0 },
          ],
          { duration: 590, delay: 210, easing: "ease-in-out" },
        );
      },
      { threshold: 0.5 },
    );
    observer.observe(quote);
    return () => {
      observer.disconnect();
      flight?.cancel();
    };
  }, [turn, replay, paused, reduced]);

  function choose(i: number) {
    navigating.current = false;
    select(null);
    followTurn(i);
    const track = root.current!,
      stage = track.firstElementChild!;
    const range = track.offsetHeight - stage.clientHeight;
    if (range > 100) {
      window.scrollBy({
        top:
          track.getBoundingClientRect().top -
          parseFloat(getComputedStyle(stage).top) +
          (range * (i + 0.35)) / 3,
        behavior: "instant",
      });
    } else if (
      track.querySelector<HTMLElement>(".mobile-lines")!.offsetHeight
    ) {
      track
        .querySelectorAll<HTMLElement>(".scene-line")
        [i].scrollIntoView({ block: "center", behavior: "instant" });
    }
    setTurn(i);
    setReplay((r) => r + 1);
  }
  useEffect(() => {
    const track = root.current!;
    const path = track.querySelector<SVGPathElement>(".airmail>path")!;
    const plane = track.querySelector<SVGGElement>(".plane")!;
    const sheet = plane.querySelector(".paper-fold")!;
    const length = path.getTotalLength();
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = track.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > innerHeight) {
        navigating.current = false;
        return;
      }
      // Resume automatic handoff only when the visitor returns to the cast.
      if (
        !navigating.current &&
        rect.top < innerHeight * 0.4 &&
        rect.bottom > innerHeight * 0.7
      )
        select(null);
      const range = track.offsetHeight - track.firstElementChild!.clientHeight;
      if (range < 100) {
        if (track.querySelector<HTMLElement>(".mobile-lines")!.offsetHeight) {
          const lines = Array.from(
            track.querySelectorAll<HTMLElement>(".scene-line"),
          );
          const centers = lines.map((line) =>
            Math.abs(
              line.getBoundingClientRect().top +
                line.offsetHeight / 2 -
                innerHeight / 2,
            ),
          );
          setTurn(centers.indexOf(Math.min(...centers)));
        }
        return;
      }
      const progress = Math.min(
        1,
        Math.max(
          0,
          (parseFloat(getComputedStyle(track.firstElementChild!).top) -
            track.getBoundingClientRect().top) /
            range,
        ),
      );
      if (!paused) {
        track.style.setProperty("--story", String(progress));
        const distance = length * Math.min(0.88, 0.06 + progress * 0.82);
        const point = path.getPointAtLength(distance);
        const next = path.getPointAtLength(distance + 1);
        const angle =
          (Math.atan2(next.y - point.y, next.x - point.x) * 180) / Math.PI;
        foldSheet(sheet, "plane", "book", (progress - 0.69) / 0.22);
        plane.setAttribute(
          "transform",
          `translate(${point.x} ${point.y}) rotate(${angle * Math.min(1, (1 - progress) * 4)})`,
        );
      }
      setTurn(Math.min(2, Math.floor(progress * 3)));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const size = new ResizeObserver(schedule);
    size.observe(track);
    window.addEventListener("scroll", schedule, { passive: true });
    update();
    return () => {
      size.disconnect();
      window.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
    };
  }, [reduced, paused, select]);
  const line = passages[turn];
  return (
    <div ref={root} className="story-track" id="story">
      <div className="story-frame">
        <Scenery kind="flight" />
        <span className="traveller" aria-hidden="true">
          {keyWords[turn]}
        </span>
        <div className="story-book">
          <div className="story-top">
            <span>
              <NotebookPen size={17} /> Launch review
            </span>
            <DesktopPreview compact />
          </div>
          <div className="cast-row" role="group" aria-label="Choose a speaker">
            {passages.map(({ who }, i) => (
              <button
                key={who}
                aria-pressed={i === turn}
                onClick={() => choose(i)}
              >
                <Face
                  name={who}
                  gesture={i === 0 ? "spin" : i === 1 ? "nod" : "cheer"}
                  state={i === turn ? "speaking" : "listening"}
                  watch={line.who}
                  size={108}
                />
                <span>{who}</span>
              </button>
            ))}
          </div>
          <div
            className="story-speech"
            aria-live="polite"
            key={line.who + replay}
          >
            <blockquote>“{phrase(line.text, keyWords[turn], true)}”</blockquote>
            <a href="#meeting" onClick={() => jump(turn)}>
              <time>{line.time}</time>
              {titles[turn]} <ArrowUpRight size={16} />
            </a>
          </div>
          <div className="mobile-lines">
            {passages.map((p, i) => (
              <div
                key={p.time}
                className="scene-line"
                data-active={i === turn}
                data-before={i < turn}
              >
                <span>
                  {p.who} · {p.time}
                </span>
                <blockquote>
                  “{phrase(p.text, keyWords[i], i === turn)}”
                </blockquote>
                <a href="#meeting" onClick={() => jump(i)}>
                  {titles[i]} <ArrowUpRight size={16} />
                </a>
              </div>
            ))}
          </div>
          <div className="story-nav">
            <button
              aria-label="Previous speaker"
              disabled={turn === 0}
              onClick={() => choose(turn - 1)}
            >
              <ChevronRight size={18} />
            </button>
            <span>{turn + 1} / 3</span>
            <button
              aria-label="Next speaker"
              disabled={turn === 2}
              onClick={() => choose(turn + 1)}
            >
              <ChevronRight size={18} />
            </button>
            <button
              aria-label="Replay this turn"
              onClick={() => setReplay((r) => r + 1)}
            >
              <RotateCcw size={15} />
            </button>
          </div>
        </div>
        <div className="story-notes">
          <span className="label">Meeting notes</span>
          {passages.map((p, i) => {
            const Icon = symbols[i];
            return (
              <a
                key={p.who}
                aria-hidden={i > turn}
                tabIndex={i > turn ? -1 : 0}
                className={
                  i > turn ? "upcoming" : i === turn ? "just-written" : ""
                }
                href="#meeting"
                onClick={() => jump(i)}
              >
                <Icon size={18} />
                {titles[i]}
                <Face name={p.who} size={28} />
              </a>
            );
          })}
          <a href="#meeting" className="text-link" onClick={() => jump(turn)}>
            Explore the notebook <ArrowDown size={15} />
          </a>
        </div>
      </div>
    </div>
  );
}

export function Languages() {
  const [pair, pick] = useState(0);
  const [shown, show] = useState(false);
  const sample = conversations[pair];
  const [original, english] = [
    ["lunes", "Monday"],
    ["Pas encore", "pending"],
    ["Abhi nahi", "pending"],
    ["até quinta-feira", "by Thursday"],
  ][pair];
  const [active, speak] = useState(0);
  const { paused, reduced } = useContext(Motion);
  const dialogue = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (paused || reduced || shown || active === 1) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        if (entry.isIntersecting)
          timer = window.setTimeout(() => speak(1), 2300);
      },
      { threshold: 0.5 },
    );
    observer.observe(dialogue.current!);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [active, paused, reduced, pair, shown]);
  return (
    <section className="language" id="use-cases">
      <Scenery kind="night" />
      <div className="wrap section">
        <div>
          <div className="label">Multilingual meetings</div>
          <h2>
            Switch languages.
            <br />
            <em>Keep the thread.</em>
          </h2>
          <p>
            A question in one language. An answer in another. Try a sample
            exchange and see how the decision reads in English.
          </p>
          <div className="pairs" role="group" aria-label="Language pair">
            {conversations.map((c, i) => (
              <button
                key={c.label}
                aria-pressed={i === pair}
                onClick={() => {
                  pick(i);
                  show(false);
                  speak(0);
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
          {sample.label === "Hindi + English" ? (
            <a className="text-link" href="support/#hinglish">
              Set up Hinglish with Indic-Transcribe Flex{" "}
              <ArrowRight size={17} />
            </a>
          ) : (
            <small>
              Written examples. Speech support depends on your model. Automatic
              translation of this pair hasn’t been verified.
            </small>
          )}
        </div>
        <div className="translation" ref={dialogue} key={pair}>
          <div className="metadata">Sample conversation</div>
          {sample.lines.map((l, i) => (
            <div className="utterance" key={l.name}>
              <button
                aria-label={"Animate " + l.name}
                onClick={() => {
                  speak(i);
                  show(false);
                }}
              >
                <Face
                  name={l.name}
                  watch={shown ? undefined : sample.lines[active].name}
                  size={64}
                  gesture={i === 0 ? "wink" : "nod"}
                  state={i === active && !shown ? "speaking" : "listening"}
                />
              </button>
              <div>
                <strong>{l.name}</strong>
                <blockquote>
                  <span lang={l.lang}>{phrase(l.text, original, shown)}</span>
                  {"english" in l && <> {l.english}</>}
                </blockquote>
              </div>
            </div>
          ))}
          <button
            className="metadata english-toggle"
            aria-expanded={shown}
            aria-controls="english"
            onClick={() => show(!shown)}
          >
            <NotebookPen size={17} />
            {shown ? "Hide English notes" : "Show English notes"}
            <ChevronRight size={16} />
          </button>
          <div className="note-slot">
            <div hidden={!shown} id="english">
              <strong>Example note</strong>
              <p>{phrase(sample.note, english, shown)}</p>
            </div>
            {!shown && (
              <div className="note-placeholder" aria-hidden="true">
                <i />
                <i />
                <i />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
export function Questions({ demo }: { demo: Demo }) {
  const [selected, pick] = useState(0);
  const [pose, setPose] = useState<"happy" | "thinking" | "searching" | "idle">(
    "idle",
  );
  const [expanded, expand] = useState(false);
  const { paused, reduced } = useContext(Motion);
  useEffect(() => {
    if (paused || reduced) {
      setPose("idle");
      return;
    }
    if (pose === "idle") return;
    const timer = setTimeout(
      () => setPose(pose === "thinking" ? "searching" : "idle"),
      pose === "happy" ? 1300 : 370,
    );
    return () => clearTimeout(timer);
  }, [pose, paused, reduced]);
  const { source: index, answer } = prompts[selected],
    p = passages[index];
  return (
    <section className="ask" id="ask">
      <Scenery kind="meadow" />
      <div className="wrap section">
        <button
          className="curious"
          disabled={reduced || paused}
          aria-label={"Make " + p.who + " spin"}
          onClick={() => setPose("happy")}
        >
          <Face
            key={p.who}
            name={p.who}
            size={146}
            state={pose}
            gesture="spin"
          />
        </button>
        <div className="label">
          <MessageCircle size={16} /> Ask your notebook
        </div>
        <h2>
          What did I <em>miss?</em>
        </h2>
        <div className="prompts" role="group" aria-label="Sample questions">
          {prompts.map((q, i) => (
            <button
              key={q.question}
              aria-pressed={i === selected}
              onClick={() => {
                pick(i);
                expand(false);
                setPose(paused || reduced ? "idle" : "thinking");
              }}
            >
              {q.question}
            </button>
          ))}
        </div>
        <div className="answer" aria-live="polite">
          {pose === "thinking" || pose === "searching" ? (
            <div className="looking">
              <Search size={20} />
              {pose === "thinking"
                ? "Reading the launch review…"
                : "Finding the passage…"}
            </div>
          ) : (
            <blockquote key={answer}>{answer}</blockquote>
          )}
          <button
            className="inline-source"
            aria-expanded={expanded}
            aria-controls="inline-quote"
            onClick={() => expand(!expanded)}
          >
            {expanded ? "Hide quote" : "Read " + p.who + "’s words"}
          </button>
          <p hidden={!expanded} id="inline-quote">
            “{p.text}”
          </p>
          <a href="#meeting" onClick={() => source(demo, index)}>
            <Face name={p.who} state="reading" size={34} /> {p.who} · {p.time}{" "}
            <ArrowUpRight size={15} />
          </a>
        </div>
        <small>
          Sample answers from the launch review. Open the timestamp for the full
          meeting.
        </small>
      </div>
    </section>
  );
}
