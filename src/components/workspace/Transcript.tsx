import { SpeakerLight } from "./FirstLight";
import { notesChoice } from "./setupPlan";
import { Portrait } from "../field/Portrait";
import { selfKey, forgetLink, speakerAt } from "../field/speaker";
import { Scenery } from "../field/Scenery";
import {
  TranscriptVersions,
  ReplacementHistory,
  type ReviewControls,
} from "./TranscriptVersions";
import { captureMerge, revertMerge } from "./speakerUndo";
import { WorkProgress, WorkRail } from "./WorkProgress";
import { meetingTiming } from "./meetingTiming";
import type { WorkDetail } from "./progress";
import { SectionRail } from "../../ui/rare/SectionRail";
import { compactNotes } from "./setupStorage";
import meetingI18n from "i18next";
import { memo, useEffect, useRef, useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { convertFileSrc } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeft,
  ArrowUpRight,
  Mail,
  CalendarDays,
  Copy,
  Ellipsis,
  FileX2,
  Undo2,
  Download,
  Check,
  NotebookPen,
  Pencil,
  Plus,
  X,
  Play,
  LockKeyhole,
  Search,
  Bookmark,
  RotateCcw,
  Sparkles,
  Trash2,
  Users,
  FileText,
} from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  commands,
  type NoteItem,
  type NoteSection,
  type NotesSection,
  type PassageTicket,
} from "@/bindings";
import { toast } from "sonner";
import {
  api,
  busy,
  duration,
  NOTE_TEMPLATES,
  type Document,
  type NoteTemplate,
  type Notes,
} from "./api";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Dropdown } from "../ui/Dropdown";
import { SaveQueue } from "./saveQueue";
import { drafts } from "./drafts";
import { AudioPlayer } from "../ui/AudioPlayer";
import { LiveTranscript } from "./LiveTranscript";
import type { useRecordingFeed } from "./RecordingBar";
import { UserNotes, flushPrivateNotes } from "./UserNotes";
import { RecipePanel } from "./RecipePanel";
import {
  speechEngines,
  mixed,
  selectEngine,
  speakerEngines,
  speakerModel,
  parakeet,
} from "./meetingModels";
import { MeetingPrivacy } from "./MeetingPrivacy";
import { MeetingSeries } from "./MeetingSeries";
import { Avatar, Organizer } from "./Personal";
import { ScreenContext, type ScreenSnapshot } from "./ScreenContext";
import {
  NoteCitations,
  spokenSource,
  isShared,
  useSourceLabel,
  type Source,
} from "./NoteCitations";
import { MeetingDate } from "./MeetingDate";
import { reviewApi } from "./reviewApi";
import { AskPanel } from "./AskPanel";
import { FolderPicker, useFiling } from "./FolderPicker";
import { useSettingsStore } from "@/stores/settingsStore";
import { cloudCleanupProvider } from "@/lib/utils/privacy";
import { toastError } from "@/lib/utils/toastError";
import {
  canQuote,
  nextAction,
  SourceDraft,
  type DraftText,
} from "./SourceDraft";
import "./meetingPaper.css";

// Keep the other faces still when playback changes speaker or a search advances.
const SpeakerAvatar = memo(Avatar);

/** Names for the call apps a meeting can capture by itself. */
const CALL_APP_NAMES: Record<string, string> = {
  "us.zoom.xos": "Zoom",
  "com.microsoft.teams2": "Microsoft Teams",
  "com.microsoft.teams": "Microsoft Teams",
  "com.cisco.webexmeetingsapp": "Webex",
  "Cisco-Systems.Spark": "Webex",
  "com.apple.FaceTime": "FaceTime",
  "com.hnc.Discord": "Discord",
  "com.tinyspeck.slackmacgap": "Slack",
};

/** What a meeting recorded and how people were told, in one line. */
const consentSummary = (
  consent: import("@/bindings").ConsentRecord,
  t: (key: string, options?: Record<string, unknown>) => string,
) => {
  const capture = consent.capture;
  const parts = [
    capture.kind === "microphone"
      ? t("workspace.consentRecord.microphone")
      : capture.kind === "all_audio"
        ? t("workspace.consentRecord.allAudio")
        : t("workspace.consentRecord.app", {
            app: CALL_APP_NAMES[capture.bundle_id] ?? capture.bundle_id,
          }),
  ];
  if (
    consent.reminder_shown_at !== null &&
    consent.reminder_shown_at !== undefined
  )
    parts.push(t("workspace.consentRecord.reminder"));
  const copied = consent.heads_up_copied_at ?? [];
  if (copied.length)
    parts.push(
      t("workspace.consentRecord.headsUp", {
        time: new Date(copied[copied.length - 1] * 1000).toLocaleTimeString(
          [],
          { hour: "numeric", minute: "2-digit" },
        ),
      }),
    );
  return parts.join(" · ");
};

/** The open that last moved focus into a transcript. */
let focusedOpen = 0;

