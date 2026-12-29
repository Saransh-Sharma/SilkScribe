import { memo, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  ChevronRight,
  FileText,
  Github,
  LockKeyhole,
  MessageCircle,
  Mic,
  ScanText,
  ShieldCheck,
} from "lucide-react";
import { links } from "./content";
import { useExample, Meeting, Recipes, SampleWeek } from "./walkthrough";
import { SiteFrame } from "./shared";

// Draw the two edges of a single sweep behind the sample window.
const Silk = memo(function Silk() {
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
});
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
  const demo = useExample();
  const [translation, setTranslation] = useState(false);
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
        <Meeting demo={demo} />
        <div className="demo-caption">
          <a href="./launch-review.vtt" download>
            Download the sample transcript
          </a>
        </div>
      </section>
      <section className="section wrap" id="how-it-works">
        <div className="label">Your personal meeting library</div>
        <h2>From the first invite to the last detail.</h2>
        <div className="features">
          {features.map(([Icon, title, text], i) => (
            <article key={title}>
              <Icon size={25} />
              <h3>{title}</h3>
              <p>{text}</p>
              {i === 0 && (
                <details className="week-details">
                  <summary>Try a sample week</summary>
                  <SampleWeek />
                </details>
              )}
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
            <button
              className="metadata english-toggle"
              aria-expanded={translation}
              aria-controls="english"
              onClick={() => setTranslation((x) => !x)}
            >
              <FileText />
              {translation ? "Hide English notes" : "Show English notes"}{" "}
              <ChevronRight size={14} />
            </button>
            <p hidden={!translation} id="english">
              Budget approval is pending. The speaker will send the estimate on
              Thursday.
            </p>
          </div>
        </div>
      </section>
      <Recipes demo={demo} />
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
