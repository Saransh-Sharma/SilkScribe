import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Download,
  Mic,
  Moon,
  Play,
  Sun,
  X,
} from "lucide-react";
import { Cast, Face } from "./cast";
import { links, macVersion, passages } from "./content";
import { Scenery } from "./scenery";
import type { useExample } from "./walkthrough";

export function MacDownload() {
  return (
    <a className="button" href={links.installer}>
      <Download size={18} /> Download for Mac
    </a>
  );
}

type Demo = ReturnType<typeof useExample>;

// The visitor is Sam. Keep the exact passage and speaker in sync with the notebook.
const sam = passages.findIndex((line) => line.who === "Sam");
function SampleMeeting({ demo }: { demo: Demo }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [show, setShow] = useState(false);
  const line = passages[sam];
  function openNotes() {
    sheet.current?.close();
    demo.visit(null);
    demo.select(sam);
    // Skip the scroll-driven speaker changes between Welcome and the source.
    requestAnimationFrame(() => {
      const note = demo.meeting.current;
      note?.scrollIntoView({ block: "start", behavior: "instant" });
      const chosen = note?.querySelector<HTMLElement>(
        ".passage[aria-pressed=true]",
      );
      if (!chosen) return;
      if (chosen.getBoundingClientRect().bottom > innerHeight) {
        chosen.scrollIntoView({ block: "center", behavior: "instant" });
      }
      chosen.focus({ preventScroll: true });
    });
  }
  return (
    <>
      <a
        className="sample-trigger"
        href="#meeting"
        aria-haspopup="dialog"
        onClick={(e) => {
          if (
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey ||
            !sheet.current?.showModal
          )
            return;
          e.preventDefault();
          setShow(false);
          sheet.current.showModal();
        }}
      >
        <span aria-hidden="true">
          <Cast size={28} />
        </span>
        Explore a meeting <Play size={13} fill="currentColor" />
      </a>
      <dialog
        ref={sheet}
        className="promise"
        aria-labelledby="promise-title"
        onClick={(e) => {
          if (e.target === sheet.current) sheet.current.close();
        }}
      >
        <div>
          <button
            className="dismiss"
            aria-label="Close sample"
            onClick={() => sheet.current?.close()}
          >
            <X size={20} />
          </button>
          <div className="label">Sample meeting · No mic</div>
          <Face
            name={line.who}
            state={show ? "speaking" : "thinking"}
            size={84}
          />
          <h2 id="promise-title">
            What did I <em>promise?</em>
          </h2>
          <p>You said you’d send everyone the plan by Thursday.</p>
          <button
            className="source-slip"
            aria-expanded={show}
            aria-controls="promise-quote"
            onClick={() => setShow(!show)}
          >
            <time>{line.time}</time>{" "}
            {show ? "Hide my words" : "What exactly did I say?"}
          </button>
          <blockquote id="promise-quote" hidden={!show}>
            “{line.text}”
          </blockquote>
          <a className="text-link" href="#meeting" onClick={openNotes}>
            Read the meeting notes <ArrowRight size={17} />
          </a>
        </div>
      </dialog>
    </>
  );
}

export function Welcome({ demo }: { demo: Demo }) {
  const [evening, setEvening] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const switchLabel = evening ? "Show morning light" : "Show evening light";
  return (
    <section className="hero" data-evening={evening}>
      <Scenery evening={evening} />
      <div className="hero-copy wrap">
        <button
          className="first-star"
          type="button"
          disabled={!ready}
          aria-label={switchLabel}
          title={switchLabel}
          onClick={() => setEvening(!evening)}
        >
          <Face name="Guide" size={84} gesture="cheer" />
          {evening ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <h1>
          Look up from <em>your notes.</em>
        </h1>
        <p>
          SilkScribe transcribes meetings and types what you say, right on your
          Mac.
        </p>
        <div className="actions">
          <MacDownload />
          <a className="try-voice" href="#voice">
            <Mic size={18} /> Try voice typing
          </a>
        </div>
        <div className="release-line">
          <span>Apple silicon · macOS 15+</span>
          <a href={links.releaseNotes}>
            What’s new in {macVersion} <ArrowUpRight size={14} />
          </a>
        </div>
      </div>
      <SampleMeeting demo={demo} />
    </section>
  );
}
