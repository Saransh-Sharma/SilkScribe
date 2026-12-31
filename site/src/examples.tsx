import { useState, useRef } from "react";
import {
  ArrowRight,
  Maximize2,
  Moon,
  Sun,
  X,
  LockKeyhole,
  Cloud,
  FileText,
  Check,
  AudioLines,
  ScanText,
  CalendarDays,
  Mic,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import { Face } from "./cast";
import { SampleWeek } from "./walkthrough";
import { passages } from "./content";

const features = [
  [
    CalendarDays,
    "Calendar",
    "Start from your calendar",
    "Open a note from an upcoming event. Use the calendars on your Mac, import an ICS file or subscribe to a feed.",
  ],
  [
    AudioLines,
    "Capture",
    "Stay in the conversation",
    "Capture your mic and meeting audio without adding a bot. Jot down private thoughts beside the live preview.",
  ],
  [
    ScanText,
    "Screen",
    "Remember what was on screen",
    "Choose a Zoom, Meet or Teams window. Optional local analysis reads shared text and looks for speaker cues. Frames are discarded after processing.",
  ],
  [
    MessageCircle,
    "Search",
    "Ask across meetings",
    "Find the call where a deadline changed. Ask a follow-up and open the cited passage in your personal library.",
  ],
  [
    ShieldCheck,
    "Sharing",
    "Share the right version",
    "Check speaker labels and preview your export. Private writing stays out of ordinary sharing by default.",
  ],
  [
    Mic,
    "Dictation",
    "Write anywhere by voice",
    "Hold a shortcut to dictate into your active app. Save names, phrases and replacements in your dictionary.",
  ],
] as const;

function Miniature({ index }: { index: number }) {
  const [day, setDay] = useState("16");
  const [active, toggle] = useState(false);
  const [person, select] = useState(0);
  const operation = (begin: string, end: string) => (
    <button className="text-link" onClick={() => toggle(!active)}>
      {active ? end : begin}
      <ArrowRight size={16} />
    </button>
  );
  const p = passages[person];
  switch (index) {
    case 0:
      return (
        <>
          <SampleWeek day={day} setDay={setDay} />
          {day === "16" ? (
            <a className="text-link" href="#meeting">
              Open meeting notes <ArrowRight size={16} />
            </a>
          ) : (
            <button className="text-link" onClick={() => setDay("16")}>
              Find next meeting <ArrowRight size={16} />
            </button>
          )}
        </>
      );
    case 1:
      return (
        <>
          <div className="mini-cast">
            {passages.map(({ who }, i) => (
              <button
                key={who}
                aria-pressed={person === i}
                onClick={() => select(i)}
              >
                <Face
                  name={who}
                  size={58}
                  state={person === i ? "speaking" : "listening"}
                  gesture="nod"
                />
                {who}
              </button>
            ))}
          </div>
          <blockquote key={person}>“{p.text}”</blockquote>
        </>
      );
    case 2:
      return (
        <>
          <div className="slide-sample" data-read={active}>
            <small>Shared window · Release plan</small>
            <strong>
              Launch <span>Monday</span>
            </strong>
            <i />
          </div>
          {active && <p>Monday · Found in the shared presentation</p>}
          {operation("Read the date", "Replay screen example")}
        </>
      );
    case 3:
      return (
        <>
          <strong>Why did the launch move?</strong>
          <p>Two more days for testing.</p>
          {active && <blockquote>“{passages[0].text}”</blockquote>}
          {operation("Check Mira’s answer · 04:18", "Close source")}
        </>
      );
    case 4:
      return (
        <>
          <div className="mini-letter">
            <small>{active ? "Share preview" : "My notebook"}</small>
            <p>Sam will send the plan by Thursday.</p>
            {active ? (
              <strong>
                <Check size={16} /> Private note excluded
              </strong>
            ) : (
              <span>Just for me · Ask about staffing</span>
            )}
          </div>
          {operation("Preview shared notes", "Back to my notebook")}
        </>
      );
    case 5:
      return (
        <>
          <div className="dictation">
            <Face
              name="Sam"
              size={65}
              state={active ? "listening" : "speaking"}
            />
            <blockquote>“Please send the plan to Silk Scribe.”</blockquote>
          </div>
          <p>Dictionary · Silk Scribe → SilkScribe</p>
          {active && (
            <p>
              Please send the plan to <mark>SilkScribe</mark>.
            </p>
          )}
          {operation("Apply sample replacement", "Reset sentence")}
        </>
      );
  }
}
export function Examples() {
  const [index, select] = useState(0);
  const [, , title, description] = features[index];
  return (
    <section className="section wrap" id="how-it-works">
      <div className="label">Your personal meeting library</div>
      <h2>
        A notebook for the <em>whole conversation.</em>
      </h2>
      <div className="sampler">
        <div role="group" aria-label="Explore features" className="tools">
          {features.map(([Icon, label], i) => (
            <button
              key={label}
              onClick={() => select(i)}
              aria-pressed={index === i}
            >
              <Icon size={19} />
              {label}
            </button>
          ))}
        </div>
        <div className="feature-copy" aria-live="polite">
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <div className="try-paper" key={index}>
          <small>Interactive example · {index + 1} / 6</small>
          <Miniature index={index} />
        </div>
      </div>
    </section>
  );
}

export function LocalDiagram() {
  const [network, set] = useState(false);
  return (
    <div className="boundary">
      <div className="mac-map" aria-hidden="true" data-network={network}>
        <div className="display">
          <FileText size={26} />
          <LockKeyhole size={18} />
        </div>
        <span />
        <Cloud size={40} />
      </div>
      <div role="group" aria-label="Privacy details">
        <button onClick={() => set(false)} aria-pressed={!network}>
          On this Mac
        </button>
        <button onClick={() => set(true)} aria-pressed={network}>
          Uses the network
        </button>
      </div>
      <p aria-live="polite">
        {network
          ? "Model downloads, connected calendars and update checks use the network. Optional cloud cleanup can send dictation text and permitted context to your provider."
          : "Download the models you need once. Then transcribe, separate speakers, write notes and ask questions offline. Your meeting library lives on your Mac."}
      </p>
    </div>
  );
}

const appScreens = [
  {
    id: "welcome",
    label: "Welcome",
    alt: "Start a private note, try voice typing or explore a sample meeting.",
  },
  {
    id: "home",
    label: "Home",
    alt: "Today’s agenda with a team standup and a design review.",
  },
  {
    id: "setup",
    label: "Setup",
    alt: "Voice setup showing microphone access, Accessibility, the voice model and shortcut.",
  },
  {
    id: "voice",
    label: "Voice",
    alt: "Practice holding fn to dictate a line into an editable postcard.",
  },
  {
    id: "record",
    label: "Recording",
    alt: "Choose mic only or include computer audio beside a private note.",
  },
  {
    id: "find",
    label: "Search",
    alt: "Search across recent notes and upcoming meetings.",
  },
] as const;

export function DesktopPreview({ compact = false }: { compact?: boolean }) {
  const [dark, setDark] = useState(false);
  const [screen, setScreen] = useState<(typeof appScreens)[number]>(
    compact ? appScreens[0] : appScreens[1],
  );
  const [zoom, enlarge] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => dialog.current?.showModal();
  const preview = (
    <img
      src={`./${screen.id}-${dark ? "dark" : "light"}.png`}
      alt={screen.alt}
      width="1160"
      height="740"
      loading="lazy"
    />
  );
  const controls = (
    <div className="preview-choices">
      <div className="preview-screens" role="group" aria-label="Sample screen">
        {appScreens.map((item) => (
          <button
            key={item.id}
            aria-pressed={screen.id === item.id}
            onClick={() => setScreen(item)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Preview appearance">
        <button aria-pressed={!dark} onClick={() => setDark(false)}>
          <Sun size={15} /> Light
        </button>
        <button aria-pressed={dark} onClick={() => setDark(true)}>
          <Moon size={15} /> Dark
        </button>
      </div>
    </div>
  );
  return (
    <>
      {compact ? (
        <button className="peek" onClick={open}>
          {preview}Preview app <Maximize2 size={14} />
        </button>
      ) : (
        <figure className="desktop-preview">
          <button
            className="enlarge"
            aria-label="Expand app preview"
            onClick={open}
          >
            {preview}
            <Maximize2 size={19} />
          </button>
          <figcaption>{controls}</figcaption>
        </figure>
      )}
      <dialog
        aria-label="SilkScribe app preview"
        ref={dialog}
        onClose={() => enlarge(false)}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="viewer">
          <div className="viewer-bar">
            <strong>SilkScribe · {screen.label}</strong>
            <button
              aria-label="Close preview"
              onClick={() => dialog.current?.close()}
            >
              <X size={22} />
            </button>
          </div>
          <div className="pan">
            <button
              data-zoom={zoom}
              onClick={() => enlarge(!zoom)}
              aria-label={zoom ? "Fit preview" : "Zoom preview"}
            >
              {preview}
            </button>
          </div>
          {controls}
        </div>
      </dialog>
    </>
  );
}
