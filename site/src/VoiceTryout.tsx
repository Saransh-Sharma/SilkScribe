import { useContext, useEffect, useRef, useState } from "react";
import { Globe, RotateCcw, TextSelect } from "lucide-react";
import { Face, Motion } from "./cast";
import "./voice-tryout.css";

const thanks = "Thanks for staying on after everyone left.";
const closing = "I needed that today.";
const sentence = thanks + " " + closing;
const beat = 89;
const finish = sentence.split(" ").length * beat + 280;

function ink(line: string, offset = 0) {
  return line.split(" ").map((word, index) => (
    <span
      key={index}
      className="vt-word"
      style={{ animationDelay: (index + offset) * beat + 130 + "ms" }}
    >
      {index > 0 && " "}
      {word}
    </span>
  ));
}

type Phase = "idle" | "holding" | "writing" | "written";
type Press = { source: number | string; restore: "idle" | "written" };

function Postage() {
  return (
    <span className="vt-postage" aria-hidden="true">
      <span className="vt-stamp">
        <img src="./a1-valley.webp" alt="" loading="lazy" />
      </span>
      <svg viewBox="0 0 134 76" fill="none" stroke="currentColor">
        <circle cx="93" cy="38" r="35" />
        <circle cx="93" cy="38" r="30" strokeWidth="0.65" />
        <path
          d="m75 46 12-14 6 7 6-9 13 16zm7 5h22m-19 4h16"
          strokeLinejoin="round"
        />
        <circle cx="92" cy="26" r="4" />
        {[0, 1, 2, 3].map((n) => (
          <path
            key={n}
            transform={"translate(0 " + n * 5 + ")"}
            d="M1 31q10-6 23-1t22 0q8-3 14-3"
          />
        ))}
      </svg>
    </span>
  );
}

/** A silent, scripted example. This key never listens for a system shortcut. */
export function VoiceTryout() {
  const { paused, reduced } = useContext(Motion);
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [take, setTake] = useState(0);
  const press = useRef<Press | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const reply = useRef<HTMLParagraphElement>(null);
  const still = paused || reduced;
  const written = phase === "written";
  const holding = phase === "holding";
  const writing = phase === "writing";

  useEffect(() => {
    setReady(true);
    function interrupt() {
      const active = press.current;
      press.current = null;
      // An unfinished press can be cancelled. A released line is already
      // theirs, so finish it without animating in a background tab.
      setPhase(
        (value) => active?.restore ?? (value === "writing" ? "written" : value),
      );
    }
    const visibility = () => {
      if (document.hidden) interrupt();
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) interrupt();
    });
    observer.observe(button.current!);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("blur", interrupt);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("blur", interrupt);
    };
  }, []);

  useEffect(() => {
    if (!writing) return;
    if (still) {
      setPhase("written");
      return;
    }
    const timer = window.setTimeout(() => setPhase("written"), finish);
    return () => window.clearTimeout(timer);
  }, [writing, still, take]);

  function begin(source: Press["source"]) {
    if (press.current) return;
    press.current = { source, restore: phase === "idle" ? "idle" : "written" };
    setPhase("holding");
  }
  function cancel() {
    if (!press.current) return;
    setPhase(press.current.restore);
    press.current = null;
  }
  function deliver() {
    press.current = null;
    setTake((n) => n + 1);
    setPhase(still ? "written" : "writing");
  }
  function release(source: Press["source"]) {
    if (press.current?.source === source) deliver();
  }
  function selectReply() {
    if (!reply.current) return;
    const range = document.createRange();
    range.selectNodeContents(reply.current);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  return (
    <section
      id="voice"
      className="voice-tryout"
      aria-labelledby="vt-title"
      data-phase={phase}
      data-still={still}
    >
      <div className="wrap vt-layout">
        <div className="vt-intro">
          <div className="label">Voice typing</div>
          <h2 id="vt-title">
            One more thing, <em>Mira.</em>
          </h2>
          <p>
            On your Mac, hold a shortcut to speak. Let go to type wherever your
            cursor is.
          </p>
          <button
            type="button"
            className="vt-trigger"
            ref={button}
            disabled={!ready}
            aria-label={
              written
                ? "Replay the fn sample"
                : holding
                  ? "Release to write"
                  : "Hold or tap to try the fn sample"
            }
            aria-describedby="vt-hint"
            aria-controls="vt-reply"
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0 || press.current) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              begin(e.pointerId);
            }}
            onPointerUp={(e) => release(e.pointerId)}
            onLostPointerCapture={(e) => {
              if (press.current?.source === e.pointerId) cancel();
            }}
            onPointerCancel={(e) => {
              if (press.current?.source === e.pointerId) cancel();
            }}
            onContextMenu={(e) => e.preventDefault()}
            onBlur={() => {
              // WebKit blurs a keyboard-focused button during mouse down.
              // A captured pointer still owns that press until its release.
              if (typeof press.current?.source === "string") cancel();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                cancel();
              } else if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                if (!e.repeat) begin(e.key);
              }
            }}
            onKeyUp={(e) => {
              if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                release(e.key);
              }
            }}
            onClick={(e) => {
              // Native activations from assistive technology have no pointer.
              if (e.detail === 0 && !press.current) deliver();
            }}
          >
            <span className="vt-key" aria-hidden="true">
              <span>
                <Globe size={20} />
                fn
              </span>
            </span>
            <span className="vt-action">
              <strong>
                {holding ? (
                  "Release to write"
                ) : writing ? (
                  "Writing…"
                ) : written ? (
                  <>
                    Replay <RotateCcw size={15} />
                  </>
                ) : (
                  "Hold or tap to try"
                )}
              </strong>
              <span id="vt-hint">Your mic stays off.</span>
            </span>
          </button>
          <span className="vt-announcement" role="status">
            {written ? "Sample reply. Hi Mira, " + sentence + " Sam" : ""}
          </span>
        </div>
        <div className="vt-paper">
          <Postage />
          <div className="vt-address">
            <span aria-hidden="true">
              <Face
                name="Mira"
                size={46}
                state={written ? "happy" : holding ? "listening" : "idle"}
              />
            </span>
            Reply to Mira
          </div>
          <p className="vt-letter" id="vt-reply" ref={reply}>
            <span>Hi Mira,</span>
            <span className="vt-line" key={take}>
              {ink(thanks)}{" "}
              <span className="vt-end">
                {ink(closing, thanks.split(" ").length)}
              </span>
            </span>
            <span className="vt-sign">Sam</span>
          </p>
          {written && (
            <button type="button" className="vt-select" onClick={selectReply}>
              <TextSelect size={16} aria-hidden />
              Select reply
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
