export const ids = [
  "A1",
  "A2",
  "A3",
  "B1",
  "B2",
  "B3",
  "C1",
  "C2",
  "C3",
] as const;
export type ID = (typeof ids)[number];
export const concepts = {
  A1: [
    "Field Notes",
    "Start a note on the first page. Pick it up on Home.",
    "An agenda, a voice postcard and an open page.",
    "Does the agenda get in the way of a first sentence?",
  ],
  A2: [
    "Native Mac",
    "Type a command or use a shortcut.",
    "Find a command, check its key, stay in the flow.",
    "Can a new user discover the keyboard path?",
  ],
  A3: [
    "Expressive Guide",
    "Pip walks you through your first sentence.",
    "Practice with a guide who steps back after success.",
    "Does the guide overstay its welcome?",
  ],
  B1: [
    "Daybook",
    "File calls and notes by date.",
    "Start from a date. Follow the thread into tomorrow.",
    "Can you find a decision without remembering the date?",
  ],
  B2: [
    "Conversation Notebook",
    "Start with the person you spoke to.",
    "Jump between a person, their words and their promises.",
    "Where does a solo or unnamed recording belong?",
  ],
  B3: [
    "Writing Desk",
    "Write on the first screen. Keep that page.",
    "Keep the cursor on the page as the meeting unfolds.",
    "How easy is it to switch between meetings?",
  ],
  C1: [
    "Invisible Assistant",
    "Dictate without leaving a draft.",
    "A small floating control appears inside your work.",
    "Where do you return for a longer review?",
  ],
  C2: [
    "Timeline",
    "Find a decision by scrubbing through a call.",
    "Scrub through the day to hear where a decision came from.",
    "Can you write an untimed idea without hunting?",
  ],
  C3: [
    "Intelligent Workspace",
    "Sort unanswered questions into Now and Later.",
    "Move from an open question to its evidence.",
    "Can you get started with an empty queue?",
  ],
} satisfies Record<ID, string[]>;
export const stages = {
  welcome: "First impression",
  setup: "Voice setup",
  practice: "Practice",
  postcard: "First sentence",
  dictate: "Daily dictation",
  home: "Everyday view",
  note: "Private note",
  prepared: "Ready to record",
  recording: "Live recording",
  call: "Floating controls",
  repair: "Recover audio",
  saved: "Saved for later",
  review: "Review transcript",
  sample: "Sample lesson",
  library: "Library",
  import: "Import",
  settings: "Settings",
  site: "Site & installation",
};
export type Step = keyof typeof stages;
export type Route =
  | "welcome"
  | "setup"
  | "dictate"
  | "home"
  | "note"
  | "review"
  | "library"
  | "import"
  | "sample"
  | "settings"
  | "site"
  | "call";
export type Capture =
  | "idle"
  | "starting"
  | "recording"
  | "paused"
  | "saving"
  | "error";
export type State = {
  route: Route;
  dark: boolean;
  quiet: boolean;
  online: boolean;
  mic: boolean;
  access: boolean;
  voiceModel: boolean;
  binding: string;
  handsFree: boolean;
  practice: string;
  message: string;
  voiceDone: boolean;
  gated: boolean;
  voiceRecovery?: string;
  recoveryField?: "setup" | "dictate" | "note";
  inlineVoice?: boolean;
  noteEnd?: number;
  conflict: boolean;
  practiced: boolean;
  voiceProgress: number;
  capture: Capture;
  source: "mic" | "both";
  personal?: boolean;
  returning?: boolean;
  noteCaret?: number;
  title: string;
  note: string;
  audio: boolean;
  trashed: boolean;
  pinned: boolean;
  folder: string;
  meetingModel: boolean;
  job: "none" | "pending" | "running" | "failed" | "ready";
  review?: any;
  reason: string;
  system: boolean;
  time: number;
  fault: "none" | "silent" | "device" | "write" | "stale" | "quiet";
  meetingDone: boolean;
  joined: boolean;
  screen: boolean;
  screenReady: boolean;
  calendar: boolean;
  day: number;
  sidebar: boolean;
  live: boolean;
  autoNotes: boolean;
  language: string;
  notice: string;
  reminders: boolean;
  downloaded: number;
  phase: "new" | "drag" | "installed";
  from?: Route;
  draft: string;
  [key: string]: any;
};
export type Context = {
  id: ID;
  s: State;
  set: (patch: Partial<State>) => void;
  go: (route: Route) => void;
};
export function start(step: Step): State {
  const ready = !["welcome", "setup", "site", "sample", "note"].includes(step);
  const review = ["review", "library"].includes(step);
  const recording = ["recording", "repair", "call"].includes(step);
  return {
    route:
      step === "call"
        ? "call"
        : recording || step === "prepared" || step === "saved"
          ? "note"
          : step === "practice" || step === "postcard"
            ? "setup"
            : (step as Route),
    dark: false,
    quiet: false,
    online: true,
    preview: true,
    mic: ready && step !== "import",
    access: ready && step !== "import",
    voiceModel: ready,
    binding: "fn",
    handsFree: false,
    practice: step === "postcard" ? "We’re moving the launch to Monday." : "",
    postcard: step === "postcard",
    message: "Hi Mira,\n\nThanks,\nAlex",
    voiceDone: ready && !["postcard", "practice"].includes(step),
    practiced: ready && step !== "practice",
    gated: false,
    voiceProgress: ready ? 100 : 0,
    conflict: false,
    capture: step === "repair" ? "error" : recording ? "recording" : "idle",
    source: ready ? "both" : "mic",
    title: "Launch review",
    note: ready ? "Check the new date with Mira." : "",
    audio: review || step === "saved",
    trashed: false,
    pinned: false,
    folder: "",
    meetingModel: ready,
    job: review ? "ready" : step === "saved" ? "pending" : "none",
    reason: step === "saved" ? "Saved for later" : "",
    system: ready,
    time: recording ? 42 : step === "saved" || review ? 563 : 0,
    fault: step === "repair" ? "device" : "none",
    meetingDone: ready,
    joined: false,
    screen: false,
    screenReady: false,
    calendar: ready,
    day: 2,
    sidebar: false,
    live: true,
    autoNotes: true,
    language: "English",
    notice: "",
    reminders: true,
    downloaded: ready ? 100 : 0,
    phase: "new",
    draft: "",
  };
}
export const groups = [
  "Three approaches",
  "Field Notes, reimagined",
  "A different starting point",
];
export function read<T>(key: string, fallback: T): T {
  try {
    return (
      JSON.parse(localStorage.getItem("atelier.2." + key) ?? "null") ?? fallback
    );
  } catch {
    return fallback;
  }
}
export function save(key: string, data: unknown) {
  try {
    localStorage.setItem("atelier.2." + key, JSON.stringify(data));
  } catch {
    /* Private browsing may restrict storage. */
  }
}
