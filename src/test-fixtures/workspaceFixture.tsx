import React from "react";
import { createRoot } from "react-dom/client";
import i18next from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import arabic from "@/i18n/locales/ar/translation.json";
import translation from "@/i18n/locales/en/translation.json";
import App from "@/App";
import { emit } from "@tauri-apps/api/event";
import { mockMeetingScreen } from "./meetingScreenFixture";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import Workspace from "@/components/workspace/Workspace";
import { reviewApi } from "@/components/workspace/reviewApi";
import type { TranscriptVersion, DictionaryReview } from "@/bindings";
import { api, type Document } from "@/components/workspace/api";
import { Toaster } from "sonner";
import { drafts, draftStorage } from "@/components/workspace/drafts";
import { useSettingsStore } from "@/stores/settingsStore";
import { commands, type AppSettings } from "@/bindings";
import "@/theme.css";
// The app's component styles (e.g. the button ripple), as App.tsx loads them.
import "@/App.css";
import "@fontsource/manrope/latin-400.css";
import "@fontsource/manrope/latin-500.css";
import "@fontsource/manrope/latin-600.css";
import "@fontsource/manrope/latin-700.css";
const i18n = i18next.createInstance();
void i18n.use(initReactI18next).init({
  lng: new URLSearchParams(location.search).get("lang") ?? "en",
  fallbackLng: "en",
  resources: { en: { translation }, ar: { translation: arabic } },
  interpolation: { escapeValue: false },
});
const params = new URLSearchParams(location.search);
Object.assign(window, {
  __TAURI_OS_PLUGIN_INTERNALS__: {
    os_type: "macos",
    platform: "macos",
    arch: "aarch64",
    version: "15.0",
  },
});
document.documentElement.dataset.theme = params.get("theme") ?? "light";
document.documentElement.dir = params.get("dir") ?? "ltr";
let docs: Document[] = [
  {
    id: "one",
    review_sources: [],
    automatic_names: {},
    title: "Product design review",
    source: "meeting",
    created_at: 1788900000,
    duration: 1842,
    stage: "complete",
    progress: 1,
    error: null,
    failed_stage: null,
    saved: true,
    audio_path: null,
    segments: [
      {
        id: "s0",
        start: 2,
        end: 8,
        text: "Let’s make the first recording easier to start.",
        original_text: "Let’s make the first recording easier to start.",
        speaker: "p1",
      },
      {
        id: "s1",
        start: 9,
        end: 17,
        text: "I’ll bring the revised screens to our next review on Friday.",
        original_text:
          "I’ll bring the revised screens to our next review on Friday.",
        speaker: "p2",
      },
    ],
    speakers: [
      { id: "p1", name: "Priya" },
      { id: "p2", name: "Sam" },
    ],
    turns: [],
    notes: {
      summary: [
        {
          text: "The team discussed simplifying the first recording.",
          evidence: [],
          sources: ["s0"],
        },
      ],
      decisions: [],
      actions: [
        {
          text: "Bring revised screens to the next review.",
          owner: "Sam",
          due: "Friday",
          evidence: [],
          sources: ["s1"],
          done: false,
        },
      ],
      transcript_revision: 0,
      reviewed: false,
    },
    options: {
      model: "qwen3-asr",
      language: "auto",
      speakers: true,
      notes_model: "qwen3.5-9b",
    },
    attempt_id: "fixture-attempt",
    revision: 0,
    history_id: null,
    diarized: true,
    stage_errors: [],
  },
  {
    id: "two",
    review_sources: [],
    automatic_names: {},
    title: "Research interview — Elena",
    source: "file",
    created_at: 1788810000,
    duration: 2167,
    stage: "failed",
    progress: 0,
    error: "Download Nemotron 3 to identify speakers.",
    failed_stage: "diarizing",
    saved: false,
    audio_path: null,
    segments: [],
    speakers: [],
    turns: [],
    notes: null,
    options: {
      model: "qwen3-asr",
      language: "auto",
      speakers: true,
      notes_model: null,
    },
    attempt_id: "fixture-attempt",
    revision: 0,
    history_id: null,
    diarized: false,
    stage_errors: [],
  },
];
if (params.has("longNotes") && docs[0].notes) {
  docs[0].notes.sections = Array.from({ length: 5 }, (_, index) => ({
    id: "topic" + index,
    title: "Topic " + (index + 1),
    items: docs[0].notes!.summary,
  }));
}
if (params.has("recentMeeting"))
  docs[0].created_at = Math.floor(Date.now() / 1000) - 60;
