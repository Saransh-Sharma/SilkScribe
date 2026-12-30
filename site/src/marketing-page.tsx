import { useState } from "react";
import {
  Download,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  ArrowDown,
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

import { Story, Languages, Questions } from "./story";
import { Scenery } from "./scenery";
import { Cast } from "./cast";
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

  return (
    <SiteFrame page="marketing">
      <section className="hero">
        <Scenery />
        <div className="hero-copy wrap">
          <h1>
            What did we <em>actually decide?</em>
          </h1>
          <p>
            SilkScribe turns conversations into private meeting notes on your
            Mac. Trace every decision back to the words behind it.
          </p>
          <div className="actions">
            <MacDownload />
            <a href="#story" className="text-link">
              Follow a meeting <ArrowDown size={18} />
            </a>
          </div>
          <div className="release-line">
            <span>Apple silicon · macOS 15+</span>
            <a href={links.releaseNotes}>
              What’s new in {macVersion} <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      </section>
      <Story demo={demo} />
      <section className="notebook" aria-label="Try SilkScribe">
        <Scenery kind="flock" />
        <div className="wrap">
          <div className="label">Inside SilkScribe</div>
          <h2>
            Read the note. <em>Check the source.</em>
          </h2>
          <p className="lede">
            Select a line to see who said it and when. Replay the meeting to try
            a private reminder, a recording and a draft.
          </p>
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
        <h2>
          A notebook for the <em>whole conversation.</em>
        </h2>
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
      <Languages />
      <Questions demo={demo} />
      <Recipes demo={demo} />
      <section className="privacy wrap section" id="privacy">
        <div className="label">
          <LockKeyhole size={16} /> Local by design
        </div>
        <h2>
          Your meetings are <em>yours.</em>
        </h2>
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
        <a className="return-cast" href="#story">
          <Cast size={44} /> Revisit the launch review <ArrowRight size={16} />
        </a>
        <Scenery kind="dusk" />
      </section>
    </SiteFrame>
  );
}