export function Transcript({
  document: initial,
  installed = [],
  onScene,
  progress,
  progressDetail,
  recordingControls,
  recordingSetup,
  recordingFeed,
  initialCaret,
  onVoiceSetup,
  onVersionChanged,
  inTrash,
  onBack,
  onUpdated,
  onSetupModels,
  saveBarrier,
  openAt = null,
  openSegment = null,
  focusNotes = false,
  openFiling = false,
  openToken = 0,
}: {
  document: Document;
  installed?: string[];
  onScene: (scene: number) => void;
  progress: number;
  progressDetail?: WorkDetail;
  recordingControls: (
    draft: () => Document,
    flush: () => Promise<boolean>,
    locked: boolean,
  ) => React.ReactNode;
  /** Preparing this note for recording keeps its editor and selection alive. */
  recordingSetup?: React.ReactNode;
  recordingFeed?: ReturnType<typeof useRecordingFeed>["feed"];
  initialCaret?: number;
  onVoiceSetup?: () => void;
  onVersionChanged: (doc: Document) => void;
  inTrash: boolean;
  /** Changes each time a document is opened, so focus moves into it once
   * per open rather than on every remount (stage changes remount). */
  openToken?: number;
  /** Start in "Your notes", e.g. right after the meeting starts. */
  focusNotes?: boolean;
  /** Open the primary folder picker once for a calendar filing request. */
  openFiling?: boolean;
  /** Seconds to start at, e.g. when a citation opened it. */
  openAt?: number | null;
  openSegment?: string | null;
  onBack: () => void;
  onUpdated: () => void;
  onSetupModels: (notes?: boolean) => void;
  saveBarrier: React.MutableRefObject<(() => Promise<boolean>) | null>;
}) {
  const { t } = useTranslation();
  const root = useRef<HTMLElement>(null);
  const notebook =
    initial.source === "meeting" &&
    initial.stage === "complete" &&
    !initial.audio_path &&
    !initial.segments.length;
  const capturing = initial.stage === "recording" || initial.stage === "paused";
  const writing = notebook || capturing;
  const setupOpen = notebook && !inTrash && !!recordingSetup;
  const wasSettingUp = useRef(setupOpen);
  const focusEditor = !inTrash && !openFiling && (notebook || focusNotes);
  useEffect(() => {
    const returning = wasSettingUp.current && !setupOpen;
    wasSettingUp.current = setupOpen;
    if (setupOpen || (!returning && openToken && focusedOpen === openToken))
      return;
    if (openToken) focusedOpen = openToken;
    if (openFiling && !inTrash) {
      // Use the same dropdown as a direct click. It owns option selection,
      // keyboard navigation and returning focus to its trigger on Escape.
      const picker = root.current?.querySelector<HTMLButtonElement>(
        '.ws-folder-picker button[aria-haspopup="listbox"]',
      );
      if (picker) {
        picker.focus();
        if (picker.getAttribute("aria-expanded") !== "true") picker.click();
        return;
      }
    }
    if (focusEditor) {
      // UserNotes handles the first asynchronous load. A cached note may
      // already have a ready editor when it opens again.
      root.current
        ?.querySelector<HTMLTextAreaElement>(".ws-user-notes textarea:enabled")
        ?.focus({ preventScroll: !returning });
    } else if (openToken && !root.current?.contains(document.activeElement))
      root.current?.focus({ preventScroll: true });
  }, [focusEditor, inTrash, openFiling, openToken, setupOpen]);
  const evidencePanel = useRef<HTMLElement>(null);
  const cloudProvider = cloudCleanupProvider(
    useSettingsStore((state) => state.settings),
  );
  const recovered = useRef(drafts.read(initial.id));
  const canRestore =
    !!recovered.current &&
    recovered.current.revision === initial.revision &&
    !busy(initial.stage);
  const [conflict, setConflict] = useState(!!recovered.current && !canRestore);
  // Filing isn't an edit to the transcript, so it's kept apart from `doc`.
  const filing = useFiling(initial.id, initial.folder ?? null, onUpdated);
  const [doc, setDoc] = useState(() =>
    canRestore
      ? {
          ...initial,
          title: recovered.current!.title,
          segments: recovered.current!.segments,
          speakers: recovered.current!.speakers,
          turns: recovered.current!.turns,
          notes: recovered.current!.notes,
          saved: recovered.current!.saved,
        }
      : initial,
  );
  const [loadNoteTools, setLoadNoteTools] = useState(false);
  const [resolving, setResolving] = useState(false);
  const locked = busy(doc.stage) || resolving;
  const [jobOptions, setJobOptions] = useState(initial.options);
  const [override, setNotesModel] = useState<string | null>(null);
  const notesModel = notesChoice(
    installed,
    override || initial.options.notes_model,
  );
  const [generateError, setGenerateError] = useState(false);
  const [notesTemplate, setNotesTemplate] = useState<NoteTemplate>(
    (initial.options.notes_template as NoteTemplate | null) ?? "general",
  );
  // A finished meeting opens on its notes; everything else on its transcript,
  // as does any transcript opened at a moment.
  const [tab, setTab] = useState(() =>
    !openSegment &&
    openAt === null &&
    (initial.source === "meeting" || meetingTiming.targets(initial.id)) &&
    initial.segments.length
      ? "notes"
      : "transcript",
  );
  useEffect(
    () =>
      meetingTiming.observed(initial, () => {
        const panel = root.current?.querySelector("#panel-notes");
        if (
          !panel?.isConnected ||
          !panel.getClientRects().length ||
          document.hidden ||
          tab !== "notes" ||
          inTrash ||
          conflict ||
          canRestore ||
          doc.revision !== initial.revision ||
          doc.attempt_id !== initial.attempt_id
        )
          return 0;
        return panel.querySelectorAll(".ws-note-item").length;
      }),
    [initial, doc, tab, inTrash, conflict, canRestore],
  );
  const [search, setSearch] = useState("");
  const findInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState("");
  const [playhead, setPlayhead] = useState(0);
  const lookup = useMemo(() => speakerAt(doc.segments), [doc.segments]);
  const [currentSpeaker, setCurrentSpeaker] = useState<string | null>(null);
  const [showList, listSpeakers] = useState(false);
  const [linkFailed, linkError] = useState(false);
  const [self, setSelf] = useState<string | null>(null);
  const attempt = doc.attempt_id ?? "";
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(selfKey(doc.id)) ?? "null");
      if (
        saved &&
        saved.attempt === attempt &&
        doc.speakers.some((s) => s.id === saved.id)
      )
        setSelf(saved.id);
      else {
        setSelf(null);
        forgetLink(doc.id);
      }
    } catch {
      setSelf(null);
    }
  }, [doc.id, attempt, doc.speakers]);
  function identify(id: string) {
    linkError(false);
    try {
      if (self === id) {
        forgetLink(doc.id);
        setSelf(null);
      } else {
        localStorage.setItem(selfKey(doc.id), JSON.stringify({ id, attempt }));
        setSelf(id);
      }
    } catch {
      linkError(true);
      toast.error(t("field.failed"));
    }
  }
  useEffect(() => {
    onScene(tab === "speakers" ? 5 : tab === "notes" || notebook ? 3 : 2);
  }, [tab, notebook, onScene]);
  useEffect(() => {
    setCurrentSpeaker(null);
  }, [doc.id, lookup]);
  const [playing, setPlaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [selectedTurns, setSelectedTurns] = useState<Set<string>>(new Set());
  const [copying, setCopying] = useState(false);
  const [follow, setFollow] = useState(false);
  const [segmentPage, setSegmentPage] = useState(() =>
    Math.max(
      0,
      Math.floor(initial.segments.findIndex((s) => s.id === openSegment) / 100),
    ),
  );
  // A library match should be readable even if there is no playable audio.
  // Focus that exact row without starting playback or seeking a neighbor.
  useEffect(() => {
    if (!openSegment) return;
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(`${initial.id}-${openSegment}`);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [initial.id, openSegment, openToken]);
  const [matchIndex, setMatchIndex] = useState(-1);
  const [screenSnapshot, setScreenSnapshot] = useState<ScreenSnapshot>();
  const sharedSources = useMemo(
    () =>
      screenSnapshot?.id === doc.id && screenSnapshot.revision === doc.revision
        ? screenSnapshot.evidence.filter(isShared)
        : [],
    [screenSnapshot, doc.id, doc.revision],
  );
  const [opened, setEvidence] = useState<Source | null>(null);
  const [composing, setComposing] = useState(false);
  const followUps = useRef(new Map<string, DraftText>());
  const [passage, highlight] = useState<string | null>(null);
  const evidence =
    opened && "kind" in opened && !sharedSources.includes(opened)
      ? null
      : opened;
  const sourceButton = useRef<HTMLButtonElement | null>(null);
  const labelSource = useSourceLabel();
  const sourceSegments = useMemo(
    () => new Map((tab === "notes" ? doc.segments : []).map((s) => [s.id, s])),
    [doc.segments, tab],
  );
  function jumpToSegment(id: string) {
    const index = doc.segments.findIndex((s) => s.id === id);
    if (index < 0) return;
    setEvidence(null);
    setComposing(false);
    setFollow(false);
    setSegmentPage(Math.floor(index / 100));
    highlight(id);
    setTab("transcript");
    requestAnimationFrame(() => {
      const row = document.getElementById(`${doc.id}-${id}`);
      if (!row || !root.current?.contains(row)) return;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "center" });
    });
  }
  useEffect(() => {
    if (evidence && !composing)
      evidencePanel.current?.focus({ preventScroll: true });
  }, [evidence, composing]);
  const compose = () => {
    // This also mounts the meeting's private editor for an explicit append.
    if (doc.source === "meeting") setTab("notes");
    setComposing(true);
  };
  const openSource = (
    source: Source,
    button: HTMLButtonElement,
    draft = false,
  ) => {
    sourceButton.current = button;
    setEvidence(source);
    if (draft) compose();
    else setComposing(false);
  };
  const closeSource = () => {
    setEvidence(null);
    setComposing(false);
    if (sourceButton.current?.isConnected)
      sourceButton.current.focus({ preventScroll: true });
    else if (evidence && "segment_id" in evidence)
      jumpToSegment(evidence.segment_id);
  };
  const citations = (item: Pick<NoteItem, "sources" | "evidence">) => (
    <NoteCitations
      item={item}
      segments={sourceSegments}
      timed={doc.history_id === null}
      revision={doc.revision}
      screens={sharedSources}
      onOpen={openSource}
    />
  );
  const [merge, setMerge] = useState<{ from: string; to: string } | null>(null);
  const [undoMerge, setUndoMerge] = useState<ReturnType<
    typeof captureMerge
  > | null>(null);
  const [playbackPath, setPlaybackPath] = useState<string | null>(null);
  useEffect(() => {
    if (capturing) return;
    let current = true;
    void api
      .playback(initial.id)
      .then((path) => {
        if (current) setPlaybackPath(path);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [initial.id, initial.audio_path, capturing]);
  const activeSegment = useRef<string | null>(null);
  const [speed, setSpeed] = useState("1");
  const [showOriginal, setShowOriginal] = useState(false);
  // "Add to dictionary": what the engine heard and how to write it.
  const [correction, setCorrection] = useState<{
    heard: string;
    write: string;
    replace: boolean;
  } | null>(null);
  const addCorrection = async () => {
    if (!correction) return;
    try {
      const entry = await api.addToDictionary(
        correction.replace ? correction.heard.trim() || null : null,
        correction.write.trim(),
      );
      void useSettingsStore.getState().refreshSettings();
      toast.success(t(`workspace.dictionary.added.${entry}`));
      setCorrection(null);
    } catch (error) {
      toastError(t("workspace.errors.addToDictionary"), error);
    }
  };
  const [hasUserNotes, setHasUserNotes] = useState(false);
  // A dictation keeps what the engine heard before AI cleanup. Offer it when
  // cleanup changed the text.
  const originalText =
    doc.source === "dictation" &&
    doc.segments.some((segment) => segment.original_text !== segment.text)
      ? doc.segments.map((segment) => segment.original_text).join("\n")
      : "";
  const [saveState, setSaveState] = useState("saved");
  const [privateSave, setPrivateSave] = useState("saved");
  const saving = [saveState, privateSave].includes("saveFailed")
    ? "saveFailed"
    : [saveState, privateSave].includes("saving")
      ? "saving"
      : "saved";
  const [exportFormat, setExportFormat] = useState<string | null>(null);
  const [exportContent, setExportContent] = useState({
    original_text: false,
    transcript: true,
    notes: false,
    speakers: true,
  });
  const [exportPreview, setExportPreview] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [remove, setRemove] = useState<"audio" | "all" | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const latest = useRef(initial);
  // A focus session represents one human edit. Autosaves can commit many
  // intermediate strings, but only a successful final save may teach a word.
  const spellingEdit = useRef<{
    id: string;
    before: string;
    receipt: Promise<PassageTicket | null>;
    changed: boolean;
    composing: boolean;
  }>();
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  const mounted = useRef(true);
  const queue = useRef<SaveQueue<Document>>();
  if (!queue.current)
    queue.current = new SaveQueue(async (next) => {
      const saved = await api.edit({
        id: next.id,
        expected_revision: latest.current.revision,
        pending_review: next.review_sources,
        title: next.title,
        segments: next.segments,
        speakers: next.speakers,
        notes: next.notes,
        turns: next.turns,
        saved: next.saved,
      });
      latest.current = saved;
      const pending = queue.current!.queued;
      if (pending) {
        pending.revision = saved.revision;
        drafts.write(pending);
      } else {
        drafts.remove(saved.id);
        if (mounted.current) setDoc(saved);
      }
      onUpdated();
    });
  const flush = async (): Promise<boolean> => {
    try {
      await queue.current!.flush();
      await flushPrivateNotes([initial.id]);
      if (mounted.current) {
        setSaveState("saved");
        setPrivateSave("saved");
      }
      return true;
    } catch (error) {
      if (mounted.current) setSaveState("saveFailed");
      toastError(t("workspace.errors.saveTranscript"), error);
      return false;
    }
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    if (!exportFormat) return;
    let current = true;
    setPreviewLoading(true);
    setExportPreview("");
    setPreviewError("");
    void (async () => {
      if (!(await flushRef.current()))
        throw new Error(t("workspace.saveFailed"));
      return api.exportPreview(initial.id, exportFormat, {
        ...exportContent,
        transcript:
          ["txt", "srt", "vtt"].includes(exportFormat) ||
          exportContent.transcript,
      });
    })()
      .then((text) => {
        if (current) setExportPreview(text);
      })
      .catch((error) => {
        if (current) setPreviewError(String(error));
      })
      .finally(() => {
        if (current) setPreviewLoading(false);
      });
    return () => {
      current = false;
    };
  }, [exportFormat, exportContent, initial.id, t]);
  useEffect(() => {
    const barrier = () => flushRef.current();
    saveBarrier.current = barrier;
    return () => {
      if (saveBarrier.current === barrier) saveBarrier.current = null;
    };
  }, [saveBarrier]);
  useEffect(() => {
    mounted.current = true;
    if (canRestore) {
      queue.current!.enqueue(doc);
      void flushRef.current();
    }
    return () => {
      mounted.current = false;
      clearTimeout(saveTimer.current);
      void flushRef.current();
    };
  }, []);
  const change = (next: Document) => {
    if (busy(next.stage) || resolving) return;
    setDoc(next);
    drafts.write({ ...next, revision: latest.current.revision });
    queue.current!.enqueue(next);
    setSaveState("saving");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flushRef.current(), 600);
  };
  const seek = (seconds: number) => {
    const index = doc.segments.findIndex(
      (s) => s.start <= seconds && s.end >= seconds,
    );
    if (index >= 0) setSegmentPage(Math.floor(index / 100));
    requestAnimationFrame(() => {
      const segment = doc.segments.find(
        (s) => s.start <= seconds && s.end >= seconds,
      );
      if (segment)
        document
          .getElementById(`${doc.id}-${segment.id}`)
          ?.scrollIntoView({ block: "center" });
    });
    if (audio.current) {
      audio.current.currentTime = seconds;
      void audio.current.play().catch(() => {});
    }
  };
  // Opened at a moment: go there once the recording can play.
  const pendingSeek = useRef(openAt);
  useEffect(() => {
    const at = pendingSeek.current;
    if (at === null || (doc.audio_path && !playbackPath)) return;
    pendingSeek.current = null;
    requestAnimationFrame(() => seek(at));
    // seek reads the latest render; only the recording's arrival matters here.
  }, [playbackPath]);
  const doExport = async (format: string) => {
    if (!(await flush())) return;
    try {
      const path = await save({
        defaultPath: `${latest.current.title.replace(/[/\\:]/g, "-")}.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      });
      if (path) {
        const options = {
          ...exportContent,
          transcript:
            ["txt", "srt", "vtt"].includes(format) || exportContent.transcript,
        };
        if (!(await flush())) return;
        if (
          (await api.exportPreview(doc.id, format, options)) !== exportPreview
        ) {
          toast.error(
            t(
              "workspace.editor.exportChanged",
              "The note changed. Review a new preview before exporting.",
            ),
          );
          return;
        }
        await api.export(doc.id, format, path, options, exportPreview);
        toast.success(t("workspace.exported"));
      }
    } catch (error) {
      toastError(t("workspace.errors.exportTranscript"), error);
    }
  };
  const runReview: ReviewControls["run"] = async (mutation) => {
    if (locked || conflict) return;
    setResolving(true);
    try {
      if (!(await flush())) return;
      await mutation(latest.current.revision);
      const updated = await api.get(doc.id);
      if (!mounted.current) return;
      latest.current = updated;
      setDoc(updated);
      setJobOptions(updated.options);
      setEvidence(null);
      setEditing(false);
      setSelectedTurns(new Set());
      onVersionChanged(updated);
      onUpdated();
    } catch (error) {
      toastError(
        t("workspace.versions.updateError", "Could not update the review"),
        error,
      );
    } finally {
      if (mounted.current) setResolving(false);
    }
  };
  const resolveNotes = async (
    accept: boolean,
    section: "summary" | "decisions" | "actions" | null = null,
  ) => {
    setResolving(true);
    try {
      if (!(await flush())) return;
      const updated = await api.resolveNotes(
        doc.id,
        accept,
        latest.current.revision,
        section,
      );
      latest.current = updated;
      setDoc(updated);
      onUpdated();
    } catch (error) {
      toastError(t("workspace.errors.updateNotes"), error);
    } finally {
      setResolving(false);
    }
  };
  const generateNotes = async (section: NotesSection | null = null) => {
    setGenerateError(false);
    if (!(await flush())) return;
    try {
      // A template shapes all of the notes, so only full runs change it.
      await api.retry(
        doc.id,
        true,
        notesModel,
        null,
        section,
        section ? null : notesTemplate,
      );
      onUpdated();
      onBack();
    } catch (error) {
      setGenerateError(true);
      toastError(t("workspace.errors.generateNotes"), error);
    }
  };
  const regenerateSection = (section: NotesSection) => (
    <button
      className="ws-secondary"
      disabled={locked || !!doc.notes_candidate}
      aria-label={`${t("workspace.regenerate")}: ${t(`workspace.${section}`)}`}
      onClick={() => void generateNotes(section)}
    >
      <RotateCcw size={14} />
      {t("workspace.regenerate")}
    </button>
  );
  const editNotes = (notes: Notes) =>
    change({ ...doc, notes: { ...notes, reviewed: false } });
  const sectionTitle = (section: NoteSection) =>
    t(`workspace.templates.sections.${section.id}`, {
      defaultValue: section.title,
    });
  /** The notes' item lists in order: summary, decisions (unless the template
   * leaves them out), then the template's own sections. */
  const itemSections = (notes: Notes) => [
    {
      key: "summary",
      title: t("workspace.summary"),
      items: notes.summary,
      regenerate: "summary" as NotesSection | null,
      update: (items: NoteItem[]) => editNotes({ ...notes, summary: items }),
    },
    ...(!notes.template || notes.decisions.length > 0
      ? [
          {
            key: "decisions",
            title: t("workspace.decisions"),
            items: notes.decisions,
            regenerate: "decisions" as NotesSection | null,
            update: (items: NoteItem[]) =>
              editNotes({ ...notes, decisions: items }),
          },
        ]
      : []),
    ...(notes.sections ?? []).map((section, position) => ({
      key: `section-${section.id}`,
      title: sectionTitle(section),
      items: section.items,
      regenerate: null as NotesSection | null,
      update: (items: NoteItem[]) =>
        editNotes({
          ...notes,
          sections: (notes.sections ?? []).map((s, i) =>
            i === position ? { ...s, items } : s,
          ),
        }),
    })),
  ];
  const query = search.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    const hits: number[] = [];
    if (query) {
      doc.segments.forEach((segment, index) => {
        if (segment.text.toLocaleLowerCase().includes(query)) hits.push(index);
      });
    }
    return hits;
  }, [doc.segments, query]);
  const clearFind = () => {
    setSearch("");
    setMatchIndex(-1);
    findInput.current?.focus();
  };
  const reviewItems = useMemo(() => {
    const pending = new Set(doc.review_sources);
    return doc.segments.flatMap((segment, index) => {
      const unclear = segment.text.includes(
        "[Translation unclear. Check audio.]",
      );
      return unclear || pending.has(segment.id)
        ? [{ segment, index, unclear }]
        : [];
    });
  }, [doc.review_sources, doc.segments]);
  const speakers = useMemo(() => {
    const names = new Map(doc.speakers.map((s) => [s.id, s.name]));
    const choices = doc.speakers.map((s) => ({ value: s.id, label: s.name }));
    return {
      names,
      choices,
      choicesWithUnknown: [
        { value: "", label: t("workspace.unknownSpeaker") },
        ...choices,
      ],
    };
  }, [doc.speakers, t]);
  const copySelection = editing && selectedTurns.size > 0;
  const lead =
    tab === "notes" && !locked && !inTrash && !conflict
      ? nextAction(
          doc,
          sourceSegments,
          self ? speakers.names.get(self) : undefined,
        )
      : undefined;
  const cited =
    evidence && "segment_id" in evidence
      ? doc.segments.find((s) => s.id === evidence.segment_id)
      : undefined;
  const draftSource =
    evidence &&
    "segment_id" in evidence &&
    !inTrash &&
    !locked &&
    !conflict &&
    canQuote(doc, evidence, cited)
      ? evidence
      : null;
  const byline = (id?: string | null) =>
    id &&
    speakers.names.has(id) && (
      <span className="a1-quoted-speaker">
        <SpeakerAvatar
          identity={doc.id + ":" + id}
          mine={self === id}
          size={28}
        />
        {speakers.names.get(id)}
      </span>
    );
  const draftLabel = t("a1Review.compose", "Draft follow-up");
  const sourceLabel = t("a1Review.source", "Check source");
  const copyTranscript = async () => {
    if (copying) return;
    // Only use the visible revision of spoken text. Never include the raw
    // recognition result, personal writing, screen evidence or generated notes.
    const lines: string[] = [];
    for (const segment of doc.segments) {
      if (copySelection && !selectedTurns.has(segment.id)) continue;
      const name = segment.speaker && speakers.names.get(segment.speaker);
      lines.push(name ? `${name}: ${segment.text}` : segment.text);
    }
    if (!lines.length) return;
    setCopying(true);
    try {
      await writeText(lines.join("\n"));
      toast.success(t("workspace.copied"));
    } catch (error) {
      toastError(t("workspace.errors.copyText"), error);
    } finally {
      setCopying(false);
    }
  };
  const visibleSegments = doc.segments.slice(
    segmentPage * 100,
    (segmentPage + 1) * 100,
  );
  const findMatch = (direction: number) => {
    if (!matches.length) return;
    const index =
      matchIndex < 0
        ? direction > 0
          ? 0
          : matches.length - 1
        : (matchIndex + direction + matches.length) % matches.length;
    setMatchIndex(index);
    // Find is for reading, including pasted turns that may have identical
    // timestamps. Jump by identity without starting audio behind the reader.
    const hit = matches[index];
    const target = doc.segments[hit];
    setSegmentPage(Math.floor(hit / 100));
    setFollow(false);
    requestAnimationFrame(() =>
      document
        .getElementById(doc.id + "-" + target.id)
        ?.scrollIntoView({ block: "center" }),
    );
  };
  const sections = tab === "notes" && doc.notes ? itemSections(doc.notes) : [];
  const railItems =
    sections.length >= 3
      ? [
          ...sections.map(({ key, title }) => ({ id: "notes-" + key, title })),
          { id: "notes-actions", title: t("workspace.actions") },
        ]
      : [];
  const playbackUpdate = (seconds: number) => {
    const nextSpeaker = lookup(seconds);
    setCurrentSpeaker(nextSpeaker);
    if (currentSpeaker !== nextSpeaker) setPlayhead(seconds);
    let left = 0,
      right = doc.segments.length - 1,
      index = -1;
    while (left <= right) {
      const mid = (left + right) >> 1;
      if (doc.segments[mid].start <= seconds) {
        index = mid;
        left = mid + 1;
      } else right = mid - 1;
    }
    const segment = doc.segments[index];
    const id = segment && seconds < segment.end ? segment.id : null;
    if (activeSegment.current !== id) {
      activeSegment.current = id;
      setPlayhead(seconds);
      if (follow && segment) {
        setSegmentPage(Math.floor(index / 100));
        requestAnimationFrame(() =>
          document
            .getElementById(`${doc.id}-${segment.id}`)
            ?.scrollIntoView({ block: "center" }),
        );
      }
    }
  };
  const meetingDate = (
    <span className="ws-detail-date">
      <CalendarDays size={14} aria-hidden />
      <MeetingDate
        created={doc.created_at}
        date={doc.meeting_date}
        editable={
          !locked &&
          !inTrash &&
          doc.stage === "complete" &&
          doc.source !== "dictation"
        }
        onSave={async (next) => {
          if (!(await flush())) return false;
          await reviewApi.meetingDate(
            doc.id,
            latest.current.revision,
            doc.meeting_date ?? null,
            next,
          );
          if (mounted.current) {
            latest.current = { ...latest.current, meeting_date: next };
            setDoc((current) => ({ ...current, meeting_date: next }));
            onVersionChanged(latest.current);
            onUpdated();
          }
          return true;
        }}
      />
    </span>
  );
  const deleteButton = (
    <button
      className="ws-icon-button ws-delete-document"
      aria-label={t("workspace.delete")}
      title={t("workspace.delete")}
      onClick={() => setRemove("all")}
      disabled={locked}
    >
      <FileX2 size={16} aria-hidden />
    </button>
  );
  const trashLabel = inTrash
    ? t("workspace.personal.restore")
    : t("workspace.editor.moveToTrash", "Move to Trash");
  const documentTools = (
    <>
      <button
        className="ws-icon-button"
        aria-label={t("workspace.saved")}
        title={t("workspace.saved")}
        aria-pressed={doc.saved}
        disabled={locked}
        onClick={() => change({ ...doc, saved: !doc.saved })}
      >
        <Bookmark size={17} fill={doc.saved ? "currentColor" : "none"} />
      </button>
      {!locked && doc.source !== "dictation" && (
        <button
          className="ws-icon-button"
          aria-label={trashLabel}
          title={trashLabel}
          onClick={async () => {
            if (!(await flush())) return;
            try {
              await api.trash(doc.id, !inTrash);
              onBack();
            } catch (e) {
              toast.error(String(e));
            }
          }}
        >
          {inTrash ? (
            <Undo2 size={16} aria-hidden />
          ) : (
            <Trash2 size={16} aria-hidden />
          )}
        </button>
      )}
      <div className="ws-export">
        <Download size={16} aria-hidden="true" />
        <Dropdown
          selectedValue={null}
          placeholder={t("workspace.export")}
          ariaLabel={t("workspace.export")}
          options={(doc.history_id || notebook
            ? ["txt", "md", "json"]
            : ["txt", "md", "srt", "vtt", "json"]
          ).map((f) => ({
            value: f,
            label: f.toUpperCase(),
          }))}
          onSelect={(value) => {
            setExportContent({
              original_text: false,
              transcript: true,
              notes: false,
              speakers: true,
            });
            setExportFormat(value);
          }}
        />
      </div>
    </>
  );
  return (
    <article
      data-notebook={writing || undefined}
      data-setting-up={setupOpen || undefined}
      data-live-note={capturing || undefined}
      className={`ws-transcript ${doc.source !== "dictation" ? "personal-reading" : ""}`}
      ref={root}
      tabIndex={-1}
      aria-label={initial.title || t("workspace.title")}
      onKeyDown={(event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "f" &&
          !event.altKey &&
          !event.shiftKey &&
          findInput.current &&
          event.currentTarget.contains(event.target as Node)
        ) {
          event.preventDefault();
          findInput.current.focus();
          findInput.current.select();
        }
      }}
    >
      {conflict && (
        <div className="ws-alert" role="alert">
          <p>{t("workspace.draftConflict")}</p>
          <button
            disabled={locked}
            onClick={() => {
              const draft = recovered.current;
              if (draft) {
                change({
                  ...doc,
                  title: draft.title,
                  segments: doc.segments.map((s) => ({
                    ...s,
                    text:
                      draft.segments.find((d) => d.id === s.id)?.text ?? s.text,
                  })),
                });
              }
              setConflict(false);
            }}
          >
            {t("workspace.recoverDraft")}
          </button>
          <button
            onClick={async () => {
              try {
                await drafts.discard(doc.id);
                setConflict(false);
              } catch (error) {
                toastError(t("workspace.errors.discardDraft"), error);
              }
            }}
          >
            {t("workspace.keepSaved")}
          </button>
        </div>
      )}
      <div className="ws-toolbar">
        <button
          className="ws-icon-button ws-detail-back"
          title={t("workspace.back")}
          aria-label={t("workspace.back")}
          onClick={async () => {
            if (await flush()) onBack();
          }}
        >
          <ArrowLeft size={18} aria-hidden />
        </button>
        <span className="ws-save-state" role="status" data-save={saving}>
          {saving === "saved" && <Check aria-hidden size={13} />}
          {t(`workspace.${saving}`)}
        </span>
        {saveState === "saveFailed" && (
          <button onClick={() => void flush()}>{t("workspace.retry")}</button>
        )}
        {!writing && documentTools}
        {!writing && deleteButton}
      </div>
      <div className="fn-meeting-title">
        <input
          className="ws-title-input"
          dir="auto"
          aria-label={t("workspace.title")}
          placeholder={notebook ? t("workspace.meetingTitle") : undefined}
          title={doc.title}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.nativeEvent.isComposing &&
              notebook
            ) {
              root.current
                ?.querySelector<HTMLTextAreaElement>(
                  ".ws-user-notes textarea:enabled",
                )
                ?.focus();
            }
          }}
          value={doc.title}
          disabled={locked}
          onChange={(e) => change({ ...doc, title: e.target.value })}
        />
        {doc.speakers.length > 0 ? (
          <div className="fn-cast">
            {doc.speakers.slice(0, 4).map((s) => (
              <SpeakerAvatar
                key={s.id}
                identity={doc.id + ":" + s.id}
                mine={self === s.id}
                size={48}
                interactive
                label={s.name}
                speaking={playing && currentSpeaker === s.id}
              />
            ))}
          </div>
        ) : writing ? (
          <span className="a1-margin-valley" aria-hidden />
        ) : (
          <Scenery scene={tab === "notes" ? 3 : 2} />
        )}
      </div>
      {!writing && (
        <p className="ws-meta ws-meeting-meta">
          <span>{t(`workspace.source.${doc.source}`)}</span>
          {meetingDate}
          {doc.duration > 0 && <span>{duration(doc.duration)}</span>}
          {/* A dictation may have been cleaned up by a cloud provider. */}
          {(doc.source !== "dictation" || !cloudProvider) && (
            <span>
              <LockKeyhole size={12} aria-hidden />
              {t("workspace.localOnly")}
            </span>
          )}
        </p>
      )}
      {doc.consent && (
        <p className="ws-meta ws-consent-record">
          {consentSummary(doc.consent, t)}
        </p>
      )}
      <div className="personal-filing">
        {writing && meetingDate}
        {(!writing || openFiling) && !inTrash && (
          <FolderPicker filing={filing} />
        )}
        {notebook &&
          !setupOpen &&
          !inTrash &&
          recordingControls(() => latest.current, flush, locked)}
        {writing && (
          <details
            className="ws-note-more"
            onToggle={(event) => {
              if (event.currentTarget.open) setLoadNoteTools(true);
            }}
          >
            <summary
              title={t("workspace.editor.more", "More options")}
              aria-label={t("workspace.editor.more", "More options")}
            >
              <Ellipsis size={17} aria-hidden />
            </summary>
            {loadNoteTools && (
              <div>
                {documentTools}
                {capturing && (
                  <MeetingPrivacy
                    doc={doc}
                    locked
                    flush={flush}
                    onChanged={onUpdated}
                  />
                )}
                {!openFiling && !inTrash && <FolderPicker filing={filing} />}
                {!inTrash && (
                  <>
                    <Organizer
                      id={doc.id}
                      filing={filing}
                      onUpdated={onUpdated}
                    />
                    <MeetingSeries id={doc.id} onUpdated={filing.refresh} />
                  </>
                )}
                {deleteButton}
              </div>
            )}
          </details>
        )}
        {!writing && !inTrash && doc.source !== "dictation" && (
          <Organizer id={doc.id} filing={filing} onUpdated={onUpdated} />
        )}
        {!writing && doc.source !== "dictation" && (
          <MeetingPrivacy
            doc={doc}
            locked={locked || inTrash}
            flush={flush}
            onChanged={() => {
              onBack();
              onUpdated();
            }}
          />
        )}
        {!writing && !inTrash && doc.source === "meeting" && (
          <MeetingSeries id={doc.id} onUpdated={filing.refresh} />
        )}
      </div>
      {doc.source === "meeting" && !notebook && (
        <ScreenContext
          onSources={setScreenSnapshot}
          revision={doc.revision}
          documentId={doc.id}
          live={doc.stage === "recording" || doc.stage === "paused"}
          paused={doc.stage === "paused"}
          speakers={doc.speakers}
          locked={locked || !!conflict || inTrash}
          onReview={inTrash || capturing ? undefined : runReview}
          onSeek={playbackPath ? seek : undefined}
          onRename={
            locked || conflict || inTrash
              ? undefined
              : (id, name) => {
                  if (!locked)
                    change({
                      ...doc,
                      speakers: doc.speakers.map((s) =>
                        s.id === id ? { ...s, name } : s,
                      ),
                    });
                }
          }
        />
      )}
      {doc.source === "dictation" && (
        <div className="ws-original">
          <div className="ws-review-controls">
            {originalText && (
              <>
                <button
                  className="ws-text-button"
                  aria-expanded={showOriginal}
                  onClick={() => setShowOriginal(!showOriginal)}
                >
                  {t(
                    showOriginal
                      ? "workspace.hideOriginal"
                      : "workspace.showOriginal",
                  )}
                </button>
                <button
                  className="ws-text-button"
                  onClick={() =>
                    writeText(originalText)
                      .then(() => toast.success(t("workspace.copiedOriginal")))
                      .catch((error) =>
                        toastError(t("workspace.errors.copyOriginal"), error),
                      )
                  }
                >
                  {t("workspace.copyOriginal")}
                </button>
              </>
            )}
            <button
              className="ws-text-button"
              aria-expanded={correction !== null}
              onClick={() => {
                if (correction) return setCorrection(null);
                // Start from the words the person selected, if any.
                const selected = window.getSelection()?.toString().trim() ?? "";
                setCorrection({
                  heard: selected,
                  write: selected,
                  replace: false,
                });
              }}
            >
              {t("workspace.dictionary.add")}
            </button>
          </div>
          {showOriginal && (
            <blockquote dir="auto" aria-label={t("workspace.originalLabel")}>
              {originalText}
            </blockquote>
          )}
          {correction && (
            <form
              className="ws-form-grid ws-dictionary-form"
              onSubmit={(event) => {
                event.preventDefault();
                void addCorrection();
              }}
            >
              <label>
                <span className="ws-field-label">
                  {t("workspace.dictionary.heard")}
                  <small>{t("workspace.dictionary.heardHelp")}</small>
                </span>
                <input
                  dir="auto"
                  value={correction.heard}
                  maxLength={100}
                  onChange={(event) =>
                    setCorrection({ ...correction, heard: event.target.value })
                  }
                />
              </label>
              <label>
                <span className="ws-field-label">
                  {t("workspace.dictionary.write")}
                  <small>{t("workspace.dictionary.writeHelp")}</small>
                </span>
                <input
                  dir="auto"
                  autoFocus
                  value={correction.write}
                  maxLength={100}
                  onChange={(event) =>
                    setCorrection({ ...correction, write: event.target.value })
                  }
                />
              </label>
              {correction.heard.trim() &&
                correction.heard.trim() !== correction.write.trim() && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={correction.replace}
                      onChange={(event) =>
                        setCorrection({
                          ...correction,
                          replace: event.target.checked,
                        })
                      }
                    />
                    {t("workspace.dictionary.replace")}
                  </label>
                )}
              <div className="ws-review-controls">
                <button
                  type="submit"
                  className="ws-primary"
                  disabled={!correction.write.trim()}
                >
                  {t("workspace.dictionary.save")}
                </button>
                <button
                  type="button"
                  className="ws-text-button"
                  onClick={() => setCorrection(null)}
                >
                  {t("workspace.cancel")}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      {(doc.error ||
        ["failed", "cancelled", "interrupted"].includes(doc.stage)) && (
        <div role="alert" className="ws-alert">
          <p>{doc.error ?? t(`workspace.stage.${doc.stage}`)}</p>
          <details>
            <summary>{t("workspace.processing")}</summary>
            <div className="ws-form-grid">
              <Dropdown
                ariaLabel={t("workspace.transcriptionModel")}
                disabled={doc.segments.length > 0}
                selectedValue={jobOptions.model}
                options={[
                  ...speechEngines,
                  { value: parakeet, label: "Parakeet v3" },
                  { value: "qwen3-asr", label: "Qwen3 ASR · 1.7B" },
                  { value: "large", label: "Whisper large-v3" },
                  {
                    value: "native",
                    label: t("workspace.currentDictationModel"),
                  },
                ]}
                onSelect={(model) =>
                  setJobOptions(selectEngine(jobOptions, model))
                }
              />
              <label>
                <input
                  type="checkbox"
                  disabled={mixed(jobOptions.model)}
                  checked={jobOptions.speakers}
                  onChange={(event) =>
                    setJobOptions({
                      ...jobOptions,
                      speakers: event.target.checked,
                    })
                  }
                />
                {t("workspace.detectSpeakers")}
              </label>
              {jobOptions.speakers && (
                <Dropdown
                  ariaLabel={t("meetingModels.speakers")}
                  selectedValue={jobOptions.speaker_model ?? "nemotron-3"}
                  options={[...speakerEngines]}
                  onSelect={(id) =>
                    setJobOptions({
                      ...jobOptions,
                      speaker_model: speakerModel(id),
                    })
                  }
                />
              )}
              <Dropdown
                ariaLabel={t("workspace.localNotes")}
                selectedValue={jobOptions.notes_model ?? ""}
                options={[
                  { value: "", label: t("workspace.noAutomaticNotes") },
                  { ...compactNotes, label: t("meetingModels.quick") },
                  { value: "qwen3.5-9b", label: t("meetingModels.detailed") },
                  { value: "qwen3.6-27b", label: t("workspace.notesModel27") },
                ]}
                onSelect={(model) =>
                  setJobOptions({ ...jobOptions, notes_model: model || null })
                }
              />
            </div>
          </details>
          <button
            disabled={locked || (!doc.audio_path && !doc.segments.length)}
            onClick={async () => {
              if (!(await flush())) return;
              try {
                await api.configure(doc.id, jobOptions);
                await api.retry(doc.id);
                onUpdated();
                onBack();
              } catch (e) {
                toastError(t("workspace.errors.startProcessing"), e);
              }
            }}
          >
            {t("workspace.retry")}
          </button>
          <button
            onClick={async () => {
              if (await flush()) onSetupModels();
            }}
          >
            {t("workspace.setupModels")}
          </button>
        </div>
      )}
      {!inTrash &&
        doc.source !== "dictation" &&
        doc.stage === "complete" &&
        doc.audio_path &&
        doc.segments.length > 0 &&
        !doc.segments.some((s) => s.original_text === "[Redacted]") && (
          <TranscriptVersions
            doc={doc}
            locked={locked || conflict}
            run={runReview}
            seek={seek}
            setup={() => {
              void flush().then((ok) => ok && onSetupModels());
            }}
          />
        )}
      {busy(doc.stage) &&
        doc.stage !== "recording" &&
        doc.stage !== "paused" && (
          <div className="ws-alert">
            <WorkRail doc={doc} progress={progress} work={progressDetail} />
            {["diarizing", "transcribing", "notes"].includes(doc.stage) && (
              <div>
                <WorkProgress
                  detailed
                  key={doc.attempt_id}
                  work={progressDetail}
                  progress={progress}
                  fallback={
                    ["indic-flex", "maya", "trelis"].includes(
                      doc.options.model,
                    ) && doc.stage !== "notes"
                      ? doc.stage === "diarizing"
                        ? "Nemotron 3"
                        : progress >= 0.75
                          ? t("workspace.englishTranslation")
                          : (
                              {
                                "indic-flex": "Indic-Transcribe Flex",
                                maya: "Maya",
                                trelis: "Trelis Whisper",
                              } as Record<string, string>
                            )[doc.options.model]
                      : doc.stage === "notes"
                        ? doc.options.notes_model
                        : doc.options.model
                  }
                />
                <p className="ws-capability-note">
                  {t(
                    "setupFix.leave",
                    "You can leave this screen. Keep SilkScribe open while it works on your Mac.",
                  )}
                </p>
                <progress
                  aria-label={meetingI18n.t(
                    "workspace.personal.localProcessing",
                  )}
                  max={1}
                  value={
                    progressDetail?.done === 0
                      ? undefined
                      : progress || undefined
                  }
                />
              </div>
            )}
          </div>
        )}
      {!capturing && doc.audio_path && (
        <div
          className="ws-player"
          onPlaying={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onWaiting={() => setPlaying(false)}
        >
          {!!doc.speakers.length && (
            <div className="fn-listening">
              {currentSpeaker && speakers.names.has(currentSpeaker) ? (
                <>
                  <SpeakerAvatar
                    key={currentSpeaker}
                    identity={doc.id + ":" + currentSpeaker}
                    mine={currentSpeaker === self}
                    size={58}
                    interactive
                    label={speakers.names.get(currentSpeaker)}
                    speaking={playing}
                  />
                  <span dir="auto">{speakers.names.get(currentSpeaker)}</span>
                </>
              ) : (
                <div className="fn-group">
                  {doc.speakers.slice(0, 3).map((s) => (
                    <SpeakerAvatar
                      key={s.id}
                      identity={doc.id + ":" + s.id}
                      mine={self === s.id}
                      size={34}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          <AudioPlayer
            className="ws-player-transport"
            src={playbackPath ? convertFileSrc(playbackPath) : undefined}
            mediaRef={audio}
            playbackRate={Number(speed)}
            onTimeChange={playbackUpdate}
          />
          <Dropdown
            ariaLabel={t("workspace.speed")}
            selectedValue={speed}
            options={["0.75", "1", "1.25", "1.5", "2"].map((v) => ({
              value: v,
              label: `${v}\u00d7`,
            }))}
            onSelect={setSpeed}
          />
          <button
            className="ws-text-button"
            disabled={locked}
            onClick={() => setRemove("audio")}
          >
            {t("workspace.deleteAudio")}
          </button>
        </div>
      )}
      {(doc.stage_errors ?? []).map((issue, index) => (
        <div className="ws-alert" role="status" key={index}>
          <strong>{t("workspace.transcriptReadyWarning")}</strong>
          <p>{issue.message}</p>
          <button
            disabled={locked || (issue.stage !== "notes" && !doc.audio_path)}
            onClick={async () => {
              if (!(await flush())) return;
              try {
                await api.retry(
                  doc.id,
                  issue.stage === "notes",
                  issue.stage === "notes" ? notesModel : null,
                  issue.stage,
                );
                onUpdated();
                onBack();
              } catch (error) {
                toastError(t("workspace.errors.startProcessing"), error);
              }
            }}
          >
            {t("workspace.retryEnhancement")}
          </button>
          <button
            onClick={async () => {
              if (await flush()) onSetupModels();
            }}
          >
            {t("workspace.setupModels")}
          </button>
          <button
            disabled={locked}
            onClick={async () => {
              if (!(await flush())) return;
              try {
                await api.configure(doc.id, {
                  ...doc.options,
                  speakers:
                    issue.stage === "diarizing" ? false : doc.options.speakers,
                  notes_model:
                    issue.stage === "notes" ? null : doc.options.notes_model,
                });
                await api.retry(doc.id);
                onUpdated();
                onBack();
              } catch (error) {
                toastError(t("workspace.errors.startProcessing"), error);
              }
            }}
          >
            {t("workspace.skipEnhancement")}
          </button>
        </div>
      ))}
      {!!doc.segments.length && (
        <>
          {" "}
          {reviewItems.length > 0 && (
            <details className="ws-source-review">
              <summary>
                {t("workspace.checkDetails")} · {reviewItems.length}
              </summary>
              <ul>
                {reviewItems.map(({ segment, index, unclear }) => (
                  <li key={segment.id}>
                    <button
                      className="ws-timestamp"
                      disabled={!doc.audio_path}
                      onClick={() => {
                        setTab("transcript");
                        seek(segment.start);
                      }}
                    >
                      {duration(segment.start)}
                    </button>
                    <span>
                      {t(
                        unclear
                          ? "workspace.checkTranslation"
                          : "workspace.checkClaim",
                      )}
                    </span>
                    <button
                      className="ws-text-button"
                      disabled={locked}
                      onClick={() => {
                        setSegmentPage(Math.floor(index / 100));
                        setTab("transcript");
                        setEditing(true);
                        requestAnimationFrame(() => {
                          const field = document
                            .getElementById(doc.id + "-" + segment.id)
                            ?.querySelector("textarea");
                          field?.focus();
                          field?.select();
                        });
                      }}
                    >
                      {t("workspace.editTranscript")}
                    </button>
                    {!unclear && (
                      <button
                        className="ws-text-button"
                        disabled={locked}
                        onClick={() =>
                          change({
                            ...doc,
                            review_sources: doc.review_sources?.filter(
                              (id) => id !== segment.id,
                            ),
                          })
                        }
                      >
                        {t("workspace.keepTurn")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="ws-view-switcher">
            <div
              className="ws-tabs"
              role="tablist"
              aria-label={t("workspace.documentViews")}
            >
              {["transcript", "notes", "speakers"].map((view) => (
                <button
                  key={view}
                  role="tab"
                  aria-selected={tab === view}
                  id={`tab-${view}`}
                  aria-controls={`panel-${view}`}
                  tabIndex={tab === view ? 0 : -1}
                  onKeyDown={(e) => {
                    const views = ["transcript", "notes", "speakers"];
                    let index = views.indexOf(view);
                    const rtl = document.documentElement.dir === "rtl";
                    if (e.key === "ArrowRight")
                      index = (index + (rtl ? 2 : 1)) % 3;
                    else if (e.key === "ArrowLeft")
                      index = (index + (rtl ? 1 : 2)) % 3;
                    else if (e.key === "Home") index = 0;
                    else if (e.key === "End") index = 2;
                    else return;
                    e.preventDefault();
                    setTab(views[index]);
                    // Tab buttons persist between panels. Move synchronously
                    // so an earlier keypress cannot take focus back next frame.
                    document.getElementById(`tab-${views[index]}`)?.focus();
                  }}
                  onClick={() => setTab(view)}
                >
                  {view === "speakers" ? (
                    <Users size={16} />
                  ) : view === "notes" ? (
                    <NotebookPen size={16} />
                  ) : (
                    <FileText size={16} />
                  )}
                  {t(`workspace.${view}`)}
                  {view === "speakers" && doc.speakers.length > 0 && (
                    <span aria-hidden="true">{doc.speakers.length}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="ws-review-controls">
              <button
                className="ws-secondary"
                disabled={locked}
                aria-pressed={editing && tab === "transcript"}
                onClick={() => {
                  setTab("transcript");
                  if (editing && tab === "transcript")
                    setSelectedTurns(new Set());
                  setEditing(tab !== "transcript" || !editing);
                }}
              >
                {editing && tab === "transcript" ? (
                  <Check size={14} aria-hidden />
                ) : (
                  <Pencil size={14} aria-hidden />
                )}
                {t(
                  editing && tab === "transcript"
                    ? "workspace.finishEditing"
                    : "workspace.editTranscript",
                )}
              </button>
              {doc.audio_path && (
                <button
                  className="ws-text-button"
                  aria-pressed={follow}
                  onClick={() => setFollow(!follow)}
                >
                  {t("workspace.followPlayback")}
                </button>
              )}
            </div>
          </div>
        </>
      )}
      {tab === "transcript" && (
        <section
          id="panel-transcript"
          role={doc.segments.length ? "tabpanel" : "region"}
          aria-labelledby={doc.segments.length ? "tab-transcript" : undefined}
          aria-label={
            !doc.segments.length
              ? t("a1Review.notebook", "Meeting notebook")
              : undefined
          }
        >
          {!!doc.segments.length && (
            <div className="ws-transcript-tools">
              <div className="ws-search">
                <Search size={16} aria-hidden />
                <input
                  ref={findInput}
                  value={search}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Enter") {
                      event.preventDefault();
                      findMatch(event.shiftKey ? -1 : 1);
                    } else if (event.key === "Escape" && search) {
                      event.preventDefault();
                      event.stopPropagation();
                      clearFind();
                    }
                  }}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setMatchIndex(-1);
                  }}
                  placeholder={t("workspace.searchTranscript")}
                  aria-label={t("workspace.searchTranscript")}
                />
                {search && (
                  <button
                    className="ws-icon-button"
                    aria-label={t("workspace.clearSearch")}
                    onClick={clearFind}
                  >
                    <X aria-hidden size={15} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="ws-secondary ws-copy-transcript"
                disabled={copying}
                onClick={() => void copyTranscript()}
              >
                <Copy size={14} aria-hidden />
                {copySelection
                  ? t("workspace.editor.copyPassages", "Copy selected passages")
                  : t("workspace.editor.copyTranscript", "Copy transcript")}
              </button>
            </div>
          )}
          {query && (
            <div className="ws-find-controls">
              <span role="status">
                {matches[matchIndex] !== undefined && `${matchIndex + 1} / `}
                {t("workspace.matchCount", { count: matches.length })}
              </span>
              <button disabled={!matches.length} onClick={() => findMatch(-1)}>
                {t("workspace.previous")}
              </button>
              <button disabled={!matches.length} onClick={() => findMatch(1)}>
                {t("workspace.next")}
              </button>
            </div>
          )}
          {!doc.segments.length && (
            <div
              className={
                doc.source === "meeting"
                  ? doc.stage === "complete"
                    ? setupOpen
                      ? "personal-notebook a1-recording-layout"
                      : "personal-notebook"
                    : "ws-live-layout"
                  : undefined
              }
            >
              {doc.source === "meeting" && (
                <UserNotes
                  documentId={doc.id}
                  autoFocus={focusEditor && !setupOpen}
                  initialCaret={initialCaret}
                  onSaveState={setPrivateSave}
                  onVoiceSetup={inTrash ? undefined : onVoiceSetup}
                  recording={capturing}
                  quiet={writing}
                />
              )}
              {setupOpen && recordingSetup}
              {!(doc.stage === "complete" && !doc.audio_path) && (
                <LiveTranscript
                  onPreview={setPreview}
                  documentId={doc.id}
                  stored={doc.live_segments}
                  live={doc.stage === "recording" || doc.stage === "paused"}
                  paused={doc.stage === "paused"}
                  feed={capturing ? recordingFeed : undefined}
                />
              )}
              {doc.stage === "complete" && !doc.audio_path && (
                <details className="note-ask">
                  <summary>{t("capture.ask", "Ask this meeting")}</summary>{" "}
                  <AskPanel
                    documentId={doc.id}
                    onOpen={(_, at) => {
                      if (at !== null) seek(at);
                    }}
                    onSetupEngine={onSetupModels}
                    shortcut="/"
                  />
                </details>
              )}
              {(doc.stage === "recording" || doc.stage === "paused") &&
                preview && (
                  <AskPanel
                    documentId={doc.id}
                    onOpen={(_, start) => {
                      if (start !== null) seek(start);
                    }}
                    onSetupEngine={onSetupModels}
                    shortcut="/"
                    livePreview={preview}
                  />
                )}
            </div>
          )}
          <div className="ws-segments">
            {editing && (
              <div className="ws-bulk-speakers">
                <button
                  disabled={locked}
                  onClick={() =>
                    setSelectedTurns(new Set(visibleSegments.map((s) => s.id)))
                  }
                >
                  {t("workspace.selectPage")}
                </button>
                <button
                  disabled={!selectedTurns.size}
                  onClick={() => setSelectedTurns(new Set())}
                >
                  {t("workspace.clearSelection")}
                </button>
                <span role="status">
                  {t("workspace.selectedTurns")}: {selectedTurns.size}
                </span>
                {doc.speakers.length > 0 && (
                  <Dropdown
                    ariaLabel={t("workspace.assignSelectedSpeaker")}
                    disabled={locked || !selectedTurns.size}
                    selectedValue={null}
                    placeholder={t("workspace.assignSelectedSpeaker")}
                    options={speakers.choices}
                    onSelect={(speaker) => {
                      change({
                        ...doc,
                        segments: doc.segments.map((s) =>
                          selectedTurns.has(s.id) ? { ...s, speaker } : s,
                        ),
                      });
                      setSelectedTurns(new Set());
                    }}
                  />
                )}
              </div>
            )}
            {visibleSegments.map((segment) => (
              <div
                key={segment.id}
                id={`${doc.id}-${segment.id}`}
                tabIndex={
                  segment.id === openSegment || segment.id === passage
                    ? -1
                    : undefined
                }
                data-library-match={segment.id === openSegment || undefined}
                data-passage={segment.id === passage || undefined}
                data-find-current={
                  doc.segments[matches[matchIndex]] === segment || undefined
                }
                className={`ws-segment ${playing && playhead >= segment.start && playhead < segment.end ? "is-playing" : ""}`}
              >
                <button
                  className="ws-timestamp"
                  onClick={() => seek(segment.start)}
                  disabled={!doc.audio_path}
                >
                  {duration(segment.start)}
                </button>
                <button
                  className="ws-evidence-trigger"
                  aria-label={t("workspace.evidence")}
                  title={t("workspace.evidence")}
                  onClick={(e) => {
                    const source = spokenSource(
                      segment.id,
                      segment,
                      doc.history_id === null,
                      doc.revision,
                    );
                    if (source) openSource(source, e.currentTarget);
                  }}
                >
                  <FileText size={14} />
                </button>
                <div className="ws-segment-content">
                  {(segment.id === passage || segment.id === openSegment) &&
                    !editing &&
                    !locked &&
                    !inTrash &&
                    !conflict &&
                    doc.source !== "dictation" && (
                      <div className="a1-passage-action">
                        <button
                          type="button"
                          className="ws-text-button"
                          onClick={(event) => {
                            const source = spokenSource(
                              segment.id,
                              segment,
                              doc.history_id === null,
                              doc.revision,
                            );
                            if (source) openSource(source, event.currentTarget);
                          }}
                        >
                          {sourceLabel} <ArrowUpRight size={14} aria-hidden />
                        </button>
                      </div>
                    )}
                  {editing && (
                    <label className="ws-turn-selection">
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={selectedTurns.has(segment.id)}
                        onChange={(event) =>
                          setSelectedTurns((previous) => {
                            const next = new Set(previous);
                            if (event.target.checked) next.add(segment.id);
                            else next.delete(segment.id);
                            return next;
                          })
                        }
                      />
                      {t("workspace.selectTurn", {
                        time: duration(segment.start),
                      })}
                    </label>
                  )}
                  {doc.speakers.length > 0 && editing && (
                    <Dropdown
                      ariaLabel={t("workspace.speaker")}
                      disabled={locked}
                      selectedValue={segment.speaker ?? ""}
                      options={speakers.choicesWithUnknown}
                      onSelect={(value) =>
                        change({
                          ...doc,
                          segments: doc.segments.map((s) =>
                            s.id === segment.id
                              ? { ...s, speaker: value || null }
                              : s,
                          ),
                        })
                      }
                    />
                  )}
                  {!editing && (
                    <div className="ws-reading-turn">
                      {segment.speaker && (
                        <SpeakerAvatar
                          identity={doc.id + ":" + segment.speaker}
                          mine={self === segment.speaker}
                          speaking={
                            playing &&
                            currentSpeaker === segment.speaker &&
                            playhead >= segment.start &&
                            playhead < segment.end
                          }
                        />
                      )}
                      {segment.speaker && (
                        <strong>
                          {speakers.names.get(segment.speaker) ??
                            t("workspace.unknownSpeaker")}
                        </strong>
                      )}
                      <p
                        dir="auto"
                        className={
                          query &&
                          segment.text.toLocaleLowerCase().includes(query)
                            ? "ws-match"
                            : ""
                        }
                      >
                        {segment.text}
                      </p>
                    </div>
                  )}
                  {editing && (
                    <textarea
                      dir="auto"
                      aria-label={`${t("workspace.segment")} ${duration(segment.start)}`}
                      value={segment.text}
                      readOnly={segment.original_text === "[Redacted]"}
                      disabled={locked}
                      rows={Math.max(2, Math.ceil(segment.text.length / 95))}
                      onFocus={() => {
                        spellingEdit.current = undefined;
                        if (
                          segment.original_text === "[Redacted]" ||
                          doc.stage !== "complete" ||
                          doc.review_sources?.includes(segment.id)
                        )
                          return;
                        spellingEdit.current = {
                          id: segment.id,
                          before: segment.text,
                          composing: false,
                          changed: false,
                          receipt: commands
                            .beginDictionaryEdit(
                              doc.id,
                              segment.id,
                              latest.current.revision,
                            )
                            .catch(() => null),
                        };
                      }}
                      onCompositionStart={() => {
                        if (spellingEdit.current)
                          spellingEdit.current.composing = true;
                      }}
                      onCompositionEnd={() => {
                        if (spellingEdit.current)
                          spellingEdit.current.composing = false;
                      }}
                      onChange={(e) => {
                        const edit = spellingEdit.current;
                        const kind = (e.nativeEvent as InputEvent).inputType;
                        if (edit && edit.id === segment.id) {
                          if (
                            [
                              "insertText",
                              "insertCompositionText",
                              "insertFromComposition",
                              "deleteCompositionText",
                              "deleteContentBackward",
                              "deleteContentForward",
                            ].includes(kind)
                          ) {
                            edit.changed = true;
                          } else {
                            // Paste, drop, programmatic edits, history undo and redo
                            // must not provide a new observation.
                            spellingEdit.current = undefined;
                          }
                        }
                        change({
                          ...doc,
                          segments: doc.segments.map((s) =>
                            s.id === segment.id
                              ? { ...s, text: e.target.value }
                              : s,
                          ),
                        });
                      }}
                      onBlur={(event) => {
                        const edit = spellingEdit.current;
                        spellingEdit.current = undefined;
                        const finalText = event.currentTarget.value;
                        if (
                          !edit?.changed ||
                          edit.composing ||
                          edit.id !== segment.id ||
                          edit.before === finalText ||
                          segment.original_text === finalText
                        )
                          return;
                        void edit.receipt
                          .then(async (receipt) => {
                            if (!receipt || !(await flushRef.current())) return;
                            const saved = latest.current;
                            if (
                              saved.id !== doc.id ||
                              saved.segments.find((s) => s.id === edit.id)
                                ?.text !== finalText
                            )
                              return;
                            await commands.settleDictionaryEdit(
                              saved.id,
                              edit.id,
                              saved.revision,
                              edit.before,
                              receipt,
                            );
                          })
                          .catch(() => {
                            /* Dictionary availability never blocks writing. */
                          });
                      }}
                    />
                  )}
                  {editing &&
                    segment.original_text !== "[Redacted]" &&
                    segment.text !== segment.original_text && (
                      <button
                        className="ws-text-button ws-restore"
                        onPointerDown={() => {
                          spellingEdit.current = undefined;
                        }}
                        onClick={() =>
                          change({
                            ...doc,
                            segments: doc.segments.map((s) =>
                              s.id === segment.id
                                ? { ...s, text: s.original_text }
                                : s,
                            ),
                          })
                        }
                      >
                        <RotateCcw size={12} />
                        {t("workspace.restoreOriginal")}
                      </button>
                    )}
                </div>
              </div>
            ))}
          </div>
          {doc.segments.length > 100 && (
            <div className="ws-pagination">
              <button
                disabled={segmentPage === 0}
                onClick={() => setSegmentPage(segmentPage - 1)}
              >
                {t("workspace.previous")}
              </button>
              <span>
                {segmentPage + 1} / {Math.ceil(doc.segments.length / 100)}
              </span>
              <button
                disabled={(segmentPage + 1) * 100 >= doc.segments.length}
                onClick={() => setSegmentPage(segmentPage + 1)}
              >
                {t("workspace.next")}
              </button>
            </div>
          )}
        </section>
      )}
      {tab === "speakers" && (
        <section
          className="ws-speakers"
          id="panel-speakers"
          role="tabpanel"
          aria-labelledby="tab-speakers"
        >
          {!showList && !locked && !inTrash ? (
            <SpeakerLight
              key={doc.id}
              doc={doc}
              self={self}
              active={currentSpeaker}
              playing={playing}
              failed={linkFailed}
              identify={identify}
              onEdit={() => listSpeakers(true)}
              preview={playbackPath ? seek : undefined}
              pause={() => audio.current?.pause()}
            />
          ) : (
            <fieldset disabled={locked}>
              {!inTrash && (
                <button
                  className="ws-text-button"
                  onClick={() => listSpeakers(false)}
                >
                  {t("firstLight.who", "Which voice is yours?")}
                </button>
              )}
              <p>{t("workspace.speakerHelp")}</p>
              {!doc.speakers.length && (
                <p className="ws-empty-copy">{t("workspace.noSpeakers")}</p>
              )}
              <button
                className="ws-secondary"
                onClick={() =>
                  change({
                    ...doc,
                    speakers: [
                      ...doc.speakers,
                      {
                        id: `manual-${Date.now()}`,
                        name: t("workspace.newSpeaker"),
                      },
                    ],
                  })
                }
              >
                <Plus size={15} aria-hidden />
                {t("workspace.newSpeaker")}
              </button>
              <p className="ws-capability-note">
                {t(
                  "setupFix.speakers",
                  "Choose your voice for this meeting. Playback follows speaker labels. Agenda portraits show guest counts only.",
                )}
              </p>
              {doc.speakers.map((s) => (
                <div className="ws-speaker-row" key={s.id}>
                  <span className="ws-speaker-avatar">
                    <SpeakerAvatar
                      identity={doc.id + ":" + s.id}
                      mine={self === s.id}
                      size={44}
                      interactive
                      label={s.name}
                    />
                  </span>
                  <button
                    className="fn-me"
                    type="button"
                    aria-pressed={self === s.id}
                    onClick={() => identify(s.id)}
                  >
                    {self !== s.id && (
                      <span aria-hidden="true">
                        <Portrait mine identity="self" size={22} />
                      </span>
                    )}
                    {t(self === s.id ? "field.unset" : "field.set")}
                  </button>
                  <input
                    aria-label={t("workspace.speakerName")}
                    value={s.name}
                    onChange={(e) =>
                      change({
                        ...doc,
                        speakers: doc.speakers.map((x) =>
                          x.id === s.id ? { ...x, name: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <button
                    disabled={
                      !playbackPath ||
                      !doc.segments.some((turn) => turn.speaker === s.id)
                    }
                    onClick={() =>
                      seek(
                        doc.segments.find((turn) => turn.speaker === s.id)
                          ?.start ?? 0,
                      )
                    }
                  >
                    <Play size={13} aria-hidden />
                    {t("workspace.speakerSample")}
                  </button>
                  <Dropdown
                    disabled={locked || doc.speakers.length < 2}
                    selectedValue={null}
                    placeholder={t("workspace.mergeSpeaker")}
                    ariaLabel={t("workspace.mergeSpeaker")}
                    options={doc.speakers
                      .filter((x) => x.id !== s.id)
                      .map((x) => ({ value: x.id, label: x.name }))}
                    onSelect={(target) => setMerge({ from: s.id, to: target })}
                  />
                </div>
              ))}
              {undoMerge && (
                <button
                  onClick={() => {
                    change(revertMerge(doc, undoMerge));
                    setUndoMerge(null);
                  }}
                >
                  {t("workspace.undoMerge")}
                </button>
              )}
            </fieldset>
          )}
        </section>
      )}
      {tab === "notes" && (
        <section
          className="ws-notes"
          id="panel-notes"
          role="tabpanel"
          aria-labelledby="tab-notes"
        >
          {lead && (
            <section
              className="a1-follow-up"
              aria-label={t("a1Review.upNext", "Follow-up")}
            >
              <div className="a1-follow-top">
                <span>{t("a1Review.upNext", "Follow-up")}</span>
                {lead.action.owner && (
                  <span dir="auto">{lead.action.owner}</span>
                )}
                {lead.action.due && <span dir="auto">{lead.action.due}</span>}
              </div>
              <h2 dir="auto">{lead.action.text}</h2>
              <div className="a1-follow-actions">
                <button
                  type="button"
                  className="ws-text-button"
                  onClick={(e) => openSource(lead.source, e.currentTarget)}
                >
                  {byline(sourceSegments.get(lead.source.segment_id)?.speaker)}
                  {lead.source.start !== null && (
                    <time>{duration(lead.source.start)}</time>
                  )}
                  {sourceLabel} <ArrowUpRight size={14} aria-hidden />
                </button>
                <button
                  type="button"
                  className="ws-primary"
                  onClick={(e) =>
                    openSource(lead.source, e.currentTarget, true)
                  }
                >
                  <Mail size={15} aria-hidden />
                  {draftLabel}
                </button>
              </div>
            </section>
          )}
          {doc.source === "meeting" && (
            <UserNotes
              documentId={doc.id}
              onSaveState={setPrivateSave}
              onVoiceSetup={inTrash ? undefined : onVoiceSetup}
              onContentChange={setHasUserNotes}
            />
          )}
          <fieldset disabled={locked}>
            {!inTrash &&
              doc.source !== "dictation" &&
              doc.stage === "complete" &&
              doc.notes &&
              !doc.notes_candidate && (
                <ReplacementHistory
                  doc={doc}
                  locked={locked || conflict}
                  run={runReview}
                />
              )}
            {doc.notes_candidate && (
              <section
                className="ws-notes-candidate"
                aria-label={t("workspace.newNotesReview")}
              >
                <h2>{t("workspace.newNotesReview")}</h2>
                <p>{t("workspace.newNotesHelp")}</p>
                {doc.notes_candidate.transcript_revision !== doc.revision && (
                  <p role="status">{t("workspace.notesStale")}</p>
                )}
                {(["summary", "decisions", "actions"] as const)
                  .filter(
                    (section) =>
                      !doc.notes_candidate?.generated_section ||
                      doc.notes_candidate.generated_section === section,
                  )
                  .filter(
                    (section) =>
                      section !== "decisions" ||
                      !doc.notes_candidate?.template ||
                      doc.notes_candidate.decisions.length > 0,
                  )
                  .map((section) => (
                    <div key={section}>
                      <h3>{t(`workspace.${section}`)}</h3>
                      <button
                        disabled={
                          locked ||
                          doc.notes_candidate!.transcript_revision !==
                            doc.revision
                        }
                        aria-label={`${t("workspace.replaceOnlySection")}: ${t(`workspace.${section}`)}`}
                        onClick={() => void resolveNotes(true, section)}
                      >
                        {t("workspace.replaceOnlySection")}
                      </button>
                      <p className="ws-meta">
                        {t("workspace.sectionReplacementHelp")}
                      </p>
                      <details>
                        <summary>
                          {t(
                            "workspace.versions.currentSection",
                            "Compare with current {{section}}",
                            { section: t(`workspace.${section}`) },
                          )}
                        </summary>
                        {doc.notes?.[section].length ? (
                          doc.notes[section].map((item, index) => (
                            <p key={index} dir="auto">
                              {item.text}
                              {"owner" in item &&
                                [item.owner, item.due]
                                  .filter(Boolean)
                                  .map((value, i) => (
                                    <span key={i}> · {value}</span>
                                  ))}
                            </p>
                          ))
                        ) : (
                          <p>
                            {t(
                              "workspace.versions.empty",
                              "This section is empty.",
                            )}
                          </p>
                        )}
                      </details>
                      {doc.notes_candidate![section].map((item, index) => (
                        <div className="ws-note-preview" key={index}>
                          <p dir="auto">{item.text}</p>
                          {"owner" in item && (item.owner || item.due) && (
                            <p>
                              {[item.owner, item.due]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          )}
                          {citations(item)}
                        </div>
                      ))}
                    </div>
                  ))}
                {!doc.notes_candidate.generated_section &&
                  (doc.notes_candidate.sections ?? []).map((section) => (
                    <div key={section.id}>
                      <h3>{sectionTitle(section)}</h3>
                      {section.items.map((item, index) => (
                        <div className="ws-note-preview" key={index}>
                          <p dir="auto">{item.text}</p>
                          {citations(item)}
                        </div>
                      ))}
                    </div>
                  ))}
                <div className="ws-actions">
                  {!doc.notes_candidate.generated_section && (
                    <button
                      className="ws-primary"
                      disabled={
                        doc.notes_candidate.transcript_revision !== doc.revision
                      }
                      onClick={() => void resolveNotes(true)}
                    >
                      {t("workspace.replaceNotes")}
                    </button>
                  )}
                  <button
                    className="ws-secondary"
                    onClick={() => void resolveNotes(false)}
                  >
                    {t("workspace.keepCurrentNotes")}
                  </button>
                </div>
              </section>
            )}
            {doc.notes && doc.notes.transcript_revision !== doc.revision && (
              <p className="ws-alert">{t("workspace.notesStale")}</p>
            )}
            {doc.notes && (
              <>
                {railItems.length > 0 && (
                  <div className="ss-note-index">
                    <select
                      aria-label={t("rare.jump", "Jump to section")}
                      value=""
                      onChange={(event) => {
                        const heading = document.getElementById(
                          event.currentTarget.value,
                        );
                        heading?.scrollIntoView({ block: "start" });
                        heading?.focus({ preventScroll: true });
                      }}
                    >
                      <option value="" disabled>
                        {t("rare.jump", "Jump to section")}
                      </option>
                      {railItems.map((item) => (
                        <option value={item.id} key={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                    <SectionRail
                      label={t("rare.jump", "Jump to section")}
                      items={railItems}
                      scrollParent=".ws-main"
                      offset={126}
                    />
                  </div>
                )}
                {sections.map((group) => (
                  <div key={group.key}>
                    <div className="ws-actions">
                      <h2 tabIndex={-1} id={"notes-" + group.key}>
                        {group.title}
                      </h2>
                      {group.regenerate && regenerateSection(group.regenerate)}
                    </div>
                    {group.items.map((item, index) => (
                      <div
                        key={index}
                        className="ws-note-item"
                        data-origin={item.origin ?? "ai"}
                      >
                        {item.origin === "user" && (
                          <span className="ws-note-origin">
                            {t("workspace.youWrote")}
                          </span>
                        )}
                        <textarea
                          dir="auto"
                          aria-label={group.title}
                          value={item.text}
                          onChange={(e) =>
                            group.update(
                              group.items.map((x, i) =>
                                i === index
                                  ? { ...x, text: e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                        <button
                          onClick={() =>
                            group.update(
                              group.items.filter((_, i) => i !== index),
                            )
                          }
                        >
                          {t("workspace.removeItem")}
                        </button>
                        {citations(item)}
                      </div>
                    ))}
                  </div>
                ))}
                <div className="ws-actions">
                  <h2 tabIndex={-1} id="notes-actions">
                    {t("workspace.actions")}
                  </h2>
                  {regenerateSection("actions")}
                </div>
                {doc.notes.actions.length > 0 && (
                  <div className="fn-steps">
                    <Scenery scene={8} />
                  </div>
                )}
                {doc.notes.actions.map((item, index) => (
                  <div
                    key={index}
                    className="ws-note-item"
                    data-origin={item.origin ?? "ai"}
                  >
                    {item.origin === "user" && (
                      <span className="ws-note-origin">
                        {t("workspace.youWrote")}
                      </span>
                    )}
                    <label>
                      <input
                        type="checkbox"
                        checked={item.done}
                        onChange={(e) =>
                          editNotes({
                            ...doc.notes!,
                            actions: doc.notes!.actions.map((x, i) =>
                              i === index
                                ? { ...x, done: e.target.checked }
                                : x,
                            ),
                          })
                        }
                      />
                      <span>{t("workspace.done")}</span>
                    </label>
                    <textarea
                      dir="auto"
                      aria-label={t("workspace.action")}
                      value={item.text}
                      onChange={(e) =>
                        editNotes({
                          ...doc.notes!,
                          actions: doc.notes!.actions.map((x, i) =>
                            i === index ? { ...x, text: e.target.value } : x,
                          ),
                        })
                      }
                    />
                    <button
                      onClick={() =>
                        editNotes({
                          ...doc.notes!,
                          actions: doc.notes!.actions.filter(
                            (_, i) => i !== index,
                          ),
                        })
                      }
                    >
                      {t("workspace.removeItem")}
                    </button>
                    <div className="ws-action-fields">
                      {(["owner", "due"] as const).map((field) => (
                        <input
                          key={field}
                          aria-label={t(`workspace.${field}`)}
                          placeholder={t(`workspace.${field}`)}
                          value={item[field] ?? ""}
                          onChange={(e) =>
                            editNotes({
                              ...doc.notes!,
                              actions: doc.notes!.actions.map((x, i) =>
                                i === index
                                  ? { ...x, [field]: e.target.value || null }
                                  : x,
                              ),
                            })
                          }
                        />
                      ))}
                      {citations(item)}
                    </div>
                  </div>
                ))}
              </>
            )}
            {doc.notes && (
              <label className="ws-notes-reviewed">
                <input
                  type="checkbox"
                  checked={
                    doc.notes.reviewed &&
                    doc.notes.transcript_revision === doc.revision
                  }
                  disabled={
                    locked || doc.notes.transcript_revision !== doc.revision
                  }
                  onChange={(event) =>
                    change({
                      ...doc,
                      notes: { ...doc.notes!, reviewed: event.target.checked },
                    })
                  }
                />
                {t("workspace.notesReviewed")}
              </label>
            )}
            {!doc.notes && (
              <p className="ws-empty-copy">{t("workspace.noNotes")}</p>
            )}
            {!locked && doc.segments.length > 0 && (
              <div className="ws-actions ws-notes-actions">
                {(generateError ||
                  (!installed.includes(notesModel) &&
                    installed.length > 0)) && (
                  <div className="fn-start-note" role="status">
                    <span>
                      {installed.includes(notesModel)
                        ? t("workspace.errors.generateNotes")
                        : t(
                            "setupFix.notesMissing",
                            "This notes model isn’t installed.",
                          )}
                    </span>
                    {installed.includes("qwen3.5-2b") &&
                      notesModel !== "qwen3.5-2b" && (
                        <button
                          className="ws-secondary"
                          onClick={() => {
                            setNotesModel("qwen3.5-2b");
                            setGenerateError(false);
                          }}
                        >
                          {t("setupFix.useSmall", "Use 2B")}
                        </button>
                      )}
                    <button
                      className="ws-text-button"
                      onClick={async () => {
                        if (await flush()) onSetupModels(true);
                      }}
                    >
                      {t("setupFix.notesSetup", "Settings → Meetings & notes")}
                    </button>
                  </div>
                )}
                {/* Writing or enhancing notes is the main thing to do here;
                    regenerating notes you already have is secondary. */}
                {(() => {
                  const writes = hasUserNotes || !doc.notes;
                  return (
                    <button
                      className={writes ? "ws-primary" : "ws-secondary"}
                      disabled={!!doc.notes_candidate}
                      onClick={() => void generateNotes()}
                    >
                      {writes ? (
                        <Sparkles size={15} />
                      ) : (
                        <RotateCcw size={15} />
                      )}
                      {t(
                        hasUserNotes
                          ? "workspace.enhanceNotes"
                          : doc.notes
                            ? "workspace.regenerate"
                            : "workspace.generateNotes",
                      )}
                    </button>
                  );
                })()}
                <label className="ws-inline-field">
                  <span>{t("workspace.notesEngine")}</span>
                  <Dropdown
                    ariaLabel={t("workspace.notesEngine")}
                    selectedValue={notesModel}
                    options={[
                      compactNotes,
                      {
                        value: "qwen3.5-9b",
                        label: t("workspace.notesModel9"),
                      },
                      {
                        value: "qwen3.6-27b",
                        label: t("workspace.notesModel27"),
                      },
                    ]}
                    onSelect={setNotesModel}
                  />
                </label>
                <label className="ws-inline-field">
                  <span>{t("workspace.templates.label")}</span>
                  <Dropdown
                    ariaLabel={t("workspace.templates.label")}
                    selectedValue={notesTemplate}
                    options={NOTE_TEMPLATES.map((id) => ({
                      value: id,
                      label: t(`workspace.templates.names.${id}`),
                    }))}
                    onSelect={(value) =>
                      setNotesTemplate(value as NoteTemplate)
                    }
                  />
                </label>
              </div>
            )}
          </fieldset>
        </section>
      )}
      {/* Keep one meeting thread mounted when changing tabs or reviewing notes. */}
      {doc.source !== "dictation" &&
        doc.segments.length > 0 &&
        !busy(doc.stage) && (
          <RecipePanel
            documentId={doc.id}
            onSeek={(seconds) => seek(seconds)}
            onSetupEngine={() => {
              void flush().then((ok) => ok && onSetupModels());
            }}
          />
        )}
      {evidence && (
        <aside
          className="ws-evidence"
          data-drafting={(!!draftSource && composing) || undefined}
          aria-label={labelSource(evidence)}
          ref={evidencePanel}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.stopPropagation();
              if (composing) setComposing(false);
              else closeSource();
            }
          }}
        >
          <div className="a1-source-head">
            <h2>{labelSource(evidence)}</h2>
            {byline(cited?.speaker)}
            <button
              type="button"
              aria-label={t("workspace.close")}
              onClick={closeSource}
            >
              <X size={17} aria-hidden />
            </button>
          </div>
          <div className="ws-meta">
            {"kind" in evidence && <>{evidence.platform} · </>}
            <bdi dir="ltr">
              {evidence.start !== null && duration(evidence.start)}
              {evidence.end !== null && <> – {duration(evidence.end)}</>}
            </bdi>
          </div>
          <p dir="auto" className="a1-quote">
            {evidence.text}
          </p>
          {"kind" in evidence ? (
            <p className="ws-meta">
              {t(
                "workspace.cite.context",
                "Seen on screen during the cited speech. Check against the transcript before relying on it.",
              )}
            </p>
          ) : (
            <>
              {doc.segments.find((s) => s.id === evidence.segment_id)?.text !==
                evidence.text && (
                <details>
                  <summary>{t("workspace.transcript")}</summary>
                  <p dir="auto">
                    {
                      doc.segments.find((s) => s.id === evidence.segment_id)
                        ?.text
                    }
                  </p>
                </details>
              )}
              <div className="a1-source-actions">
                {cited && (
                  <button
                    className="ws-text-button"
                    onClick={() => jumpToSegment(cited.id)}
                  >
                    {t("a1Review.inTranscript", "View in transcript")}{" "}
                    <ArrowUpRight size={14} aria-hidden />
                  </button>
                )}
                {draftSource && !composing && (
                  <button className="ws-primary" onClick={compose}>
                    <Mail size={15} aria-hidden /> {draftLabel}
                  </button>
                )}
              </div>
              {!composing && (
                <button
                  disabled={locked}
                  onClick={() => {
                    const notes = doc.notes ?? {
                      summary: [],
                      decisions: [],
                      actions: [],
                      transcript_revision: doc.revision,
                      reviewed: false,
                    };
                    editNotes({
                      ...notes,
                      summary: [
                        ...notes.summary,
                        {
                          text: evidence.text,
                          sources: [evidence.segment_id],
                          evidence: [evidence],
                        },
                      ],
                    });
                    setTab("notes");
                    setEvidence(null);
                  }}
                >
                  {t("workspace.addItem")}
                </button>
              )}
            </>
          )}
          {playbackPath && evidence.start !== null && !composing && (
            <button onClick={() => seek(evidence.start ?? 0)}>
              {t("workspace.playEvidence")}
            </button>
          )}
          {draftSource && composing && (
            <SourceDraft
              key={draftSource.segment_id}
              doc={doc}
              source={draftSource}
              drafts={followUps.current}
              flush={flush}
              onAdded={
                doc.source === "meeting" && tab === "notes"
                  ? () => {
                      setEvidence(null);
                      setComposing(false);
                      const field =
                        root.current?.querySelector<HTMLElement>(
                          ".ws-user-notes > textarea",
                        ) ??
                        root.current?.querySelector<HTMLElement>(
                          ".ws-user-notes .private-heading button",
                        );
                      field?.focus();
                    }
                  : undefined
              }
            />
          )}
        </aside>
      )}
      <ConfirmDialog
        open={!!exportFormat}
        title={meetingI18n.t("workspace.personal.exportPersonalArchive")}
        kind="dialog"
        confirmDisabled={
          previewLoading ||
          !!previewError ||
          (["md", "json"].includes(exportFormat ?? "") &&
            !exportContent.transcript &&
            !exportContent.notes)
        }
        description={`${exportFormat?.toUpperCase() ?? ""} · ${doc.title}`}
        confirmLabel={t("workspace.confirmExport")}
        cancelLabel={t("workspace.cancel")}
        onCancel={() => setExportFormat(null)}
        onConfirm={async () => {
          if (exportFormat) await doExport(exportFormat);
          setExportFormat(null);
        }}
      >
        <fieldset className="ws-export-content">
          <label>
            <input
              type="checkbox"
              checked={exportContent.original_text}
              onChange={(event) =>
                setExportContent({
                  ...exportContent,
                  original_text: event.target.checked,
                })
              }
            />
            {t("workspace.exportOriginalText")}
          </label>
          {(["transcript", "notes", "speakers"] as const)
            .filter(
              (key) =>
                ["md", "json"].includes(exportFormat ?? "") ||
                key === "speakers" ||
                (key === "notes" && exportFormat === "txt"),
            )
            .map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={exportContent[key]}
                  onChange={(event) =>
                    setExportContent({
                      ...exportContent,
                      [key]: event.target.checked,
                    })
                  }
                />
                {t(`workspace.${key}`)}
              </label>
            ))}
          {["md", "json", "txt"].includes(exportFormat ?? "") && (
            <p
              className="ws-meta ws-export-privacy"
              data-included={exportContent.notes}
            >
              <LockKeyhole size={14} aria-hidden />
              {t(
                "workspace.editor.exportPrivacy",
                "Selecting Notes includes your private writing in the saved file.",
              )}
            </p>
          )}
          {doc.notes && doc.notes.transcript_revision !== doc.revision && (
            <p>{t("workspace.notesStale")}</p>
          )}
        </fieldset>
        {previewLoading && <p role="status">{t("workspace.working")}</p>}
        {previewError ? (
          <p role="alert">{previewError}</p>
        ) : (
          <pre
            className="ws-export-preview"
            dir="auto"
            tabIndex={0}
            aria-label={t("workspace.exportPreview")}
          >
            {exportPreview}
          </pre>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={!!merge}
        title={t("workspace.mergeTitle")}
        description={t("workspace.mergePreview", {
          from: doc.speakers.find((s) => s.id === merge?.from)?.name,
          to: doc.speakers.find((s) => s.id === merge?.to)?.name,
          count: merge
            ? doc.segments.filter((s) => s.speaker === merge.from).length
            : 0,
        })}
        confirmLabel={t("workspace.merge")}
        cancelLabel={t("workspace.cancel")}
        onCancel={() => setMerge(null)}
        onConfirm={() => {
          if (merge) {
            setUndoMerge(captureMerge(doc, merge.from, merge.to));
            change({
              ...doc,
              speakers: doc.speakers.filter((s) => s.id !== merge.from),
              turns: doc.turns.map((turn) =>
                turn.speaker === merge.from
                  ? { ...turn, speaker: merge.to }
                  : turn,
              ),
              segments: doc.segments.map((s) =>
                s.speaker === merge.from ? { ...s, speaker: merge.to } : s,
              ),
            });
          }
          setMerge(null);
        }}
      />
      <ConfirmDialog
        open={remove !== null}
        title={t(
          remove === "audio"
            ? "workspace.deleteAudioTitle"
            : "workspace.deleteTitle",
        )}
        description={t(
          remove === "audio"
            ? "workspace.deleteAudioHelp"
            : "workspace.deleteHelp",
        )}
        confirmLabel={t(
          remove === "audio" ? "workspace.deleteAudio" : "workspace.delete",
        )}
        cancelLabel={t("workspace.cancel")}
        destructive
        onCancel={() => setRemove(null)}
        onConfirm={async () => {
          try {
            if (!(await flush())) return;
            await api.remove(doc.id, remove === "audio");
            if (remove !== "audio") forgetLink(doc.id);
            drafts.remove(doc.id);
            onUpdated();
            onBack();
          } catch (e) {
            toastError(t("workspace.errors.deleteTranscript"), e);
          }
          setRemove(null);
        }}
      />
    </article>
  );
}
