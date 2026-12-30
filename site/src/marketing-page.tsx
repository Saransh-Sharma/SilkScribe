import { memo, useState } from "react";
import {
  Download,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  ChevronRight,
  FileText,
  Moon,
  Sun,
  LockKeyhole,
  MessageCircle,
  Mic,
  ScanText,
  ShieldCheck,
} from "lucide-react";
import { links, macVersion } from "./content";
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
    "Open a note from an upcoming event. Use the calendars on your Mac, import an ICS file or subscribe to a feed.",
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
function MacDownload() {
  return (
    <a className="button" href={links.installer}>
      <Download size={18} /> Download for Mac
    </a>
  );
}

function DesktopPreview() {
  const [dark, setDark] = useState(false);
  return (
    <figure className="desktop-preview">
      <img
        src={dark ? "./home-dark.png" : "./home-light.png"}
        alt="SilkScribe Home with a sample standup, a design review and a recent meeting"
        width="1160"
        height="740"
        loading="lazy"
      />
      <figcaption>
        <span>Home · Sample calendar</span>
        <div role="group" aria-label="Preview appearance">
          <button aria-pressed={!dark} onClick={() => setDark(false)}>
            <Sun size={15} /> Light
          </button>
          <button aria-pressed={dark} onClick={() => setDark(true)}>
            <Moon size={15} /> Dark
          </button>
        </div>
      </figcaption>
    </figure>
  );
}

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
            Record a call on your Mac. Click a decision to hear who said it,
            then draft a follow-up while the details are fresh.
          </p>
          <div className="actions">
            <MacDownload />
            <a href="#meeting" className="text-link">
              Explore a meeting <ChevronRight size={18} />
            </a>
          </div>
          <div className="release-line">
            <span>Apple silicon · macOS 15+</span>
            <a href={links.releaseNotes}>
              What’s new in {macVersion} <ArrowUpRight size={14} />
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
        <div className="wrap section install">
          <div>
            <div className="label" id="open-source">
              SilkScribe {macVersion} · Open source
            </div>
            <h2>
              Bring your next <em>meeting.</em>
            </h2>
            <p>
              For Apple silicon Macs running macOS 15 or later. Open the 1.41 GB
              DMG and drag SilkScribe into Applications.
            </p>
            <p>
              Start with a private note or paste a transcript. No account
              needed. Download speech and notes models when you’re ready.
            </p>
            <div className="actions">
              <MacDownload />
              <a className="text-link" href="support/#install">
                Install help <ArrowRight size={16} />
              </a>
              {links.store && (
                <a className="text-link" href={links.store}>
                  Mac App Store edition <ArrowUpRight size={17} />
                </a>
              )}
            </div>
            <div className="release-line">
              <span>
                <ShieldCheck size={16} /> Signed and notarized
              </span>
              <a href={links.releaseNotes}>
                Release notes <ArrowUpRight size={14} />
              </a>
            </div>
          </div>
          <DesktopPreview />
        </div>
      </section>
    </SiteFrame>
  );
}