if (params.has("changedTranscript")) docs[0].revision++;
if (params.has("long")) {
  docs[0].duration = 14400;
  docs[0].segments = Array.from({ length: 6000 }, (_, index) => ({
    id: `long-${index}`,
    start: index * 2.4,
    end: (index + 1) * 2.4,
    text: `Turn ${index + 1}: The team reviewed the design and agreed to discuss the next steps.`,
    original_text: `Turn ${index + 1}: The team reviewed the design and agreed to discuss the next steps.`,
    speaker: index % 2 ? "p2" : "p1",
  }));
  docs[0].notes = null;
}
const audioFixture = params.get("audio");
if (
  audioFixture &&
  ["wav", "mp3", "m4a", "flac", "ogg"].includes(audioFixture)
) {
  docs[0].audio_path = `/tests/fixtures/audio/tone.${audioFixture}`;
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    writable: true,
    configurable: true,
    value: { convertFileSrc: (path: string) => path },
  });
}
if (params.has("candidate"))
  docs[0].notes_candidate = {
    summary: [
      { text: "A fresh summary to review.", evidence: [], sources: ["s0"] },
    ],
    decisions: [],
    actions: [],
    transcript_revision: 0,
    reviewed: false,
  };
for (const document of docs) {
  for (const notes of [document.notes, document.notes_candidate]) {
    if (!notes) continue;
    for (const item of [
      ...notes.summary,
      ...notes.decisions,
      ...notes.actions,
    ]) {
      item.evidence = item.sources.map((id) => {
        const segment = document.segments.find((s) => s.id === id)!;
        return {
          segment_id: id,
          text: segment.text,
          start: segment.start,
          end: segment.end,
          transcript_revision: document.revision,
        };
      });
    }
  }
}
// ?template writes the first meeting's notes with the Standup template.
if (params.has("template") && docs[0].notes) {
  docs[0].options.notes_template = "standup";
  docs[0].notes.template = "standup";
  docs[0].notes.sections = [
    {
      id: "blockers",
      title: "Blockers",
      items: [
        {
          text: "Waiting on the final copy for the first screen.",
          evidence: [],
          sources: ["s0"],
        },
      ],
    },
  ];
}
// ?userNote adds a note the person wrote (no sources) to the first meeting.
if (params.has("userNote"))
  docs[0].notes?.summary.push({
    text: "Check the empty state copy before Friday.",
    evidence: [],
    sources: [],
    origin: "user",
  });
// ?consent: the meeting was recorded with Zoom's audio after a reminder.
if (params.has("consent"))
  docs[0].consent = {
    capture: { kind: "app", bundle_id: "us.zoom.xos" },
    reminder_shown_at: 1788950000,
    heads_up_copied_at: [],
  };
// A new native Document always has options, even in a fresh library.
const documentTemplate = structuredClone(docs[0]);
if (params.has("empty")) docs = [];
// ?dictation=ready|setup seeds the settings store (commands.* aren't mocked)
// and a dictation document to exercise the Voice typing page.
const dictation = params.get("dictation");
if (dictation) {
  useSettingsStore.setState({
    isLoading: false,
    settings: {
      bindings: {
        transcribe: {
          id: "transcribe",
          name: "Dictate",
          description: "Start and stop dictation",
          default_binding: "fn",
          current_binding: params.has("fn") ? "fn" : "option+space",
        },
      },
      push_to_talk: true,
      // ?tapToLock: a quick tap goes hands-free.
      tap_to_lock: params.has("tapToLock"),
      app_language: "en",
      // ?previewLanguages lists translations that haven't been reviewed.
      preview_languages: params.has("previewLanguages"),
      selected_model: "parakeet-tdt-0.6b-v3",
      external_script_path: null,
    } as AppSettings,
  });
  // ?cloudCleanup sends AI cleanup to a cloud provider.
  if (params.has("cloudCleanup"))
    useSettingsStore.setState((state) => ({
      settings: {
        ...state.settings!,
        post_process_enabled: true,
        post_process_provider_id: "openai",
        post_process_providers: [
          {
            id: "openai",
            label: "OpenAI",
            base_url: "https://api.openai.com/v1",
          },
        ],
        post_process_prompts: [],
      },
    }));
  // ?cleanup turns AI cleanup on, with the Mac's command shortcut.
  if (params.has("cleanup"))
    useSettingsStore.setState((state) => ({
      settings: {
        ...state.settings!,
        post_process_enabled: true,
        post_process_provider_id: "apple_intelligence",
        post_process_providers: [],
        post_process_prompts: [],
        bindings: {
          ...state.settings!.bindings,
          command: {
            id: "command",
            name: "Command",
            description: "",
            default_binding: "ctrl+shift+space",
            current_binding: "ctrl+shift+space",
          },
        },
      },
    }));
  docs.push({
    ...structuredClone(docs[0] ?? documentTemplate),
    id: "dictation-7",
    title: "Note to Sam",
    source: "dictation",
    created_at: 1788950000,
    duration: 6,
    saved: false,
    audio_path: null,
    segments: [
      {
        id: "legacy",
        start: 0,
        end: 6,
        text: "Can you send the revised screens before Friday?",
        original_text: "can you send the revised screens before friday",
        speaker: null,
      },
    ],
    speakers: [],
    turns: [],
    notes: null,
    history_id: 7,
    diarized: false,
  });
}
const trashed = new Set<string>();
const identities = new Map<string, string>();
api.trash = async (id, remove = true) => {
  if (remove) trashed.add(id);
  else trashed.delete(id);
  return null;
};
let failPrivate = params.has("failPrivate");
api.prepare = async (title, event, text, privateText) => {
  if (privateText != null && failPrivate) {
    failPrivate = false;
    throw new Error("Could not save this note.");
  }
  const existing = docs.find((d) => d.id === identities.get(event ?? ""));
  if (existing) return structuredClone(existing);
  const id = "note-" + docs.length;
  if (event) identities.set(event, id);
  const doc: (typeof docs)[number] = {
    ...(docs[0] ?? documentTemplate),
    id,
    created_at: Math.floor(Date.now() / 1000),
    meeting_date: event
      ? (calendarEvents().find((e) => e.id === event)?.start ?? null)
      : null,
    saved: false,
    title: title || "Untitled meeting",
    source: text ? "file" : "meeting",
    stage: "complete",
    duration: 0,
    notes: null,
    segments: text
      ? [
          {
            id: "a",
            text,
            original_text: text,
            start: 0,
            end: 0,
            speaker: null,
          },
        ]
      : [],
    speakers: [],
    turns: [],
    audio_path: null,
    live_segments: [],
  };
  if (privateText != null) {
    if (text != null || event != null) throw new Error("Mixed note sources");
    localStorage.setItem(`fixture-notes-${id}`, privateText);
  }
  docs.unshift(doc);
  return structuredClone(doc);
};
if (params.has("largeLibrary")) {
  docs = Array.from({ length: 151 }, (_, i) => ({
    ...(docs[0] ?? documentTemplate),
    id: "meeting-" + i,
    title: "Design " + i,
  }));
}
const extraFolders = new Map<string, string[]>();
const memberships = (doc: Document) => [
  ...new Set(
    [doc.folder, ...(extraFolders.get(doc.id) ?? [])].filter(
      (s): s is string => !!s,
    ),
  ),
];
api.labels = async (id, kind, name, remove = false) => {
  if (kind !== "folder") return [];
  if (id === null) return api.folders();
  const doc = docs.find((d) => d.id === id)!;
  if (name) {
    const extra = new Set(extraFolders.get(id));
    if (remove) {
      extra.delete(name);
      if (doc.folder === name) doc.folder = null;
    } else if (doc.folder !== name) extra.add(name);
    extraFolders.set(id, [...extra]);
  }
  return memberships(doc).sort();
};
api.moveToFolder = async (ids, folder, source) => {
  if (params.has("pauseMove")) {
    await new Promise<void>((resolve) =>
      window.addEventListener("fixture:finish-move", () => resolve(), {
        once: true,
      }),
    );
  }
  for (const id of ids) {
    const doc = docs.find((d) => d.id === id)!;
    extraFolders.set(
      id,
      memberships(doc).filter((f) => f !== source && f !== folder),
    );
    doc.folder = folder;
  }
  return null;
};
api.list = (query = "", filter = "all", offset = 0) =>
  fixtureList(query, filter, offset, null, null, false);
