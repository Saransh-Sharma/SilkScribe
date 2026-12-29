import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  CalendarDays,
  ChevronRight,
  FileText,
  Github,
  LockKeyhole,
  MessageCircle,
  Mic,
  NotebookPen,
  Quote,
  ScanText,
  ShieldCheck,
  SquareCheckBig,
} from "lucide-react";
import { Botijo } from "botijo/react";
import { links, passages, recipes } from "./content";
import { SiteFrame } from "./shared";

// Draw the two edges of a single sweep behind the sample window.
function Silk() {
  return (
    <svg
      className="silk"
      viewBox="0 0 1600 650"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="thread" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#a20d44" />
          <stop offset=".23" stopColor="#f9ab76" />
          <stop offset=".68" stopColor="#df91a1" />
          <stop offset="1" stopColor="#b3154c" />
        </linearGradient>
      </defs>
      {Array.from({ length: 68 }, (_, i) => {
        const v = i / 67;
        return (
          <path
            key={i}
            fill="none"
            stroke={i % 9 === 0 ? "#de9854" : "url(#thread)"}
            strokeWidth={i % 9 === 0 ? 1.3 : 1}
            opacity={0.22 + v * 0.32}
            d={`M-30 ${75 + v * 252} C250 ${45 + v * 466} 260 ${590 - v * 258} 650 ${485 + v * 65} S1170 ${65 + v * 720} 1630 ${152 + v * 219}`}
          />
        );
      })}
    </svg>
  );
}
const modes = ["Notes", "Transcript", "Follow-up"] as const;
type Mode = (typeof modes)[number];
function Meeting() {
  const [mode, setMode] = useState<Mode>("Notes");
  const [selected, select] = useState(0);
  const item = passages[selected];
  return (
    <section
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
        <span>
          <LockKeyhole size={13} /> On this Mac
        </span>
      </div>
      <div className="app-body">
        <div className="document">
          <div className="metadata">
            <CalendarDays /> Tuesday, June 16 <span>·</span> 10:00 AM
          </div>
          <h2>Launch review</h2>
          <div role="group" aria-label="Example meeting view" className="modes">
            {modes.map((m) => (
              <button
                key={m}
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="passages" aria-live="polite">
            {mode === "Follow-up" ? (
              <>
                <h3>Draft for review</h3>
                <p>{recipes[0].result}</p>
                <button className="text-link" onClick={() => setMode("Notes")}>
                  Check the notes <ArrowRight size={15} />
                </button>
              </>
            ) : (
              passages.map((line, i) => (
                <button
                  className="passage"
                  aria-pressed={i === selected}
                  onClick={() => select(i)}
                  key={line.time}
                >
                  {mode === "Notes" ? (
                    i === 2 ? (
                      <SquareCheckBig />
                    ) : (
                      <FileText />
                    )
                  ) : (
                    <Botijo name={line.who} animate={false} size={24} />
                  )}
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
              ))
            )}
          </div>
        </div>
        <div className="evidence" aria-live="polite" aria-atomic="true">
          <div className="metadata">
            <Quote /> Source passage
          </div>
          <div className="speaker">
            <Botijo name={item.who} animate={false} size={36} />
            <strong>{item.who}</strong>
            <time>{item.time}</time>
          </div>
          <blockquote>“{item.text}”</blockquote>
          <div className="wave" aria-hidden="true">
            {Array.from({ length: 55 }, (_, i) => (
              <i
                key={i}
                style={{
                  height:
                    10 +
                    Math.abs(
                      Math.sin(i * 0.41 + selected) * Math.cos(i * 0.82) * 83,
                    ) +
                    "%",
                  background:
                    i < 16 + selected * 10 ? "var(--wine)" : undefined,
                }}
              />
            ))}
          </div>
          <p>
            {mode === "Follow-up"
              ? "A draft stays here until you choose to share it."
              : "Select a passage to see where it came from."}
          </p>
        </div>
      </div>
    </section>
  );
}
function Recipes() {
  const [selected, setSelected] = useState(0);
  const example = recipes[selected];
  return (
    <section className="recipes wrap section" id="recipes">
      <div>
        <div className="label">53 built-in recipes</div>
        <h2>Start the next conversation.</h2>
        <p>
          Choose a meeting, a folder or a set of notes. Turn it into a draft you
          can edit. Save your own recipe for the next time you need it.
        </p>
        <div className="choices" role="group" aria-label="Sample recipes">
          {recipes.map((r, i) => (
            <button
              key={r.title}
              onClick={() => setSelected(i)}
              aria-pressed={i === selected}
            >
              {r.title}
              <ChevronRight size={18} />
            </button>
          ))}
        </div>
      </div>
      <div className="draft" aria-live="polite">
        <div className="metadata">
          <NotebookPen /> Example draft
        </div>
        <h3>{example.title}</h3>
        <p>{example.result}</p>
        <div className="metadata">
          <BookOpen /> {example.scope} · {example.source}
        </div>
      </div>
    </section>
  );
}
const features = [
  [
    CalendarDays,
    "Start from your calendar",
    "Open a note from an upcoming event. Use Apple Calendar, import an ICS file or subscribe to a feed. Configured builds also connect to Google and Microsoft.",
  ],
  [
    AudioLines,
    "Keep the conversation natural",
    "Capture your mic and meeting audio without adding a bot. Jot down private thoughts alongside the live preview.",
  ],
  [
    ScanText,
    "Remember what was on screen",
    "Choose a Zoom, Meet or Teams window. Optional local analysis reads shared text and looks for speaker cues. Frames are discarded after processing.",
  ],
  [
    MessageCircle,
    "Ask across meetings",
    "Find the call where a deadline changed. Ask a follow-up and open the cited passage in your personal library.",
  ],
  [
    ShieldCheck,
    "Share the right version",
    "Review speaker labels, correct a passage and preview your export. Private writing stays out of ordinary sharing by default.",
  ],
  [
    Mic,
    "Write anywhere by voice",
    "Hold a shortcut to dictate into your active app. Keep a dictionary of names, phrases and replacements.",
  ],
] as const;
export function MarketingPage() {
  return (
    <SiteFrame page="marketing">
      <section className="hero">
        <Silk />
        <div className="hero-copy wrap">
          <h1>
            Meeting notes <em>you can check.</em>
          </h1>
          <p>
            Turn calls into clear notes and follow-ups. Jump from a decision to
            the exact words behind it. All on your Mac.
          </p>
          <div className="actions">
            <a href="#get" className="button">
              Get SilkScribe for Mac <ArrowDown size={18} />
            </a>
            <a href="#meeting" className="text-link">
              Explore a meeting <ChevronRight size={18} />
            </a>
          </div>
        </div>
        <Meeting />
        <div className="demo-caption">
          Fictional meeting ·{" "}
          <a href="./launch-review.vtt" download>
            Download the sample transcript
          </a>
        </div>
      </section>
      <section className="section wrap" id="how-it-works">
        <div className="label">Your personal meeting library</div>
        <h2>From the first invite to the last detail.</h2>
        <div className="features">
          {features.map(([Icon, title, text]) => (
            <article key={title}>
              <Icon size={25} />
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="language" id="use-cases">
        <div className="wrap section">
          <div>
            <div className="label">Hindi + English</div>
            <h2>Switch languages mid-sentence.</h2>
            <p>
              Pick Indic-Transcribe Flex for Hinglish. After you stop or import
              audio, SilkScribe separates speakers and writes the conversation
              in English. Review uncertain passages against the recording.
            </p>
            <a className="text-link" href="support/#hinglish">
              Set up a Hinglish meeting <ArrowRight size={17} />
            </a>
          </div>
          <div className="translation">
            <div className="metadata">
              <Mic /> Spoken
            </div>
            <blockquote>
              “Budget abhi approve nahi hua hai. I’ll send the estimate on
              Thursday.”
            </blockquote>
            <div className="metadata">
              <FileText /> Example English notes
            </div>
            <p>
              Budget approval is pending. The speaker will send the estimate on
              Thursday.
            </p>
          </div>
        </div>
      </section>
      <Recipes />
      <section className="privacy wrap section" id="privacy">
        <div className="label">
          <LockKeyhole size={16} /> Local by design
        </div>
        <h2>Your notes live on your Mac.</h2>
        <p>
          Download the models you need, then transcribe, generate notes and ask
          questions offline. Calendar connections, update checks and optional
          cloud cleanup for dictation use the network.
        </p>
        <a className="text-link" href="privacy/">
          See what stays on your device <ArrowRight size={16} />
        </a>
      </section>
      <section className="get" id="get">
        <div className="wrap section">
          <div className="label" id="open-source">
            Open source · No SilkScribe account
          </div>
          <h2>Bring your next meeting.</h2>
          <p>
            For the full meeting experience, use an Apple silicon Mac with macOS
            15 or later. Check the release notes for included features. The
            latest meeting tools are available in the source build.
          </p>
          <div className="actions">
            <a className="button" href={links.releases}>
              <Github size={19} /> View Mac releases <ArrowUpRight size={16} />
            </a>
            <a className="text-link" href={links.guide}>
              Build and test locally <ArrowRight size={17} />
            </a>
            {links.store && (
              <a className="text-link" href={links.store}>
                Mac App Store edition <ArrowUpRight size={17} />
              </a>
            )}
          </div>
        </div>
      </section>
    </SiteFrame>
  );
}
