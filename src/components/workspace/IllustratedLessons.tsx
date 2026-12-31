import {
  useState,
  useEffect,
  useRef,
  type CSSProperties,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { type Gesture, type State } from "botijo-site/react";
import { Portrait } from "../field/Portrait";
import { useMovement } from "../field/movement";
import { useSettingsStore } from "@/stores/settingsStore";
import { useOsType } from "@/hooks/useOsType";
import { formatKeyCombination } from "@/lib/utils/keyboard";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import "./illustrations.css";
import "./voiceStationery.css";
import {
  Users,
  Slack,
  Play,
  Pause,
  RotateCcw,
  ArrowRight,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CornerDownRight,
  VolumeX,
  Check,
  ChevronRight,
  CalendarDays,
  AudioLines,
  Mic,
  Radio,
  PenLine,
  FileAudio,
} from "lucide-react";
import "./welcome.css";
const speech = [
  ["Mira", "Can we send the launch draft on Friday?", "0:00"],
  ["Devin", "Legal reviews it Friday. I’ll check with them.", "0:05"],
  ["Mira", "Let’s go with Monday. I’ll send the draft.", "0:10"],
];
const topics = [
  {
    category: "Decision",
    question: "What did we decide?",
    answer: "Send the draft on Monday.",
    detail:
      "Mira suggested Friday, then chose Monday after Devin raised the review.",
    sources: [2],
  },
  {
    category: "Insight",
    question: "Why did the date change?",
    answer: "Legal reviews it on Friday.",
    detail:
      "Monday likely gives Legal time to review the draft. Neither speaker promised approval.",
    sources: [1, 2],
  },
  {
    category: "Action items",
    question: "Who’s doing what?",
    answer: "Devin checks. Mira sends.",
    detail: "Choose a task to see the exact words.",
    sources: [1, 2],
  },
  {
    category: "Open question",
    question: "Did Legal approve it?",
    answer: "Approval is still unconfirmed.",
    detail: "Devin offered to check with Legal. Nobody reported a result.",
    sources: [1],
  },
];

const roles = ["Your guide", "Mira", "Devin"];
const lessons = ["Voice typing", "Transcription", "Meeting notes", "Calendar"];
const tasks = [
  "",
  "Check with Legal about Friday’s review.",
  "Send the launch draft on Monday.",
];

type Signal = (actor: number, gesture: Gesture) => void;
function Cast({
  who = 0,
  size = 98,
  pose = "idle",
  reaction,
}: {
  who?: number;
  size?: number;
  pose?: State;
  reaction?: { gesture: Gesture; dance?: boolean };
}) {
  return (
    <Portrait
      mine={who === 0}
      identity={roles[who]}
      size={size}
      preview={who - 1}
      pose={pose}
      speaking={pose === "speaking"}
      reaction={reaction}
    />
  );
}
function Scene() {
  return (
    <div className="land" aria-hidden="true">
      <div className="terrain" />
      <div className="sun" />
      <svg className="swallows" viewBox="0 0 150 62">
        {[0, 1, 2].map((i) => (
          <path
            key={i}
            transform={
              [
                "translate(9 30) scale(.76)",
                "translate(49 12)",
                "translate(94 19) scale(.58)",
              ][i]
            }
            d="M0 4 Q13 0 21 9 Q29 1 43 6 Q26 4 21 13 Q17 5 0 4"
            fill="#364d51"
          />
        ))}
      </svg>
      <div className="petals one" />
      <div className="petals two" />
    </div>
  );
}
export function Postmark() {
  return (
    <svg className="mark" viewBox="0 0 132 89" fill="none" aria-hidden="true">
      <g transform="rotate(-12 83 43)" stroke="currentColor">
        <circle cx="84" cy="43" r="38" />
        <circle cx="84" cy="43" r="33" />
        <path id="arc" stroke="none" d="M56 46 A28 28 0 0 1 112 45" />
        <text
          fontSize="8"
          letterSpacing="2.2"
          stroke="none"
          fill="currentColor"
        >
          <textPath href="#arc" textLength="80" startOffset="5">
            {"SILKSCRIBE"}
          </textPath>
        </text>
        <path d="M58 49h53M64 54h41M68 65l10-7 7 6 5-4 8 6" />
        <text
          x="84"
          y="44"
          fontSize="13"
          textAnchor="middle"
          stroke="none"
          fill="currentColor"
        >
          {"Nº 01"}
        </text>
      </g>
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          transform={"translate(0 " + i * 5 + ")"}
          d="M0 34q11 -6 24 -1t28 -1"
          stroke="currentColor"
        />
      ))}
    </svg>
  );
}
function Voice({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={"equal " + (on ? "on" : "")}>
      {[6, 14, 19, 10, 17, 8, 4].map((h, i) => (
        <i key={i} style={{ height: h, animationDelay: -i * 0.13 + "s" }} />
      ))}
    </span>
  );
}
const clips = (t: TFunction) => [
  {
    name: "Voice typing",
    length: 8100,
    phrases: [
      t("a1Voice.demoStart", "Put the cursor in a reply."),
      t("a1Voice.demoTry", "Try the sample key."),
      t("a1Voice.demoEnd", "Check the reply."),
    ],
    captions: [
      "This reply stays unsent.",
      "“Monday works for me.”",
      "Edit the text before sending.",
    ],
  },
  {
    name: "Transcription",
    length: 9900,
    phrases: [
      "Start with a recording.",
      "Follow each voice.",
      "Find the line you need.",
    ],
    captions: [
      "A saved file needs no microphone.",
      "The speaker changes as the words appear.",
      "Select a line to jump to its speaker.",
    ],
  },
  null,
  {
    name: "Calendar",
    length: 7500,
    phrases: [
      "A meeting is coming up.",
      "Join from the reminder.",
      "Your call and transcript.",
    ],
    captions: [],
  },
];
const sequence = [2, 0, 1, 3];
function Lesson({
  id,
  signal,
  complete,
  quiet,
  shortcut,
  toggleMode,
}: {
  id: number;
  signal: Signal;
  complete: (id: number) => void;
  quiet: boolean;
  shortcut: string;
  toggleMode: boolean;
}) {
  const { t: translate } = useTranslation();
  const clip = clips(translate)[id]!;
  const [elapsed, clock] = useState(0),
    [running, run] = useState(!quiet),
    [chosen, highlight] = useState(-1),
    [joined, join] = useState(false),
    [trying, tryIt] = useState(false),
    [holding, hold] = useState(false);
  const position = elapsed / clip.length;
  const done = position >= 1;
  const part = Math.min(2, Math.floor(position * 3));
  const slice = Math.min(1, position * 3 - part);
  const turns =
    chosen >= 0
      ? chosen
      : part === 0
        ? 0
        : part === 1
          ? Math.floor(slice * 2)
          : 2;
  const at = useRef<HTMLButtonElement>(null);
  const waiting = id === 3 && part === 1;
  useEffect(() => {
    if (!running || done || waiting) {
      if (waiting) run(false);
      return;
    }
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now(),
        delta = now - last;
      last = now;
      if (!document.hidden)
        clock((t) =>
          Math.min(t + delta, id === 3 ? clip.length / 3 : clip.length),
        );
    }, 70);
    return () => clearInterval(timer);
  }, [running, done, waiting]);
  useEffect(() => {
    signal(0, done ? "cheer" : (["nod", "stretch", "hop"] as const)[part]);
    if (done) {
      run(false);
      complete(id);
    }
  }, [part, done]);
  function seek(n: number, go = true) {
    highlight(-1);
    join(false);
    hold(false);
    tryIt(false);
    clock((clip.length * n) / 3);
    run(go);
  }
  const userTime = (i: number) => {
    highlight(i);
    run(false);
    signal(0, "nod");
  };
  const voiceMessage = "Monday works for me.";
  const prompt = toggleMode
    ? translate("a1Voice.tapDemo", "Tap the sample key twice.")
    : translate("a1Voice.holdDemo", "Hold the sample key.");
  const stepText =
    trying || (id === 0 && part === 1) ? prompt : clip.phrases[part];
  function begin() {
    seek(1, false);
    hold(true);
    signal(0, "stretch");
  }
  function end() {
    hold(false);
    clock(clip.length);
    run(false);
    tryIt(false);
    signal(0, "cheer");
  }
  const voice = (
    <div className="voiceClip">
      <div className="replyTo">
        <Cast who={1} size={35} pose="happy" />
        <b>{translate("postcard.replyTo")}</b>
        <small>{translate("postcard.draft")}</small>
      </div>
      <div className="typing">
        {part === 2 && !trying ? (
          voiceMessage.slice(
            0,
            Math.min(
              voiceMessage.length,
              Math.ceil(slice * voiceMessage.length * 3.2),
            ),
          )
        ) : (
          <span>{translate("postcard.replyHere")}</span>
        )}
        <i />
      </div>
      <div className="holdDemo">
        <button
          ref={at}
          aria-label={translate("a1Voice.demoKey", "Sample key {{key}}", {
            key: shortcut,
          })}
          className={(part === 1 && !trying) || holding ? "key pressed" : "key"}
          onPointerDown={(e) => {
            if (toggleMode || !e.isPrimary || e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            begin();
          }}
          onPointerUp={
            toggleMode
              ? undefined
              : (e) => {
                  if (e.isPrimary && holding) end();
                }
          }
          onPointerCancel={() => {
            seek(0, false);
          }}
          onBlur={() => {
            if (holding) seek(0, false);
          }}
          onKeyDown={(e) => {
            if (
              !toggleMode &&
              ["Enter", "Space"].includes(e.code) &&
              !e.repeat
            ) {
              e.preventDefault();
              begin();
            }
          }}
          onKeyUp={(e) => {
            if (!toggleMode && ["Space", "Enter"].includes(e.code)) {
              e.preventDefault();
              end();
            }
          }}
          onClick={(e) => {
            if (toggleMode) {
              if (holding) end();
              else begin();
            } else if (!e.detail) end();
          }}
        >
          {shortcut}
        </button>
        {(part === 1 && !trying) || holding ? (
          <>
            <Voice on={running || holding} />
            {translate("postcard.listening")}
          </>
        ) : done ? (
          <button
            onClick={() => {
              seek(0, false);
              tryIt(true);
              at.current?.focus();
            }}
          >
            {translate("a1Voice.trySample", "Try it yourself")}
          </button>
        ) : (
          <span>
            {part === 0 ? prompt : translate("a1Voice.inserted", "Inserted")}
          </span>
        )}
      </div>
    </div>
  );
  const trans = (
    <div className="transClip">
      {part === 0 ? (
        <div className="waveIntro">
          <div>
            <AudioLines />
            {"Launch check-in.m4a"}
            <small>{"0:15"}</small>
          </div>
          <div className="bars">
            {Array.from({ length: 66 }, (_, i) => (
              <i
                key={i}
                style={{
                  height:
                    5 +
                    Math.abs(Math.sin(i * 0.85) * Math.cos(i * 0.22)) * 39 +
                    "px",
                  opacity: i / 66 < slice ? 1 : 0.25,
                }}
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="transRows">
          {speech.map(([name, w, ts], i) => (
            <button
              key={i}
              disabled={part === 1 && i > Math.floor(slice * 2)}
              onClick={() => userTime(i)}
              aria-pressed={turns === i}
            >
              <Cast
                who={1 + (i % 2)}
                pose={turns === i && running ? "speaking" : "idle"}
                size={34}
              />
              <span>
                <b>
                  {name} · {ts}
                </b>
                {i <= Math.max(part === 2 ? 2 : Math.floor(slice * 2), turns)
                  ? w
                  : "…"}
              </span>
              {i === turns && <Voice on={running} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const [provider, switchApp] = useState("Teams");
  const [sample, setSample] = useState(false);
  const room = joined && part === 2;
  function enter() {
    join(true);
    clock(clip.length);
    run(false);
    signal(0, "cheer");
    setSample(false);
  }
  function showAlert(app: string) {
    switchApp(app);
    seek(1, false);
    signal(0, "nod");
    setSample(false);
  }
  const logo = (
    <span className={"videoApp " + provider} aria-hidden="true">
      {provider === "Teams" ? (
        <>
          <Users />
          <b>{"T"}</b>
        </>
      ) : (
        <Slack />
      )}
    </span>
  );
  const silk = <span className="silkIcon" aria-hidden="true" />;
  const calendar = (
    <div className="calendarClip">
      {!room && part === 0 ? (
        <div className="dateView">
          <div className="week">
            {["Fri", "Sat", "Sun", "Mon", "Tue"].map((day, i) => (
              <div key={day} className={i === 3 ? "monday" : ""}>
                {day}
                <b>{13 + i}</b>
              </div>
            ))}
          </div>
          <button className="event" onClick={() => showAlert(provider)}>
            <CalendarDays />
            {translate("postcard.review")}
            <ChevronRight />
          </button>
        </div>
      ) : !room ? (
        <div className="reminderDemo">
          <div className="macNotice">
            {silk}
            <div className="noticeCopy">
              <strong>
                {provider === "Teams" ? "Launch review" : "#launch · Slack"}
              </strong>
              <span>{"10:00 – 10:30 AM"}</span>
            </div>
            <button className="directJoin" key={provider} onClick={enter}>
              {logo}
              {provider === "Teams" ? "Join Teams" : "Join huddle"}
              <ArrowUpRight />
            </button>
          </div>
          <div
            className="providers"
            role="group"
            aria-label="Sample meeting link"
          >
            {["Teams", "Slack"].map((app) => (
              <button
                key={app}
                aria-pressed={app === provider}
                onClick={() => showAlert(app)}
              >
                {app}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="duet">
          <div className="roomPair" aria-live="polite">
            <div className={"callWindow " + provider}>
              <b>
                {logo}
                {provider === "Slack" ? "Slack huddle" : provider}
              </b>
              <div className="guestFaces">
                <Cast who={1} size={49} pose={sample ? "speaking" : "happy"} />
                <Cast who={2} size={49} pose="listening" />
              </div>
              <small>{"Mira & Devin"}</small>
            </div>
            <div className="scribeWindow">
              <b>
                {silk}
                {"SilkScribe"}
              </b>
              <div className="sampleLine">
                {sample ? (
                  <>
                    <Voice on />
                    <span>{"“Let’s go with Monday.”"}</span>
                  </>
                ) : (
                  <>
                    <AudioLines />
                    <span>{translate("postcard.transcript")}</span>
                  </>
                )}
              </div>
              <button
                onClick={() => {
                  setSample(!sample);
                  signal(0, "nod");
                }}
              >
                {sample ? <Pause /> : <Play />}
                {sample ? "Stop sample" : "Start sample"}
              </button>
            </div>
          </div>
          <button
            className="againNotice"
            onClick={() => showAlert(provider === "Teams" ? "Slack" : "Teams")}
          >
            <RotateCcw />
            {translate("postcard.tryOther", {
              provider: provider === "Teams" ? "Slack" : "Teams",
            })}
          </button>
        </div>
      )}
    </div>
  );
  return (
    <div className="short">
      <div className="kicker">
        {clip.name} {translate("postcard.silent")}
      </div>
      <h1 key={stepText}>{stepText}</h1>
      {id !== 3 && (
        <p aria-live="polite">
          {trying
            ? translate("a1Voice.silent", "The sample leaves your mic off.")
            : clip.captions[part]}
        </p>
      )}
      <div className="performance">
        {id === 0 ? voice : id === 1 ? trans : calendar}
      </div>
      <div className="player">
        <button
          aria-label={
            waiting
              ? "Replay lesson"
              : done
                ? "Replay lesson"
                : running
                  ? "Pause lesson"
                  : "Play lesson"
          }
          onClick={() => {
            if (done || trying || waiting || holding) seek(0);
            else {
              highlight(-1);
              run((v) => !v);
            }
          }}
        >
          {done || waiting ? <RotateCcw /> : running ? <Pause /> : <Play />}
        </button>
        <div className="seek">
          {clip.phrases.map((p, i) => (
            <button
              key={i}
              aria-label={p}
              style={
                {
                  "--played":
                    Math.max(0, Math.min(100, (position * 3 - i) * 100)) + "%",
                } as CSSProperties
              }
              onClick={() => (id === 3 && i === 2 ? enter() : seek(i))}
            />
          ))}
        </div>
        <time>
          {part + 1}
          {"/ 3"}
        </time>
      </div>
    </div>
  );
}

export type LessonStart = "meeting" | "guide" | "postcard" | "sample";
interface Props {
  start: LessonStart;
  finish: () => void;
  back: () => void;
  words?: string;
  write?: (text: string) => void;
  celebrate?: boolean;
  cardActions?: ReactNode;
  saving?: boolean;
  caret?: MutableRefObject<{ start: number; end: number } | null>;
}
export function IllustratedLessons({
  start,
  finish,
  back: leave,
  words = "",
  write,
  celebrate = false,
  cardActions,
  saving = false,
  caret,
}: Props) {
  const { t: translate } = useTranslation();
  const desc = [
    translate("a1Voice.demoReply", "Write a sample reply."),
    "Find the speaker in a recording.",
    "Ask about a decision.",
    "Join a Teams call or Slack huddle.",
  ];
  const os = useOsType();
  const binding = useSettingsStore((state) =>
    state.settings?.bindings?.transcribe?.current_binding?.trim(),
  );
  const shortcut = binding
    ? formatKeyCombination(binding, os)
    : translate("a1Voice.sampleKey", "Sample key");
  const toggleMode = useSettingsStore(
    (state) => state.settings?.push_to_talk === false,
  );
  const host = useRef<HTMLDivElement>(null);
  const moving = useMovement(host);
  const paused = useSettingsStore((s) => s.settings?.field_profile?.paused);
  const quiet =
    !!paused || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [s, step] = useState(
    start === "meeting" ? 1 : start === "guide" ? 3 : 0,
  );
  const [q, ask] = useState(-1),
    [source, cite] = useState(-1),
    [t, time] = useState(0),
    [run, play] = useState(start === "meeting");
  const [visited, visit] = useState<number[]>([]),
    [lesson, select] = useState(-1);
  const [skipped, skip] = useState<number[]>([]),
    [completed, complete] = useState<number[]>([]);
  const [reactions, setReactions] = useState<
    Record<number, { gesture: Gesture; dance?: boolean }>
  >({});
  const record = (id: number) =>
    complete((prev) => (prev.includes(id) ? prev : [...prev, id]));
  const react: Signal = (n, g) =>
    setReactions((prev) => ({ ...prev, [n]: { gesture: g } }));
  const previous = useRef(0);
  const celebrateOnce = useRef(celebrate);
  useEffect(() => {
    host.current?.closest(".ws-main")?.scrollTo(0, 0);
    host.current?.scrollTo(0, 0);
    if (s !== 2) host.current?.focus({ preventScroll: true });
  }, [s, q, lesson]);
  useEffect(() => {
    if (s !== 0 || !celebrateOnce.current) return;
    const timer = window.setTimeout(() => {
      celebrateOnce.current = false;
      setReactions({ 0: { gesture: "cheer", dance: true } });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [s]);
  function change(n: number) {
    setReactions({});
    if (s === 0) celebrateOnce.current = false;
    if (n === 3 && s !== 3) previous.current = s;
    if (n === 1) {
      time(0);
      play(true);
    } else if (n !== 3) play(false);
    if (n === 2 && s !== 3) {
      ask(-1);
      cite(-1);
    }
    step(n);
    select(-1);
  }
  useEffect(() => {
    if (!run || s !== 1) return;
    let last = performance.now();
    let id = setInterval(() => {
      let now = performance.now(),
        delta = now - last;
      last = now;
      if (!document.hidden) time((x) => Math.min(15000, x + delta));
    }, 85);
    return () => clearInterval(id);
  }, [run, s]);
  useEffect(() => {
    if (s === 1 && t >= 15000) {
      record(2);
      change(2);
    }
  }, [t, s]);
  const turn = Math.min(2, Math.floor(t / 5000)),
    speaker = 1 + (turn % 2),
    ans = topics[q];
  useEffect(() => {
    if (s === 1) react(3 - speaker, "nod");
  }, [turn, s]);
  function seek(i: number) {
    time(5000 * i);
    play(true);
  }
  function question(i: number) {
    record(2);
    ask(i);
    cite(-1);
    visit((a) => (a.includes(i) ? a : [...a, i]));
    react(0, i === 3 ? "shake" : "nod");
  }
  function proof(i: number) {
    cite(source === i ? -1 : i);
    react((i % 2) + 1, "hop");
  }

  function back() {
    setReactions({});
    if (s === 2 && q >= 0) {
      cite(-1);
      ask(-1);
    } else if (s === 3 && lesson >= 0) select(-1);
    else if (s === 3 && previous.current) {
      step(previous.current);
    } else if (s !== 3 && start === "guide") {
      previous.current = 0;
      step(3);
      select(-1);
      play(false);
    } else if (s !== 0 && (start === "postcard" || start === "sample"))
      change(0);
    else leave();
  }
  const lastAsked = useRef(-1);
  useEffect(() => {
    if (s !== 2) return;
    if (q >= 0)
      host.current
        ?.querySelector<HTMLElement>(".askedLine")
        ?.focus({ preventScroll: true });
    else
      host.current
        ?.querySelectorAll<HTMLButtonElement>(".questions button")
        [Math.max(0, lastAsked.current)]?.focus({ preventScroll: true });
    lastAsked.current = q;
  }, [q, s]);
  const face = (n: number, size: number, pose: State) => (
    <Cast who={n} size={size} reaction={reactions[n]} pose={pose} />
  );
  const personalCard = s === 0 && start === "postcard";
  const cast = s === 1 ? [1, 2] : s === 3 || personalCard ? [0] : [1, 0, 2];
  const actors = (
    <div key={s} className="actors">
      {cast.map((n) => {
        const endorser = source >= 0 ? source : (ans?.sources[0] ?? 0);
        const active =
          s === 1
            ? n === speaker
            : s === 2 && q >= 0
              ? n === (endorser % 2) + 1
              : n === 0;
        const talking = s === 1 && active && run;
        return (
          <button
            key={n}
            className={"person who" + n + (active ? " active" : "")}
            onClick={() => {
              react(n, "hop");
              if (s === 1) seek(n === 2 ? 1 : turn === 1 ? 2 : 0);
              else if (s === 0 && n) change(1);
              else if (n === 0 && s === 0) change(3);
              else react(n, "spin");
            }}
            onPointerEnter={() => react(n, "wink")}
            aria-label={
              s === 1
                ? "Play " + roles[n]
                : n === 0 && s === 0
                  ? "Open illustrated lessons"
                  : roles[n]
            }
          >
            <span className="figure">
              {face(
                n,
                personalCard ? 90 : 160,
                talking
                  ? "speaking"
                  : s === 1 && !active
                    ? "listening"
                    : s === 0 && n === 0
                      ? "idle"
                      : s === 2 && q === 3 && n === 0
                        ? "thinking"
                        : n
                          ? "happy"
                          : "idle",
              )}
            </span>
            {n > 0 && (
              <span className="who">
                {roles[n]}
                {talking && <Voice on />}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const invitation = (
    <div className="invitation">
      {start === "sample" ? (
        <>
          <div className="kicker">
            {translate("a1Voice.sampleCard", "Sample postcard")}
          </div>
          <h1>{translate("postcard.words")}</h1>
          <div className="address">
            <h2>{translate("postcard.meet")}</h2>
            <p>{translate("postcard.deadline")}</p>
          </div>
        </>
      ) : (
        <>
          <h1>
            {celebrate
              ? translate("postcard.first")
              : translate("postcard.card")}
          </h1>
          <div className="a1-letter">
            <textarea
              className="own"
              aria-label={translate("a1Voice.cardLabel", "Your postcard")}
              dir="auto"
              rows={2}
              readOnly={saving}
              value={words}
              placeholder={translate("a1Voice.cardPrompt", "Add a line…")}
              onSelect={(event) => {
                const field = event.currentTarget;
                if (caret)
                  caret.current = {
                    start: field.selectionStart,
                    end: field.selectionEnd,
                  };
              }}
              onChange={(e) => write?.(e.target.value)}
            />
            <div className="a1-postmark" aria-hidden="true">
              <span />
              <Postmark />
            </div>
          </div>
          {cardActions}
        </>
      )}
      <div className="choices a1-guide-links">
        <button
          className={start === "sample" ? "primary" : "link"}
          onClick={() => change(1)}
        >
          <Play />
          {translate("postcard.watch")}
        </button>
        <button className="link" onClick={() => change(3)}>
          <BookOpen />
          {translate("postcard.guide")}
        </button>
      </div>
    </div>
  );
  const controls = (
    <div className="player">
      <button
        aria-label={run ? "Pause" : "Play"}
        onClick={() => play((x) => !x)}
      >
        {run ? <Pause /> : <Play />}
      </button>
      <div className="seek">
        {speech.map(([name, , stamp], i) => (
          <button
            key={i}
            aria-label={"Jump to " + name + " at " + stamp}
            style={
              {
                "--played":
                  Math.min(100, Math.max(0, (t - i * 5000) / 50)) + "%",
              } as CSSProperties
            }
            onClick={() => seek(i)}
          />
        ))}
      </div>
      <time>
        {"0:"}
        {String(Math.floor(t / 1000)).padStart(2, "0")}
        {"/ 0:15"}
      </time>
    </div>
  );
  const meeting = (
    <div className="meeting">
      <div className="kicker">
        <VolumeX />
        {translate("postcard.checkIn")}
      </div>
      <blockquote key={turn} aria-live="polite">
        <small className="sr">
          {roles[speaker]} {translate("postcard.says")}
        </small>
        “
        {speech[turn][1].split(" ").map((w, i, a) => (
          <span
            key={i}
            className={t % 5000 > (i * 3350) / a.length ? "lit" : ""}
          >
            {w + (i === a.length - 1 ? "" : " ")}
          </span>
        ))}
        ”
      </blockquote>
      {controls}
      <button className="link next" onClick={() => change(2)}>
        {translate("postcard.skip")}
        <ArrowRight />
      </button>
    </div>
  );
  const questions = (
    <div className="questions">
      {topics.map((topic, i) => (
        <button
          key={i}
          style={{ "--delay": i * 65 + "ms" } as CSSProperties}
          aria-label={topic.question}
          aria-pressed={visited.includes(i)}
          onClick={() => question(i)}
        >
          <small>{topic.category}</small>
          <span>{topic.question}</span>
          {visited.includes(i) ? <Check /> : <ArrowUpRight />}
        </button>
      ))}
    </div>
  );
  const exactWords = (i: number) => {
    const passage = speech[i][1];
    const phrase = ["", "Legal reviews it Friday.", "Monday."][i];
    const marked =
      q === 2
        ? i === 1
          ? "I’ll check with them."
          : "I’ll send the draft."
        : q === 3
          ? "I’ll check with them."
          : phrase;
    const [before, after] = passage.split(marked);
    return (
      <>
        “{before}
        <mark>{marked}</mark>
        {after}”
      </>
    );
  };
  const proofText = (i: number) => (
    <span key={i} className="proofgroup">
      <button
        className="citation"
        aria-expanded={source === i}
        onClick={() => proof(i)}
      >
        <Cast
          who={(i % 2) + 1}
          size={34}
          pose={source === i ? "happy" : "idle"}
        />
        <span>
          <b>
            {speech[i][0]} · {speech[i][2]}
          </b>
          {q === 2
            ? tasks[i]
            : source === i
              ? "Hide exact words"
              : "Show exact words"}
        </span>
        <CornerDownRight />
      </button>
      {source === i && (
        <span className="quote" role="status">
          {exactWords(i)}
        </span>
      )}
    </span>
  );
  const answer = q >= 0 && (
    <div className="answer" key={q}>
      <div tabIndex={-1} className="askedLine">
        <Cast size={32} pose="thinking" />
        {ans.question}
      </div>
      <div className="unfold" aria-live="polite">
        <h1>{ans.answer}</h1>
        <p>{ans.detail}</p>
      </div>
      <div className="citations">{ans.sources.map(proofText)}</div>
    </div>
  );
  function openLesson(i: number) {
    if (i === 2) {
      time(0);
      change(1);
      return;
    }
    if (s !== 3) change(3);
    select(i);
    react(0, "nod");
    host.current?.scrollTo(0, 0);
  }
  function onwards(current: number) {
    const order = sequence
      .slice(sequence.indexOf(current) + 1)
      .concat(sequence.slice(0, sequence.indexOf(current)));
    const next = order.find(
      (n) => !completed.includes(n) && !skipped.includes(n),
    );
    return (
      <div className="onward">
        {s === 2 && q >= 0 ? (
          <button
            className="link"
            onClick={() => {
              ask(-1);
              cite(-1);
              host.current?.scrollTo(0, 0);
            }}
          >
            <ArrowLeft />
            {translate("postcard.another")}
          </button>
        ) : s === 2 ? (
          <button className="link" onClick={() => change(1)}>
            <RotateCcw />
            {translate("postcard.replay")}
          </button>
        ) : (
          <button
            className="link"
            onClick={() => {
              select(-1);
              host.current?.scrollTo(0, 0);
            }}
          >
            <BookOpen />
            {translate("postcard.all")}
          </button>
        )}
        <button
          className="primary"
          onClick={() => {
            skip((prev) =>
              prev.includes(current) ? prev : [...prev, current],
            );
            if (next === undefined) finish();
            else openLesson(next);
          }}
        >
          {next === undefined ? "Open Home" : "Next · " + lessons[next]}{" "}
          <ArrowRight />
        </button>
        {next !== undefined && (
          <button className="link finish" onClick={finish}>
            {translate("postcard.finish")}
          </button>
        )}
      </div>
    );
  }
  const qa = (
    <div className="qa">
      {q < 0 ? (
        <>
          <div className="kicker">{translate("postcard.examples")}</div>
          <h1>{translate("postcard.ask")}</h1>
          {questions}
        </>
      ) : (
        answer
      )}
      {onwards(2)}
    </div>
  );
  const guide = (
    <div className="guide">
      {lesson < 0 ? (
        <>
          <div className="kicker">{translate("postcard.guide")}</div>
          <h1>{translate("postcard.choose")}</h1>
          <div className="lessons">
            {lessons.map((l, i) => (
              <button key={i} onClick={() => openLesson(i)}>
                <span className={"stamp stamp" + i}>
                  {i === 0 ? (
                    <AudioLines />
                  ) : i === 1 ? (
                    <Voice on />
                  ) : i === 2 ? (
                    <>
                      <Cast who={1} size={28} />
                      <Cast who={2} size={28} />
                    </>
                  ) : (
                    <CalendarDays />
                  )}
                </span>
                <span>
                  <b>{l}</b>
                  {desc[i]}
                </span>
                {completed.includes(i) ? <Check /> : <ChevronRight />}
              </button>
            ))}
          </div>
          <div className="choices">
            <button className="primary" onClick={finish}>
              {translate("postcard.home")}
              <ArrowRight />
            </button>
            {(start === "postcard" || start === "sample") && (
              <button className="link" onClick={() => change(0)}>
                {translate("postcard.card")}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <Lesson
            key={lesson}
            id={lesson}
            quiet={quiet}
            shortcut={shortcut}
            toggleMode={toggleMode}
            signal={react}
            complete={record}
          />
          {onwards(lesson)}
        </>
      )}
    </div>
  );

  return (
    <div
      ref={host}
      tabIndex={-1}
      className={
        "ss-story style0 voice-lessons page" +
        s +
        (personalCard ? " personal-card" : "") +
        (q >= 0 && s === 2 ? " showing" : "") +
        (s === 3 && lesson >= 0 ? " animLesson lesson" + lesson : "") +
        (!moving ? " still" : "")
      }
      onKeyDown={(e) => {
        if (e.target instanceof HTMLTextAreaElement || e.defaultPrevented)
          return;
        if (e.key === "Escape") {
          e.stopPropagation();
          back();
        }
        if (
          e.code === "Space" &&
          s === 1 &&
          !(e.target instanceof HTMLButtonElement)
        ) {
          e.preventDefault();
          play((x) => !x);
        }
      }}
    >
      <div className="storyBody">
        <header>
          <button onClick={back}>
            <ArrowLeft />
            {translate("postcard.back", "Back")}
          </button>
          {s < 2 && (
            <button onClick={finish}>
              {translate("postcard.home", "Open Home")}
              <ArrowRight />
            </button>
          )}
        </header>
        <div className="setting">
          <Scene />
          {s === 0 && start === "sample" && <Postmark />}
          {actors}
        </div>
        <section>{[invitation, meeting, qa, guide][s]}</section>
      </div>
    </div>
  );
}

export type WelcomeAction = "home" | "voice" | "import" | "note" | "record";
export type WelcomeSeed = { text: string; caret: number };
export function Welcome({
  onStart,
  initial,
}: {
  initial?: WelcomeSeed;
  onStart: (action: WelcomeAction, seed: WelcomeSeed) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [line, setLine] = useState(initial?.text ?? "");
  const [writing, setWriting] = useState(false);
  const caret = useRef(initial?.caret ?? 0);
  const [demo, show] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const [reaction, react] = useState<{ gesture: Gesture }>();
  const host = useRef<HTMLDivElement>(null);
  const moving = useMovement(host);
  const begin = async (action: WelcomeAction) => {
    if (busy) return;
    wait(true);
    fail(false);
    react({ gesture: "nod" });
    try {
      await onStart(action, { text: line, caret: caret.current });
    } catch {
      show(false);
      fail(true);
      react({ gesture: "shake" });
    } finally {
      wait(false);
    }
  };
  if (demo)
    return (
      <div style={{ height: "100dvh", overflow: "auto" }}>
        <IllustratedLessons
          start="meeting"
          back={() => show(false)}
          finish={() => void begin("home")}
        />
      </div>
    );
  return (
    <div className="a1-welcome-scroll">
      <div ref={host} className="a1-welcome" data-moving={moving}>
        <header>
          <strong>
            <AudioLines size={20} aria-hidden />
            {"SilkScribe"}
          </strong>
          <button disabled={busy} onClick={() => void begin("import")}>
            <FileAudio size={16} aria-hidden />
            {t("postcard.import", "Import audio")}
          </button>
          <button disabled={busy} onClick={() => void begin("home")}>
            {t("firstLight.home", "Open Home")}
            <ArrowUpRight size={16} aria-hidden />
          </button>
        </header>
        <main>
          <div className="welcomeAvatar" data-writing={writing}>
            <Portrait
              identity="self"
              size={82}
              mine
              interactive
              label={t("field.avatar")}
              pose={
                error
                  ? "confused"
                  : busy
                    ? "thinking"
                    : writing
                      ? "happy"
                      : "idle"
              }
              reaction={reaction}
              onClick={() => react({ gesture: "spin" })}
            />
          </div>
          <h1>{t("a1.welcome", "What’s on your mind?")}</h1>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy) void begin("note");
            }}
          >
            <PenLine size={18} strokeWidth={1.6} aria-hidden />
            <input
              type="text"
              dir="auto"
              autoComplete="off"
              disabled={busy}
              placeholder={t("a1.firstLine", "Start a private note…")}
              aria-label={t("a1.privateNote", "Private note")}
              value={line}
              onChange={(event) => {
                setLine(event.currentTarget.value);
                caret.current = event.currentTarget.selectionStart ?? 0;
              }}
              onSelect={(event) => {
                caret.current = event.currentTarget.selectionStart ?? 0;
              }}
              onFocus={() => setWriting(true)}
              onBlur={(event) => {
                caret.current =
                  event.currentTarget.selectionStart ?? caret.current;
                setWriting(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.nativeEvent.isComposing)
                  event.preventDefault();
              }}
            />
            <button
              disabled={busy}
              type="submit"
              aria-label={t("a1.continue", "Continue writing")}
            >
              <ArrowRight size={18} aria-hidden />
            </button>
          </form>
          <div className="welcome-choices">
            <button disabled={busy} onClick={() => void begin("voice")}>
              <Mic size={17} aria-hidden />
              {t("postcard.try", "Try voice typing")}
            </button>
            <button disabled={busy} onClick={() => void begin("record")}>
              <Radio size={17} aria-hidden />
              {t("capture.setup", "Set up recording")}
            </button>
          </div>
          {error && (
            <p role="alert">
              {t(
                "postcard.retry",
                "Couldn’t save setup. Try again or explore the sample.",
              )}
            </p>
          )}
        </main>
        <button
          className="welcome-sample"
          disabled={busy}
          onClick={() => show(true)}
        >
          <span aria-hidden className="welcome-guests">
            {["Mira", "Devin", "Sam"].map((name, i) => (
              <Portrait key={name} identity={name} preview={i} size={27} />
            ))}
          </span>
          {t("postcard.explore", "Explore a meeting")}
          <Play size={12} fill="currentColor" aria-hidden />
          <small aria-hidden>{t("a1.sampleTime", "15s")}</small>
        </button>
      </div>
    </div>
  );
}
