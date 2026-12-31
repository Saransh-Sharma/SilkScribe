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
    "Before the call",
    "Pick a meeting and jot down the one thing you want to ask.",
  ],
  [
    AudioLines,
    "Capture",
    "Leave the typing to your Mac",
    "Record your mic or include the call audio. No bot joins the meeting.",
  ],
  [
    ScanText,
    "Screen",
    "Which date was on that slide?",
    "Choose a call window. SilkScribe reads shared text on your Mac, then discards the frames.",
  ],
  [
    MessageCircle,
    "Search",
    "Find the moment it changed",
    "Ask a question across meetings. Open the timestamp to check the answer.",
  ],
  [
    ShieldCheck,
    "Sharing",
    "Keep the margin notes private",
    "Preview what you’ll share. Your private notes stay out by default.",
  ],
  [
    Mic,
    "Dictation",
    "Get the spelling right",
    "Add a name yourself or turn on suggestions. After you correct it in two passages, you can approve it for future dictation.",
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
          <p>Suggested after 2 corrections · Silk Scribe → SilkScribe</p>
          <p aria-live="polite">
            Next dictation · I’ll open{" "}
            {active ? <mark>SilkScribe</mark> : "Silk Scribe"} for the meeting.
          </p>
          {operation("Approve sample spelling", "Reset spelling example")}
        </>
      );
  }
}
export function Examples() {
  const [index, select] = useState(0);
  const [, , title, description] = features[index];
  return (
    <section className="section wrap" id="how-it-works">
      <h2>
        A day with <em>SilkScribe.</em>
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
          <small>Example {index + 1} / 6</small>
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
          ? "Downloads, calendar sync and updates go online. If you turn on cloud cleanup, your provider can receive dictated text and the context you allow."
          : "Recordings and notes live on your Mac. Once you’ve downloaded the models, you can transcribe and ask questions offline."}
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
  const [opened, setOpened] = useState(false);
  const open = () => {
    setOpened(true);
    dialog.current?.showModal();
  };
  const image = `${screen.id}-${dark ? "dark" : "light"}`;
  const preview = (
    <img
      src={`./${image}.png`}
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
          <img
            src={`./peek/${image}.webp`}
            alt=""
            width="174"
            height="111"
            loading="lazy"
          />
          Preview app <Maximize2 size={14} />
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
              {opened && preview}
            </button>
          </div>
          {controls}
        </div>
      </dialog>
    </>
  );
}