api.library = (query, filter, offset, from, to) =>
  fixtureList(query, filter, offset, from, to, true);
const fixtureList = async (
  query: string,
  filter: string,
  offset: number,
  from: number | null,
  to: number | null,
  library: boolean,
) =>
  structuredClone(
    docs
      .filter(
        (d) =>
          (!library || filter === "dictation" || d.source !== "dictation") &&
          (from === null || (d.meeting_date ?? d.created_at) >= from) &&
          (to === null || (d.meeting_date ?? d.created_at) < to) &&
          trashed.has(d.id) === (filter === "trash") &&
          (filter === "trash" ||
            (filter === "personal" && d.source !== "dictation") ||
            filter === "all" ||
            filter === d.source ||
            (filter === "saved" && d.saved) ||
            (filter.startsWith("folder:") &&
              memberships(d).includes(filter.slice("folder:".length))) ||
            (filter === "attention" &&
              (["failed", "interrupted"].includes(d.stage) ||
                (d.stage === "complete" && !!d.stage_errors?.length)))) &&
          `${d.title} ${d.segments.map((s) => s.text).join(" ")}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      )
      .slice(offset, offset + 100)
      .map((d) => {
        const match = query.trim()
          ? d.segments.find((s) =>
              s.text.toLowerCase().includes(query.trim().toLowerCase()),
            )
          : undefined;
        return {
          id: d.id,
          folders: memberships(d),
          match_segment_id: match?.id ?? null,
          match_excerpt: match?.text ?? null,
          attempt_id: d.attempt_id ?? "",
          revision: d.revision,
          private_revision: Number(
            localStorage.getItem("fixture-note-revision-" + d.id) ?? 0,
          ),
          title: d.title,
          folder: d.folder ?? null,
          source: d.source,
          meeting_date: d.meeting_date,
          created_at: d.meeting_date ?? d.created_at,
          duration: d.duration,
          stage: d.stage,
          progress: d.progress,
          saved: d.saved,
          stage_errors: d.stage_errors ?? [],
          segment_count: d.segments.length,
          speaker_count: d.speakers.length,
          speaker_preview:
            filter === "personal"
              ? d.speakers.slice(0, 2).map((s) => s.name)
              : [],
          notes_available: !!d.notes,
        };
      }),
  );
draftStorage.get = async (id) =>
  JSON.parse(localStorage.getItem(`fixture-db-draft-${id}`) || "null");
draftStorage.put = async (doc) => {
  localStorage.setItem(`fixture-db-draft-${doc.id}`, JSON.stringify(doc));
  return null;
};
draftStorage.remove = async (id) => {
  localStorage.removeItem(`fixture-db-draft-${id}`);
  return null;
};
api.get = async (id) => {
  await drafts.load(id);
  return structuredClone(docs.find((d) => d.id === id)!);
};
api.edit = async (edit) =>
  drafts.run(edit.id, async () => {
    const d = docs.find((d) => d.id === edit.id)!;
    if (edit.pending_review) d.review_sources = edit.pending_review;
    if (edit.expected_revision !== d.revision) throw Error("Revision conflict");
    if (params.has("delaySave")) await new Promise((r) => setTimeout(r, 800));
    const changed =
      JSON.stringify(d.segments) !== JSON.stringify(edit.segments) ||
      JSON.stringify(d.speakers) !== JSON.stringify(edit.speakers);
    Object.assign(d, edit, { revision: d.revision + 1 });
    if (!changed) {
      if (d.notes?.transcript_revision === edit.expected_revision)
        d.notes.transcript_revision = d.revision;
      if (d.notes_candidate?.transcript_revision === edit.expected_revision)
        d.notes_candidate.transcript_revision = d.revision;
    }
    await draftStorage.remove(d.id);
    return structuredClone(d);
  });
const swaps = new Map<
  string,
  { action: string; previous: Document["notes"]; revision: number }
>();
reviewApi.meetingDate = async (id, revision, previous, date) => {
  const doc = docs.find((d) => d.id === id);
  if (
    !doc ||
    doc.revision !== revision ||
    (doc.meeting_date ?? null) !== previous
  )
    throw Error("Date conflict");
  doc.meeting_date = date;
  return null;
};
reviewApi.notes = async (id, action, revision) => {
  const entry = swaps.get(id);
  if (!entry || entry.revision !== revision) return null;
  if (action === "read") return entry.action;
  const doc = docs.find((d) => d.id === id)!;
  if (doc.revision !== revision || entry.action !== action)
    throw new Error("Outdated replacement");
  const previous = doc.notes;
  doc.notes = entry.previous;
  doc.revision++;
  if (doc.notes) doc.notes.transcript_revision = doc.revision;
  const next = action === "undo" ? "reapply" : "undo";
  swaps.set(id, { action: next, previous, revision: doc.revision });
  return next;
};
if (params.has("reviewSources")) {
  docs[0].review_sources = ["s0"];
  docs[0].segments[1].text = "[Translation unclear. Check audio.]";
}
let comparison: TranscriptVersion | null = null;
if (params.has("comparison")) docs[0].audio_path = "fixture-managed.wav";
reviewApi.transcript = async (id, action, revision, model) => {
  const doc = docs.find((d) => d.id === id)!;
  if (action === "read") return structuredClone(comparison);
  if (doc.revision !== revision) throw new Error("Stale comparison");
  if (action === "discard") {
    comparison = null;
    return null;
  }
  if (action === "start") {
    doc.attempt_id = "comparison-attempt";
    comparison = {
      model: model!,
      phase: "review",
      revision,
      previous_model: doc.options.model,
      previous_language: doc.options.language,
      changes: [
        {
          kind: "replace",
          segment_id: "s0",
          before: doc.segments[0].text,
          after: "Simplify the recording setup.",
          start: 2,
        },
        {
          kind: "unmatched_correction",
          segment_id: "s1",
          before: doc.segments[1].text,
          after: "Mismatched speech",
          start: 9,
        },
      ],
    };
    return structuredClone(comparison);
  }
  if (!comparison || revision !== comparison.revision)
    throw new Error("Stale comparison");
  const undo = action === "undo";
  const first = doc.segments[0];
  first.text = first.original_text = undo
    ? comparison.changes[0].before
    : comparison.changes[0].after;
  doc.options.model = undo ? comparison.previous_model : comparison.model;
  comparison.phase = undo ? "undone" : "applied";
  comparison.revision = ++doc.revision;
  return structuredClone(comparison);
};
api.resolveNotes = async (id, accept, revision, section = null) => {
  const d = docs.find((d) => d.id === id)!;
  if (revision !== d.revision) throw Error("Revision conflict");
  if (accept) {
    swaps.set(id, {
      action: "undo",
      previous: structuredClone(d.notes),
      revision: d.revision + 1,
    });
    section = d.notes_candidate?.generated_section ?? section;
    if (section && d.notes)
      d.notes = {
        ...d.notes,
        [section]: d.notes_candidate![section],
        reviewed: false,
      };
    else d.notes = d.notes_candidate!;
  }
  d.notes_candidate = null;
  d.revision += 1;
  if (d.notes) d.notes.transcript_revision = d.revision;
  return structuredClone(d);
};
api.remove = async (id, audioOnly) => {
  if (!audioOnly) docs = docs.filter((d) => d.id !== id);
  return null;
};
api.packs = async () =>
  params.has("meetingModels")
    ? [
        "trelis",
        "maya",
        "indic-flex",
        "indic-flex-kv",
        "nemotron-3",
        "nemotron-3-offline",
        "indic-mt",
        "qwen3-asr",
        "qwen3-aligner",
        "qwen3.5-2b",
        "qwen3.5-9b",
      ].map((id) => ({
        id,
        name: id,
        purpose: "asr",
        revision: "1",
        license: "fixture",
        languages: ["hi"],
        minimum_memory_gb: 1,
        installed: true,
        staged_bytes: 0,
        artifacts: [{ path: "fixture", url: "", sha256: "", bytes: 1 }],
      }))
    : params.has("resuming")
      ? ["indic-flex", "nemotron-3", "indic-mt"].map((id, index) => ({
          id,
          name: id,
          purpose: "asr",
          revision: "1",
          license: "fixture",
          languages: ["hi"],
          minimum_memory_gb: 1,
          installed: index === 2,
          staged_bytes: index === 0 ? 100000000 : 0,
          artifacts: [
            { path: "fixture", url: "", sha256: "", bytes: 500000000 },
          ],
        }))
      : [];
api.runtime = async () => {
  if (new URLSearchParams(location.search).has("runtimeFailure")) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    throw new Error("Speech runtime: dependency check failed");
  }
  return true;
};
api.assess = async (options) => ({
  can_process:
    options.model !== params.get("blocked") &&
    !sessionStorage.getItem("fixture-memory"),
  issues: sessionStorage.getItem("fixture-memory")
    ? [{ capability: "transcription", code: "memory", model: "Maya" }]
    : [],
  languages: ["English", "French", "Japanese"],
  timing: "aligned",
  transcription_model: "qwen3-asr",
  available_memory_bytes: 16000000000,
  notes_observation: null,
});
api.playback = async () => (audioFixture ? docs[0].audio_path : null);
api.storage = async () => ({
  audio_bytes: 0,
  model_bytes: 0,
  free_bytes: 1e10,
});
let recordingId: string | null = null;
let recordingPaused = false;
const screenMode = params.get("screen");
const startScreen = screenMode
  ? mockMeetingScreen(
      screenMode,
      () => docs,
      () => recordingPaused,
    )
  : undefined;
let microphoneOnly = false;
api.status = async () => ({
  document_id: recordingId,
  paused: recordingPaused,
  microphone_only: microphoneOnly,
  mic_silent: params.has("silentMic"),
  seconds: 0,
  microphone_level: 0,
  system_level: 0,
  error: null,
});
// Native capture broadcasts the saved stage, which unlocks playback.
if (params.has("silentMic")) {
  mockWindows("main");
  mockIPC(() => null, { shouldMockEvents: true });
}
api.control = async (operation) => {
  const doc = docs.find((item) => item.id === recordingId);
  if (!doc) throw new Error("No meeting is recording.");
  recordingPaused = operation === "pause";
  if (operation === "stop" || operation === "save") {
    doc.stage = operation === "stop" ? "queued" : "interrupted";
    if (operation === "save")
      doc.error =
        "Recording saved. Choose how to process it when you're ready.";
    recordingId = null;
    if (params.has("silentMic")) await emit("workspace-updated");
  } else {
    doc.stage = recordingPaused ? "paused" : "recording";
  }
  return api.status();
};
api.folders = async () => [...new Set(docs.flatMap(memberships))].sort();
api.setFolder = async (id, folder) => {
  const doc = docs.find((item) => item.id === id);
  if (doc) {
    extraFolders.set(
      id,
      (extraFolders.get(id) ?? []).filter(
        (f) => f !== folder && f !== doc.folder,
      ),
    );
    doc.folder = folder ?? undefined;
  }
  return null;
};
api.recordHeadsUp = async (id) => {
  const doc = docs.find((item) => item.id === id);
  if (!doc) return null;
  doc.consent ??= {
    capture: { kind: "all_audio" },
    reminder_shown_at: null,
    heads_up_copied_at: [],
  };
  doc.consent.heads_up_copied_at = [
    ...(doc.consent.heads_up_copied_at ?? []),
    Math.floor(Date.now() / 1000),
  ];
  return null;
};
commands.workspaceLiveTranscript = async () =>
  recordingId && params.has("captions")
    ? {
        document_id: recordingId,
        segments: [
          {
            id: "s1",
            source: "system",
            start: 9,
            end: 14,
            text: "I’ll bring revised screens to the next review.",
          },
        ],
        unavailable: false,
        behind: false,
      }
    : null;
// Starting a meeting adds a recording document with no transcript yet.
api.start = async (options) => {
  if (params.has("startFails")) throw new Error("Microphone disconnected");
  microphoneOnly = !options.system_audio;
  startScreen?.(options.screen);
  localStorage.setItem("fixture-start", JSON.stringify(options));
  recordingPaused = false;
  recordingId = options.prepared_id || "live-meeting";
  const existing = docs.find((doc) => doc.id === recordingId);
  docs = [
    {
      ...(docs[0] ?? documentTemplate),
      ...existing,
      id: recordingId,
      audio_path: "/fixtures/recording.wav",
      title: options.title || existing?.title || "New meeting",
      created_at: Math.floor(Date.now() / 1000),
      stage: "recording",
      segments: [],
      speakers: [],
      turns: [],
      notes: null,
      live_segments: [],
    },
    ...docs.filter((doc) => doc.id !== recordingId),
  ];
  return api.status();
};
api.inspectFiles = async (paths) =>
  paths.map((path) => ({ path, bytes: 1048576, duration: 90, error: null }));
api.dictationReady = async () => dictation === "ready";
api.onDeviceCleanupAvailable = async () => params.has("cleanupSuggestion");
api.callApps = async () =>
  params.has("callApp") ? [{ bundle_id: "us.zoom.xos", name: "Zoom" }] : [];
api.dictationSummary = async () => ({
  words_today: dictation ? 42 : 0,
  dictations_today: dictation ? 3 : 0,
  current_streak_days: dictation ? 4 : 0,
  recent: dictation
    ? [
        {
          id: 7,
          file_name: "silkscribe-7.wav",
          timestamp: 1788950000,
          saved: false,
          title: "Note to Sam",
          transcription_text: "can you send the revised screens before friday",
          post_processed_text:
            "Can you send the revised screens before Friday?",
          post_process_prompt: null,
          post_process_requested: true,
        },
      ]
    : [],
});
api.enableOnDeviceCleanup = async () => null;
// ?calendar: a connected calendar with a meeting going on and one later.
let calendarConnected = params.has("calendar");
const calendarEvents = () => {
  const now = Math.floor(Date.now() / 1000);
  return [
    {
      id: "standup@1",
      title: "Team standup",
      start: now - 120,
      end: now + 780,
      all_day: false,
      calendar: "Work",
      attendees: 5,
      join_url: "https://zoom.us/j/1",
    },
    {
      id: "review@2",
      title: "Design review",
      start: now + 3600,
      end: now + 5400,
      all_day: false,
      calendar: "Work",
      attendees: 3,
      join_url: null,
    },
  ];
};
api.calendarStatus = async () => ({
  access: calendarConnected ? "granted" : "not_determined",
  connected: calendarConnected,
});
api.connectCalendar = async () => {
  calendarConnected = true;
  return { access: "granted", connected: true };
};
api.disconnectCalendar = async () => {
  calendarConnected = false;
  return { access: "granted", connected: false };
};
api.upcomingMeetings = async () => (calendarConnected ? calendarEvents() : []);
api.currentMeeting = async () =>
  calendarConnected ? calendarEvents()[0] : null;
api.openCalendarPrivacy = async () => null;
commands.changeCalendarRemindersSetting = async () => ({
  status: "ok",
  data: null,
});
// Asking: questions about the screens are answered from the first meeting.
api.privateQuestion = async (question, ids) => {
  localStorage.setItem("fixture-private", JSON.stringify([question, ids]));
  const doc = docs.find((d) => ids.includes(d.id));
  if (!doc) throw Error("No source");
  const text = await api.userNotes(doc.id);
  if (!text) return api.ask(question);
  if (params.has("slowPrivate"))
    await new Promise((done) => setTimeout(done, 700));
  return {
    answer: "Your note says " + text + " [p1].",
    sources: [
      {
        id: "p1",
        title: doc.title,
        document_id: doc.id,
        start: null,
        text,
        created_at: doc.created_at,
      },
    ],
  };
};
api.ask = async (question) => {
  localStorage.setItem("fixture-ask", question);
  // ?askNoEngine: no notes engine is downloaded to answer with.
  if (params.has("askNoEngine")) throw "ask:no-engine";
  if (!/screen/i.test(question)) return { answer: "", sources: [] };
  return {
    answer: "Sam is bringing the revised screens to Friday’s review [p1].",
    sources: [
      {
        id: "p1",
        document_id: "one",
        title: "Product design review",
        created_at: 1788900000,
        start: 9,
        text: "I’ll bring the revised screens to our next review on Friday.",
      },
    ],
  };
};
api.cancelAsk = async () => {};
api.runRecipe = async (recipe, documentIds) => {
  localStorage.setItem("fixture-recipe", JSON.stringify([recipe, documentIds]));
  if (recipe === "live_question") {
    if (params.has("lowMemory")) throw "ask:headroom";
    if (params.has("askNoEngine")) throw "ask:no-engine";
    if (params.has("unsupported"))
      return { answer: "Unsupported", sources: [] };
    if (params.has("slowAnswer"))
      await new Promise((done) => setTimeout(done, 700));
  }
  const doc = docs.find((item) => item.id === (documentIds[0] ?? "one"))!;
  return {
    answer:
      recipe === "weekly_recap"
        ? "This week the team agreed to simplify the first recording [p1]."
        : params.has("firstPerson")
          ? "I will send the screens [p1]."
          : "Thanks for the review.\n- Sam brings the revised screens [p1]",
    // A busy week is more than the engine reads at once.
    truncated: recipe === "weekly_recap",
    sources: [
      {
        id: "p1",
        document_id: doc.id,
        title: doc.title,
        created_at: doc.created_at,
        start: 9,
        text: "I’ll bring revised screens to the next review.",
      },
    ],
  };
};
api.addToDictionary = async (heard, write) =>
  heard && heard !== write ? "replacement" : "word";
// The fixture simulates a native review revision. Only fictional edits are
// exposed to Playwright. No permissions, Keychain items or AX queries.
const review: DictionaryReview = {
  revision: 0,
  enabled: params.has("wordReview"),
  locked: params.has("wordLocked"),
  aliases: [],
  external: false,
  external_supported: true,
  pending: params.has("wordReview"),
  dismissed: false,
  words: [],
  suggestions: params.has("wordReview")
    ? [{ id: "first", heard: "Silk Scribe", spelling: "SilkScribe", count: 2 }]
    : [],
};
commands.dictionaryReview = async (expected, action) => {
  if (action.kind !== "read") {
    if (expected !== review.revision)
      return { status: "error", error: "Dictionary changed" };
    switch (action.kind) {
      case "enable":
        review.enabled = action.enabled;
        review.external = false;
        if (!action.enabled) review.suggestions = [];
        break;
      case "external":
        review.external = action.enabled;
        break;
      case "edit":
        review.suggestions.find((s) => s.id === action.id)!.spelling =
          action.spelling;
        break;
      case "approve":
      case "dismiss":
        if (action.kind === "approve") {
          const { heard, spelling } = review.suggestions.find(
            (s) => s.id === action.id,
          )!;
          review.words.push(spelling);
          review.aliases.push([heard, spelling]);
        } else review.dismissed = true;
        review.suggestions = review.suggestions.filter(
          (s) => s.id !== action.id,
        );
        break;
      case "reset_dismissals":
        review.dismissed = false;
        break;
      case "clear_pending":
        review.suggestions = [];
        break;
      case "save_word":
        if (
          review.words.some(
            (w) =>
              w !== action.previous &&
              w.toLowerCase() === action.word.toLowerCase(),
          )
        )
          return {
            status: "error",
            error: "This spelling is already in Saved words.",
          };
        review.words = review.words
          .filter((w) => w !== action.previous)
          .concat(action.word.trim());
        break;
      case "remove_word":
        review.words = review.words.filter((w) => w !== action.word);
        review.aliases = review.aliases.filter(
          ([, word]) => word !== action.word,
        );
        break;
    }
    review.revision++;
    review.pending = review.suggestions.length > 0;
  }
  return { status: "ok", data: structuredClone(review) };
};
commands.beginDictionaryEdit = async (_id, _segment, revision) =>
  review.enabled ? { epoch: 0, revision, proof: [] } : null;
commands.settleDictionaryEdit = async (id, segment, revision, before) => {
  const current = docs.find((d) => d.id === id && d.revision === revision);
  if (current?.segments.some((s) => s.id === segment && s.text !== before))
    document.body.dataset.spellingSettled = String(revision);
};

commands.updateCustomWords = async () => ({ status: "ok", data: null });
commands.updateReplacements = async () => ({ status: "ok", data: null });
commands.updateSnippets = async () => ({ status: "ok", data: null });
commands.changeTapToLockSetting = async () => ({ status: "ok", data: null });
commands.changeThemeSetting = async (theme) => {
  document.documentElement.dataset.theme = theme;
  return { status: "ok", data: null };
};
commands.changePreviewLanguagesSetting = async () => ({
  status: "ok",
  data: null,
});
commands.changeAppLanguageSetting = async () => ({ status: "ok", data: null });
commands.changeMcpEnabledSetting = async () => ({ status: "ok", data: null });
commands.shareText = async (text) => {
  localStorage.setItem("fixture-share", text);
  return { status: "ok", data: null };
};
commands.mcpLaunchCommand = async () => ({
  status: "ok",
  data: {
    command: "/Applications/SilkScribe.app/Contents/MacOS/silkscribe",
    args: ["--mcp"],
  },
});
commands.changePttSetting = async () => ({ status: "ok", data: null });
api.dismissCleanupSuggestion = async () => null;
// User notes persist across reloads, like the real store.
api.userNotes = async (id) => localStorage.getItem(`fixture-notes-${id}`) ?? "";
api.saveUserNotes = async (id, body) => {
  localStorage.setItem(`fixture-notes-${id}`, body);
  const key = "fixture-note-revision-" + id;
  localStorage.setItem(key, String(Number(localStorage.getItem(key) ?? 0) + 1));
  return null;
};
api.devices = async () => [{ id: "default", name: "Studio microphone" }];
api.captureReadiness = async () => ({
  supported: true,
  microphone: !params.has("deniedCapture"),
  system: !params.has("deniedCapture") && !params.has("noMac"),
});
api.requestCapturePermission = async () => {};
api.openCaptureSettings = async (source) => {
  localStorage.setItem("fixture-privacy", source);
  return null;
};
api.exportPreview = async (id, format, content) => {
  const d = docs.find((d) => d.id === id)!;
  return JSON.stringify(
    {
      format,
      segments: content.transcript
        ? d.segments.map((s) => ({
            ...s,
            text: content.original_text ? s.original_text : s.text,
          }))
        : [],
      notes: content.notes ? d.notes : null,
      user_notes:
        content.notes && ["md", "json", "txt"].includes(format)
          ? await api.userNotes(id)
          : undefined,
    },
    null,
    2,
  );
};
api.discardPartialImport = async () => null;
api.importBatches = async () =>
  params.has("unfinishedBatch")
    ? [
        {
          request_id: "persisted-batch",
          paths: ["/fixtures/recovered.wav"],
          options: docs[0].options,
          errors: [],
        },
      ]
    : [];
api.discardImportBatch = async () => null;
api.import = async (paths) => ({
  documents: paths.length > 1 ? [structuredClone(docs[0])] : [],
  errors: ["The remaining file could not be copied."],
  remaining_paths: paths.slice(-1),
});
api.configure = async (id, options) => {
  docs.find((d) => d.id === id)!.options = options;
  return null;
};
api.retry = async (
  id,
  notesOnly,
  notesModel,
  onlyStage,
  notesSection,
  notesTemplate,
) => {
  const d = docs.find((d) => d.id === id)!;
  localStorage.setItem(
    "fixture-retry",
    JSON.stringify({
      id,
      notesOnly,
      notesModel,
      onlyStage,
      notesSection,
      notesTemplate,
    }),
  );
  d.stage = "queued";
  if (params.has("sectionGeneration") && notesSection) {
    const item = {
      text: "New section result",
      sources: ["s0"],
      evidence: d.notes?.summary[0]?.evidence ?? [],
    };
    d.notes_candidate = {
      summary: [],
      decisions: [],
      actions: [],
      transcript_revision: d.revision,
      generated_section: notesSection,
      reviewed: false,
      [notesSection]: [
        notesSection === "actions"
          ? { ...item, owner: null, due: null, done: false }
          : item,
      ],
    };
    d.stage = "complete";
  }
  return null;
};
// Exercise the real startup decision, including a downloaded preview engine
// on a Mac with insertion and microphone access denied.
if (params.has("clipboard")) {
  window.addEventListener("practice-fixture", (event) => {
    void emit("dictation-phase", (event as CustomEvent<string>).detail);
  });
  mockWindows("main");
  mockIPC(
    (cmd, args) => {
      if (cmd === "plugin:clipboard-manager|write_text")
        document.body.dataset.copied = (args as { text: string }).text;
      return null;
    },
    { shouldMockEvents: true },
  );
}
const startup = params.get("startup");
if (startup) {
  mockWindows("main");
  mockIPC(
    (cmd) => {
      if (cmd === "open_voice_privacy")
        document.body.dataset.privacy = "opened";
      if (cmd === "get_app_settings" && startup === "slow")
        return new Promise(() => {});
      if (cmd === "get_app_settings" && startup === "failed")
        throw "Fixture read failed";
      if (cmd === "get_app_settings")
        return {
          ...useSettingsStore.getState().settings,
          has_completed_onboarding:
            startup === "returning" ||
            localStorage.getItem("welcome") === "complete",
        };
      if (cmd === "complete_onboarding")
        localStorage.setItem("welcome", "complete");
      if (
        cmd === "get_available_microphones" ||
        cmd === "get_available_output_devices"
      ) {
        document.body.dataset.discovered = "yes";
        return [{ name: "Fictional device", index: "1", is_default: true }];
      }
      if (cmd === "get_available_models")
        return [
          {
            id: "parakeet-tdt-0.6b-v3",
            name: "Parakeet V3",
            description: "Offline sample voice",
            filename: "parakeet",
            url: null,
            sha256: null,
            size_mb: 100,
            is_downloading: false,
            is_directory: true,
            is_custom: false,
            engine_type: "Parakeet",
            partial_size: 0,
            accuracy_score: 0.7,
            speed_score: 0.8,
            supported_languages: ["en"],
            supports_language_selection: false,
            supports_translation: false,
            is_recommended: true,
            is_downloaded: !document.body.dataset.missingModel,
          },
        ];
      if (cmd === "initialize_shortcuts" && document.body.dataset.failKeys)
        throw "Registration failed";
      if (cmd === "get_model_info") {
        document.body.dataset.modelProbe = "yes";
        return { is_downloaded: true };
      }
      if (cmd.startsWith("plugin:macos-permissions|request_"))
        document.body.dataset.requested = "yes";
      if (
        cmd.startsWith("plugin:macos-permissions|check_") &&
        document.body.dataset.unknown
      )
        throw "check unavailable";
      if (cmd.startsWith("plugin:macos-permissions|check_"))
        return !!document.body.dataset.granted;
      return null;
    },
    { shouldMockEvents: true },
  );
}
// Simulate a native preference round trip across fixture reloads.
const storedProfile = localStorage.getItem("fixture-profile");
useSettingsStore.setState((state) => ({
  settings: {
    ...state.settings,
    field_profile: storedProfile ? JSON.parse(storedProfile) : undefined,
  } as AppSettings,
}));
commands.changeFieldProfile = async (profile) => {
  localStorage.setItem("fixture-profile", JSON.stringify(profile));
  return { status: "ok", data: null };
};
createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18n}>
    {startup ? (
      <App />
    ) : (
      <>
        {" "}
        <Toaster /> <Workspace renderSettings={() => null} />{" "}
      </>
    )}
  </I18nextProvider>,
);
