import {
  combineTransfer,
  hasFlex,
  localPreset,
  installPlan,
  mixedPacks,
  availableModels,
  fastEnglish,
  readyBackups,
  notesChoice,
  type Download,
} from "./setupPlan";
import {
  IllustratedLessons,
  Welcome,
  type WelcomeAction,
  type WelcomeSeed,
} from "./IllustratedLessons";
import sampleMeeting from "../../../docs/product/examples/launch-review.vtt?raw";
import { NotificationAccess } from "./NotificationAccess";
import { VoiceHint, FolderHint, AudioHint } from "./SetupHints";
import { Scenery } from "../field/Scenery";
import { Portrait } from "../field/Portrait";
import { QuickFind } from "./QuickFind";
import { RecordingBar, useRecordingFeed } from "./RecordingBar";
import type { CaptureAction } from "../../meeting-orb/recordingSignal";
import { GlowOrb } from "../../ui/rare/GlowOrb";
import meetingI18n from "i18next";
import { useChatRecovery } from "./RecipeSources";
import { AdvancedSettings } from "../settings/advanced/AdvancedSettings";
import {
  applyProgress,
  mergeJobs,
  type ActiveDocument,
  type ProgressEvent,
} from "./progress";
import {
  ModelPicker,
  TransferStatus,
  packBytes,
  useDisplayBytes,
} from "./ModelPicker";
import { WorkProgress } from "./WorkProgress";
import {
  Fragment,
  useCallback,
  useMemo,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { emitTo, listen } from "@tauri-apps/api/event";
import { flushSync } from "react-dom";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Home,
  CalendarDays,
  SlidersHorizontal,
  Keyboard,
  WandSparkles,
  BookText,
  HardDrive,
  Library,
  Settings,
  Mic,
  Upload,
  Search,
  ArrowUpRight,
  Check,
  ArrowLeft,
  X,
  Cpu,
  ShieldCheck,
  Folder,
  Building2,
  MessageSquare,
  Users,
  BookOpen,
  Trash2,
  Plus,
  AudioLines,
  NotebookPen,
  PanelLeft,
  ChevronRight,
  Cloud,
  ArrowRight,
  PenLine,
} from "lucide-react";
import { toast } from "sonner";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import SilkScribeWordmark from "../icons/SilkScribeWordmark";
import UpdateChecker from "../update-checker";
import type { SettingsSection } from "../settings/sections";
import {
  api,
  busy,
  duration,
  NOTE_TEMPLATES,
  type Document,
  type DocumentSummary,
  type JobOptions,
  type CaptureDevice,
  type ModelPack,
} from "./api";
import { Transcript } from "./Transcript";
import { meetingTiming } from "./meetingTiming";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Preferences } from "./Preferences";
import { Dropdown } from "../ui/Dropdown";
import { SettingsGroup } from "../ui/SettingsGroup";
import { WsErrorDetail, WsMeter, WsSelect, WsToggle } from "./controls";
import { LANGUAGES } from "@/lib/constants/languages";
import { useSettings } from "@/hooks/useSettings";
import { cloudCleanupProvider } from "@/lib/utils/privacy";
import { useOsType } from "@/hooks/useOsType";
import { VoicePage } from "./VoicePage";
import { useModelStore } from "@/stores/modelStore";
import { isMacAppStoreBuild } from "@/lib/buildFlags";
import {
  chatModel,
  compactNotes,
  readSetup,
  writeSetup,
  readWorkflowOptions,
} from "./setupStorage";
import { AudioRetention } from "./MeetingPrivacy";
import { CalendarSettings } from "./CalendarSettings";
import { AskPanel } from "./AskPanel";
import "./workspace.css";
import "./personal.css";
import "./library.css";
import "./collectionViews.css";
import "./meetingDetail.css";
import "./desktop.css";
import { HistoryActions } from "./HistoryActions";
import "./notebook.css";
import "../field/paper.css";
import "./capture.css";
import { bounds, LibraryTools, noDates } from "./LibraryTools";
import { Agenda, Avatar, Directory, categories, day, clock } from "./Personal";
import { RecipesPage } from "./RecipesPage";
import { ScreenContext } from "./ScreenContext";
import { ScreenSetup, useScreenDefaults } from "./ScreenSetup";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { play, stopAll } from "./meetingCues";
import { toastError } from "@/lib/utils/toastError";
import {
  speechEngines,
  mixed,
  selectEngine,
  modelLabel,
  parakeet,
  speakerEngines,
  speakerModel,
} from "./meetingModels";
/** Settings sections, in the order they're listed. */
const SETTINGS_PAGES = [
  { id: "general", icon: SlidersHorizontal },
  { id: "dictation", icon: Keyboard },
  { id: "ai", icon: WandSparkles },
  { id: "dictionary", icon: BookText },
  { id: "meetings", icon: CalendarDays },
  { id: "audio", icon: AudioLines },
  { id: "models", icon: Cpu },
  { id: "history", icon: HardDrive },
] as const;
type SettingsPageId = (typeof SETTINGS_PAGES)[number]["id"];

export default function Workspace({
  entry = "home",
  welcomeSeed,
  renderSettings,
  onDictationEnabled,
}: {
  entry?: WelcomeAction;
  welcomeSeed?: WelcomeSeed;
  renderSettings: (section: SettingsSection) => ReactNode;
  onDictationEnabled?: () => void;
}) {
  const { t } = useTranslation();
  useChatRecovery();
  const { settings, updateSetting } = useSettings();
  // Dictation text goes to this cloud provider, if any; claims of staying on
  // this device are only shown when they're true.
  const cloudProvider = cloudCleanupProvider(settings);
  const consentReminder = settings?.meeting_consent_reminder ?? true;
  const copyConsentMessage = () => {
    const id = feed.document();
    return writeText(t("workspace.consent.message"))
      .then(() => {
        toast.success(t("workspace.consent.copied"));
        // Keep a record on the meeting being recorded, if there is one.
        if (id) void api.recordHeadsUp(id).catch(() => {});
      })
      .catch((error) => toastError(t("workspace.errors.copyMessage"), error));
  };
  const osType = useOsType();
  // Upcoming meetings from the calendar, once it's connected.
  const [calendar, setCalendar] = useState<
    import("@/bindings").CalendarStatus | null
  >(null);
  const [upcoming, setUpcoming] = useState<
    import("@/bindings").CalendarEvent[]
  >([]);
  const [preparedId, setPreparedId] = useState<string | null>(null);
  const [eventId, setEventId] = useState("");
  const [agenda, setAgenda] = useState<typeof upcoming>([]);
  const [paste, setPaste] = useState("");
  const pasteToggle = useRef<HTMLButtonElement>(null);
  const [showPaste, setShowPaste] = useState(false);
  const calendarRequest = useRef(0);
  const [calendarFailed, setCalendarFailed] = useState(false);
  const [calendarLoaded, setCalendarLoaded] = useState(Date.now);
  const loadCalendar = useCallback(async () => {
    const ticket = ++calendarRequest.current;
    const now = Date.now();
    try {
      const status = await api.calendarStatus();
      const events = status.connected ? await api.upcomingMeetings() : [];
      if (ticket !== calendarRequest.current) return;
      setCalendar(status);
      setCalendarLoaded(now);
      setCalendarFailed(false);
      setUpcoming(events);
    } catch {
      if (ticket !== calendarRequest.current) return;
      setCalendarFailed(true);
      setUpcoming([]);
    }
  }, []);
  useEffect(() => {
    void loadCalendar();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadCalendar();
    }, 60_000);
    window.addEventListener("focus", loadCalendar);
    return () => {
      calendarRequest.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", loadCalendar);
    };
  }, [loadCalendar]);
  const [readingScene, setReadingScene] = useState(3);
  const [page, setPage] = useState(entry === "voice" ? "voice" : "home");
  const [finding, setFinding] = useState(false);
  const [pinsVisible, setPinsVisible] = useState(true);
  const [foldersVisible, setFoldersVisible] = useState(true);
  const [settingsPage, setSettingsPage] = useState<SettingsPageId>("general");
  // The model catalogue manages voice engine downloads. Install its
  // listeners once on first use and keep in-flight downloads across pages.
  useEffect(() => {
    if (
      isTauri() &&
      (page === "voice" ||
        (page === "settings" && settingsPage === "dictation"))
    ) {
      void useModelStore.getState().initialize();
    }
  }, [page, settingsPage]);
  const [documents, setDocuments] = useState<ActiveDocument[]>([]);
  const [attention, setAttention] = useState<DocumentSummary[]>([]);
  const [jobs, setJobs] = useState<ActiveDocument[]>([]);
  const [importBatches, setImportBatches] = useState<
    import("@/bindings").ImportBatch[]
  >([]);
  const saveBarrier = useRef<(() => Promise<boolean>) | null>(null);
  const [selected, setSelected] = useState<Document | null>(null);
  const [query, setQuery] = useState("");
  const [openFiling, setOpenFiling] = useState(false);
  const [hideNavigation, setHideNavigation] = useState(false);
  const [readerNavigation, setReaderNavigation] = useState(false);
  const sidebarHidden = selected ? !readerNavigation : hideNavigation;
  const toggleSidebar = () =>
    selected ? setReaderNavigation((v) => !v) : setHideNavigation((v) => !v);
  const [trashCandidate, setTrashCandidate] = useState<Pick<
    DocumentSummary,
    "id" | "title"
  > | null>(null);
  const homeSelection = useRef<{ day: Date | null; event: string }>({
    day: null,
    event: "",
  });
  const agendaCursor = useRef<string | null>(null);
  const lastList = useRef<{
    page: string;
    top: number;
    id: string;
    agenda: string | null;
  } | null>(null);
  const returning = useRef(false);
  const [filter, setFilter] = useState("all");
  const [dates, setDates] = useState(noDates);
  const [checked, setChecked] = useState<string[] | null>(null);
  // Keep this above LibraryTools so leaving and reopening Library cannot
  // start a second selection while the first transaction is still settling.
  const [movingNotes, setMovingNotes] = useState(false);
  const inLibrary = page === "library";
  const libraryVisible = useRef(inLibrary);
  libraryVisible.current = inLibrary;
  const eligible = documents
    .filter((d) => d.source !== "dictation")
    .map((d) => d.id);
  useEffect(() => {
    // Selection must never include hidden results when a scope changes.
    setChecked(null);
  }, [query, filter, dates, page, selected?.id]);
  useEffect(() => {
    // A workspace update can arrive before the move command returns. Keep
    // its submitted selection intact until it succeeds or fails.
    if (movingNotes) return;
    setChecked((previous) => {
      if (!previous?.length) return previous;
      const visible = new Set(documents.map((item) => item.id));
      return previous.filter((id) => visible.has(id));
    });
  }, [documents, movingNotes]);
  // Read only summaries. Coalesce native change bursts and keep this work
  // independent of typing, search, audio levels and transcription progress.
  const [setupVoice, setSetupVoice] = useState(entry === "voice");
  const [postcard, setPostcard] = useState("");
  const [written, setWritten] = useState(false);
  const [postOpen, setPostOpen] = useState(false);
  const [folderError, setFolderError] = useState(false);
  const [foldersKnown, setFoldersKnown] = useState(false);
  const [folders, setFolders] = useState<string[]>([]);
  const [pinned, setPinned] = useState<Pick<DocumentSummary, "id" | "title">[]>(
    [],
  );
  const [sidebarVersion, updateSidebar] = useState(0);
  const retryFolders = useCallback(() => updateSidebar((v) => v + 1), []);
  useEffect(() => {
    window.addEventListener("focus", retryFolders);
    const timer = window.setInterval(() => {
      if (!document.hidden) retryFolders();
    }, 60000);
    return () => {
      window.removeEventListener("focus", retryFolders);
      window.clearInterval(timer);
    };
  }, [retryFolders]);
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(
      () => {
        void api
          .folders()
          .then((names) => {
            if (current) {
              setFolders(names);
              setFoldersKnown(true);
              setFolderError(false);
            }
          })
          .catch(() => {
            if (current) setFolderError(true);
          });
        void api
          .list("", "saved")
          .then((items) => {
            if (current)
              setPinned(
                items
                  .filter((d) => d.source !== "dictation")
                  .slice(0, 3)
                  .map(({ id, title }) => ({ id, title })),
              );
          })
          .catch(() => {});
      },
      sidebarVersion ? 180 : 0,
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [sidebarVersion, selected?.id]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [create, setCreate] = useState<"meeting" | "import" | null>(
    entry === "record" && !welcomeSeed?.text.trim() ? "meeting" : null,
  );
  const [files, setFiles] = useState<string[]>(() => {
    const saved = readSetup<unknown>("pending-files", []);
    return Array.isArray(saved)
      ? saved.filter((p): p is string => typeof p === "string").slice(0, 500)
      : [];
  });
  const importRequest = useRef<string>(
    readSetup("import-request", "") || crypto.randomUUID(),
  );
  useEffect(() => {
    writeSetup("import-request", importRequest.current);
  }, []);
  const [inspections, setInspections] = useState<
    import("@/bindings").FileInspection[]
  >([]);
  const [inspecting, setInspecting] = useState(false);
  const [inspectionError, setInspectionError] = useState("");
  const [importProgress, setImportProgress] = useState<{
    name: string;
    copied: number;
    total: number;
  } | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    if (!files.length) {
      setInspections([]);
      setInspecting(false);
      return;
    }
    setInspecting(true);
    setInspectionError("");
    void api
      .inspectFiles(files)
      .then((result) => {
        if (current) setInspections(result);
      })
      .catch((error) => {
        if (current) setInspectionError(String(error));
      })
      .finally(() => {
        if (current) setInspecting(false);
      });
    return () => {
      current = false;
    };
  }, [files]);
  const [returnToSetup, setReturnToSetup] = useState<
    "meeting" | "import" | null
  >(null);
  const explicit = useRef(
    readSetup<Partial<Record<"meeting" | "import", boolean>>>(
      "explicit-workflows",
      readSetup("workflow-options", null) || readSetup("options", null)
        ? { meeting: true, import: true }
        : {},
    ),
  );
  const [workflowOptions, setWorkflowOptions] = useState(readWorkflowOptions);
  const workflow = create ?? returnToSetup ?? "meeting";
  const options = workflowOptions[workflow];
  const setOptions = (next: JobOptions) => {
    explicit.current[workflow] = true;
    writeSetup("explicit-workflows", explicit.current);
    setWorkflowOptions((previous) => ({ ...previous, [workflow]: next }));
  };
  // Which preset the current options match, so it can show as chosen.
  const activePreset =
    [parakeet, "native"].includes(options.model) &&
    !options.speakers &&
    !options.notes_model
      ? "fast"
      : options.model === "qwen3-asr" &&
          !options.speakers &&
          !options.notes_model
        ? "detailed"
        : !!options.notes_model
          ? "notes"
          : null;
  useEffect(() => {
    writeSetup("explicit-workflows", explicit.current);
    writeSetup("workflow-options", workflowOptions);
  }, [workflowOptions]);
  const [title, setTitle] = useState(() => readSetup("meeting-title", ""));
  const [device, setDevice] = useState(() => readSetup("meeting-device", ""));
  const [system, setSystem] = useState(() => readSetup("meeting-system", true));
  // "" captures every app; otherwise just this call app's audio.
  const [targetApp, setTargetApp] = useState("");
  const [callApps, setCallApps] = useState<import("@/bindings").FocusedApp[]>(
    [],
  );
  useEffect(() => {
    writeSetup("pending-files", files);
  }, [files]);
  useEffect(() => {
    writeSetup("meeting-title", title);
  }, [title]);
  useEffect(() => {
    writeSetup("meeting-device", device);
  }, [device]);
  useEffect(() => {
    writeSetup("meeting-system", system);
  }, [system]);
  const [devices, setDevices] = useState<CaptureDevice[]>([]);
  const [captureReadiness, setCaptureReadiness] = useState<{
    supported: boolean;
    microphone: boolean;
    system: boolean;
  } | null>(null);
  const [captureCheckError, setCaptureCheckError] = useState("");
  const [captureAttempt, setCaptureAttempt] = useState(0);
  const [captureError, setCaptureError] = useState("");
  const checkingNote =
    selected?.source === "meeting" &&
    selected.stage === "complete" &&
    !selected.audio_path &&
    !selected.segments.length
      ? selected.id
      : null;
  const screenSession = useScreenDefaults(
    create === "meeting" ? "setup" : checkingNote,
  );
  const screenEnabled = screenSession.options.enabled;
  const [fromNote, setFromNote] = useState<string | null>(null);

  const missingInput =
    !devices.length ||
    (!!device && !devices.some((item) => item.id === device));
  const micReady =
    !!captureReadiness?.supported &&
    captureReadiness.microphone &&
    !missingInput;
  const useMac = system && !!captureReadiness?.system;
  const [requested, setRequested] = useState({
    microphone: false,
    system: false,
  });
  const requestInput = async (source: "system" | "microphone") => {
    try {
      if (requested[source]) await api.openCaptureSettings(source);
      else {
        setRequested((previous) => ({ ...previous, [source]: true }));
        await api.requestCapturePermission(source);
      }
    } catch (e) {
      toastError(t("workspace.errors.requestAccess"), e);
    } finally {
      setCaptureAttempt((v) => v + 1);
    }
  };
  useEffect(() => {
    if (create !== "meeting" && !checkingNote) return;
    let generation = 0;
    setCaptureReadiness(null);
    setCaptureCheckError("");
    const check = async () => {
      const request = ++generation;
      try {
        const readiness = await api.captureReadiness(system);
        const audioDevices =
          readiness.supported && readiness.microphone
            ? await api.devices()
            : [];
        if (request === generation) {
          setCaptureReadiness(readiness);
          setDevices(audioDevices);
          setCaptureCheckError("");
        }
      } catch (error) {
        if (request === generation) {
          setCaptureReadiness(null);
          setCaptureCheckError(String(error));
        }
      }
    };
    void check();
    window.addEventListener("focus", check);
    return () => {
      generation++;
      window.removeEventListener("focus", check);
    };
  }, [create, checkingNote, system, captureAttempt]);
  useEffect(() => {
    setCaptureError("");
  }, [checkingNote, create]);
  const { feed, id: recordingId } = useRecordingFeed();
  const [working, setWorking] = useState(false);
  const [captureOperation, setCaptureOperation] =
    useState<CaptureAction | null>(null);
  const submitLock = useRef(false);
  // Importing audio must never block pausing or stopping a live session.
  const captureLock = useRef(false);
  const [chatEngine, setChatEngine] = useState(() => chatModel() ?? "");
  const [packs, setPacks] = useState<ModelPack[]>([]);
  const [runtime, setRuntime] = useState<boolean | null>(null);
  const [runtimeError, setRuntimeError] = useState("");
  useEffect(() => {
    if (page !== "settings" || !["models", "meetings"].includes(settingsPage))
      return;
    let current = true;
    setRuntime(null);
    setRuntimeError("");
    void api
      .runtime()
      .then((ready) => {
        if (current) setRuntime(ready);
      })
      .catch((error) => {
        if (current) setRuntimeError(String(error));
      });
    return () => {
      current = false;
    };
  }, [page, settingsPage]);
  const [assessment, setAssessment] = useState<
    import("@/bindings").WorkflowAssessment | null
  >(null);
  const [activity, setActivity] = useState(false);
  const [verifying, setVerifying] = useState<string | null>(null);
  const [verification, setVerification] = useState<Record<string, boolean>>({});
  const [removePack, setRemovePack] = useState<string | null>(null);
  const [storage, setStorage] = useState<
    import("@/bindings").WorkspaceStorage | null
  >(null);
  useEffect(() => {
    if ((page === "settings" && settingsPage === "history") || create)
      void api
        .storage()
        .then(setStorage)
        .catch(() => {});
  }, [page, settingsPage, packs, create]);
  const [readinessCheck, setReadinessCheck] = useState(0);
  const parakeetReady = useModelStore((store) =>
    store.models.some(
      (model) =>
        model.id === parakeet && model.is_downloaded && !model.is_downloading,
    ),
  );
  useEffect(() => {
    // Metadata only. Recording setup never loads weights or starts downloads.
    const store = useModelStore.getState();
    if (
      isTauri() &&
      osType === "macos" &&
      !store.initialized &&
      !store.models.length
    )
      void store.loadModels();
  }, [osType]);
  const installed = useMemo(
    () => [
      ...packs
        .filter((p) => p.installed && verification[p.id] !== false)
        .map((p) => p.id),
      ...(parakeetReady ? [parakeet] : []),
    ],
    [packs, verification, parakeetReady],
  );
  const [backup, setBackup] = useState<{
    workflow: "meeting" | "import";
    base: JobOptions;
    next: JobOptions;
    assessment: import("@/bindings").WorkflowAssessment;
    useOnce: boolean;
  }>();
  const proposed =
    backup?.base === options && backup.workflow === workflow
      ? backup
      : undefined;
  const resumedImport =
    workflow === "import" &&
    importBatches.some((batch) => batch.request_id === importRequest.current);
  const enginePinned = !!explicit.current[workflow] || resumedImport;
  const usingBackup = !!proposed && (!enginePinned || proposed.useOnce);
  const runOptions = usingBackup ? proposed.next : options;
  const ready = usingBackup ? proposed.assessment : assessment;
  const recordingOptions =
    workflow === "meeting" ? runOptions : workflowOptions.meeting;
  useEffect(() => {
    let current = true;
    setAssessment(null);
    setBackup(undefined);
    if (!create && !(checkingNote && workflow === "meeting")) return;
    void api
      .assess(options)
      .then(async (result) => {
        if (!current) return;
        setAssessment(result);
        if (result.can_process) return;
        // Check alternatives serially only when the selected stack failed.
        // A pin always requires a deliberate, single-use override.
        for (const next of readyBackups(options, installed)) {
          if (!current) return;
          const candidate = await api.assess(next).catch(() => null);
          if (!current) return;
          if (candidate?.can_process) {
            setBackup({
              workflow,
              base: options,
              next,
              assessment: candidate,
              useOnce: false,
            });
            break;
          }
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [options, installed, readinessCheck, create, checkingNote, workflow]);
  const [download, setDownload] = useState<Download | null>(null);
  const transfer = useRef<{ plan: ModelPack[]; primary?: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const request = useRef(0);
  const home = page === "home";
  const scope = home ? "personal" : page === "trash" ? "trash" : filter;
  const pageOfResults = useCallback(
    async (offset: number) => {
      if (!inLibrary) return api.list(query, scope, offset);
      if (dates.through && dates.from > dates.through) return [];
      const { from, to } = bounds(dates);
      return api.library(query, scope, offset, from, to);
    },
    [inLibrary, query, scope, dates],
  );
  const refresh = useCallback(async () => {
    const ticket = ++request.current;
    try {
      const [items, activeJobs, batches, needsAttention] = await Promise.all([
        pageOfResults(0),
        api.list("", "jobs"),
        api.importBatches(),
        api.list("", "attention"),
      ]);
      if (ticket !== request.current) return;
      setDocuments((prev) => mergeJobs(prev, items));
      setJobs((prev) => mergeJobs(prev, activeJobs));
      setAttention(needsAttention);
      setImportBatches(batches);
      setMore(items.length === 100);
      setError("");
    } catch (e) {
      if (ticket === request.current) setError(String(e));
    } finally {
      if (ticket === request.current) setLoading(false);
    }
  }, [pageOfResults]);
  useEffect(() => {
    request.current++;
    setLoading(true);
    setMore(false);
    const timer = setTimeout(() => void refresh(), query ? 150 : 0);
    return () => clearTimeout(timer);
  }, [refresh, query]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // The person chose "Start notes" on the orb, for a call that started or a
  // calendar meeting that's starting: record it with their usual setup,
  // capturing just the call app if there is one. If it can't start (e.g. a
  // permission is missing), open the meeting form with it filled in.
  const startCall = async (prompt: import("@/bindings").MeetingPrompt) => {
    if (submitLock.current || feed.document()) return;
    submitLock.current = true;
    setWorking(true);
    const call = prompt.app;
    const occurrence = (prompt as { event_id?: string | null }).event_id;
    const callTitle =
      prompt.title ??
      (call ? t("workspace.callTitle", { app: call.name }) : "");
    try {
      const prepared = occurrence
        ? await api.prepare(callTitle, occurrence)
        : null;
      setPreparedId(prepared?.id ?? null);
      feed.publish(
        await api.start({
          prepared_id: prepared?.id,
          title: callTitle,
          microphone_id: device || null,
          system_audio: true,
          options: proposed?.useOnce
            ? workflowOptions.meeting
            : recordingOptions,
          target_bundle_id: call?.bundle_id ?? null,
        }),
      );
      await refreshRef.current();
    } catch (error) {
      setSelected(null);
      setCreate("meeting");
      setTitle(callTitle);
      setSystem(true);
      setTargetApp(call?.bundle_id ?? "");
      toastError(t("workspace.errors.startMeeting"), error);
    } finally {
      submitLock.current = false;
      setWorking(false);
    }
  };
  const startCallRef = useRef(startCall);
  startCallRef.current = startCall;
  useEffect(() => {
    let disposed = false;
    let off: (() => void) | undefined;
    void listen<import("@/bindings").MeetingPrompt>(
      "meeting-call-start",
      (event) => void startCallRef.current(event.payload),
    )
      .then((unlisten) => {
        if (disposed) unlisten();
        else off = unlisten;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      off?.();
    };
  }, []);
  useEffect(() => {
    if (create !== "meeting") return;
    let active = true;
    void api
      .callApps()
      .then((apps) => {
        if (active) setCallApps(apps);
      })
      .catch(() => {
        if (active) setCallApps([]);
      });
    if (!preparedId) {
      // A missing calendar must never prevent recording. Ignore results
      // that arrive after the user has moved to another document.
      void invoke<typeof upcoming>("calendar_agenda", { includeHidden: true })
        .then((events) => {
          if (active) setAgenda(Array.isArray(events) ? events : upcoming);
        })
        .catch(() => {
          if (active) setAgenda(upcoming);
        });
      void api
        .currentMeeting()
        .then((event) => {
          if (active && event) {
            setTitle((current) => current || event.title);
            setEventId((current) => current || event.id);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [create, preparedId, upcoming]);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  useEffect(() => {
    window.addEventListener("pagehide", meetingTiming.leave);
    return () => {
      window.removeEventListener("pagehide", meetingTiming.leave);
      meetingTiming.leave();
    };
  }, []);
  useEffect(() => meetingTiming.selection(selected?.id), [selected?.id]);
  const loadPacks = async () => {
    try {
      const models = await api.packs();
      setPacks(models);
    } catch (e) {
      setError(String(e));
    }
  };
  const bilingualDictation = useModelStore((store) =>
    store.models.some(
      (model) =>
        model.id === (store.currentModel || settings?.selected_model) &&
        model.is_downloaded &&
        !model.is_downloading &&
        model.supports_translation &&
        model.supported_languages.includes("hi") &&
        model.supported_languages.includes("en"),
    ),
  );
  useEffect(() => {
    if (!packs.length && !parakeetReady) return;
    const offered = packs
      .filter((p) => p.artifacts.length > 0)
      .map((p) => p.id);
    const mac =
      osType === "macos"
        ? {
            bilingualDictation,
            offersFlex: !isMacAppStoreBuild && hasFlex(offered),
            offersTrelis:
              !isMacAppStoreBuild &&
              mixedPacks("trelis").every((id) => offered.includes(id)),
          }
        : undefined;
    setWorkflowOptions((previous) => ({
      meeting: explicit.current.meeting
        ? previous.meeting
        : localPreset(previous.meeting, installed, mac),
      import:
        explicit.current.import || resumedImport
          ? previous.import
          : localPreset(previous.import, installed, mac),
    }));
  }, [
    packs,
    installed,
    parakeetReady,
    bilingualDictation,
    osType,
    resumedImport,
  ]);
  useEffect(() => {
    void loadPacks();
    let disposed = false;
    const cleanups: Array<() => void> = [];
    const register = async () => {
      for (const [event, handler] of [
        [
          "workspace-updated",
          () => {
            updateSidebar((v) => v + 1);
            void refreshRef.current();
            const doc = selectedRef.current;
            if (doc && busy(doc.stage)) {
              void api
                .get(doc.id)
                .then((next) => {
                  // Only if it's still the open document.
                  if (selectedRef.current?.id === next.id) setSelected(next);
                })
                .catch(() => {});
            }
          },
        ],
        [
          "history-updated",
          () => {
            if (libraryVisible.current) void refreshRef.current();
          },
        ],
      ] as const) {
        const off = await listen(event, handler);
        if (disposed) off();
        else cleanups.push(off);
      }
      const importOff = await listen<{
        name: string;
        copied: number;
        total: number;
      }>("workspace-import-progress", (event) =>
        setImportProgress(event.payload),
      );
      if (disposed) importOff();
      else cleanups.push(importOff);
      const progressOff = await listen<ProgressEvent>(
        "workspace-progress",
        (event) => {
          const update = (items: DocumentSummary[]) =>
            applyProgress(items, event.payload);
          setDocuments(update);
          setJobs(update);
        },
      );
      if (disposed) progressOff();
      else cleanups.push(progressOff);
      // Home and the reminder orb share a native Join command. Only the
      // main editor can confirm that the requested note actually opened.
      const requests = new Set<string>();
      const joinOff = await listen<{
        prepare_capture?: boolean;
        id: string;
        ack: string;
        expires_at: number;
      }>(
        "workspace-join-note",
        async ({ payload }) => {
          if (
            disposed ||
            !/^calendar-note-ack-[A-Za-z0-9_-]{43}$/.test(payload?.ack)
          )
            return;
          const { id, ack, expires_at } = payload;
          if (requests.has(ack)) return;
          requests.add(ack);
          setTimeout(() => requests.delete(ack), 16000);
          const current = () =>
            !disposed && Number.isFinite(expires_at) && Date.now() < expires_at;
          const opened =
            current() &&
            (await openDocumentRef.current(id, null, undefined, current));
          if (
            opened &&
            current() &&
            payload.prepare_capture &&
            selectedRef.current?.id === id
          ) {
            const doc = selectedRef.current;
            flushSync(() => {
              setPreparedId(id);
              setEventId("");
              setTitle(doc.title);
              setCreate("meeting");
              setSelected(null);
            });
            void api
              .devices()
              .then(setDevices)
              .catch(() => {});
          }
          await emitTo({ kind: "App" }, ack, {
            id,
            opened: opened && current(),
          }).catch(() => {});
        },
        { target: "main" },
      );
      if (disposed) joinOff();
      else {
        cleanups.push(joinOff);
        void emitTo({ kind: "App" }, "workspace-join-ready").catch(() => {});
      }
      const joinErrorOff = await listen<string>(
        "workspace-join-error",
        ({ payload }) => toast.error(payload),
        { target: "main" },
      );
      if (disposed) joinErrorOff();
      else cleanups.push(joinErrorOff);
      // The meeting orb's "Open" button.
      const openOff = await listen<string>(
        "workspace-open-document",
        (event) => {
          setPage("library");
          void openDocumentRef.current(event.payload);
        },
      );
      if (disposed) openOff();
      else cleanups.push(openOff);
      const off = await listen<Download>(
        "workspace-download",
        ({ payload }) => {
          const current = transfer.current;
          if (current)
            setDownload(
              combineTransfer(current.plan, payload, current.primary),
            );
        },
      );
      if (disposed) off();
      else cleanups.push(off);
    };
    void register().catch(() => {});
    try {
      void getCurrentWebviewWindow()
        .onDragDropEvent(async (event) => {
          if (event.payload.type === "over" || event.payload.type === "enter")
            setDragging(true);
          if (event.payload.type === "leave") setDragging(false);
          if (event.payload.type === "drop") {
            setDragging(false);
            const paths = event.payload.paths.filter(
              (path) => !path.toLowerCase().endsWith(".ics"),
            );
            if (!paths.length) return;
            if (saveBarrier.current && !(await saveBarrier.current())) return;
            setFiles((previous) => [...new Set([...previous, ...paths])]);
            setCreate("import");
            setSelected(null);
          }
        })
        .then((off) => {
          if (disposed) off();
          else cleanups.push(off);
        })
        .catch(() => {});
    } catch {
      /* browser fixtures have no native window */
    }
    return () => {
      disposed = true;
      cleanups.forEach((off) => off());
    };
  }, [t]);
  // ⌘K / Ctrl+K asks a question from any screen: back to Home if the question
  // box isn't showing, then into it.
  const [askFocus, setAskFocus] = useState(0);
  const askShowing =
    !selected && !create && (page === "home" || page === "library");
  const askShowingRef = useRef(askShowing);
  askShowingRef.current = askShowing;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k")
        return;
      event.preventDefault();

      if (askShowingRef.current) {
        setAskFocus((n) => n + 1);
        return;
      }
      // Focus goes to the question box, not the page, after this navigation.
      void navigateRef
        .current("home", false)
        .then(() => setAskFocus((n) => n + 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const navigate = async (
    next: string,
    focusMain = true,
    nextFilter = "all",
  ) => {
    openTicket.current++;
    if (saveBarrier.current && !(await saveBarrier.current())) return;
    if (next !== page) {
      request.current++;
      setDocuments([]);
      setLoading(true);
    }
    agendaCursor.current = null;
    homeSelection.current = { day: null, event: "" };
    lastList.current = null;
    setSetupVoice(false);
    setPage(next);
    setFromNote(null);
    setPreparedId(null);
    setReturnToSetup(null);
    setSelected(null);
    setCreate(null);
    setQuery("");
    setFilter(nextFilter);
    setDates(noDates);
    setChecked(null);
    // Main is persistent. A later animation frame can steal focus from a
    // field the user has already started typing in on the next screen.
    if (focusMain) document.getElementById("main-content")?.focus();
  };
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // Closing a tray window keeps its webview alive. Leave optional setup on
  // close, but preserve open editors, files and any active meeting.
  useEffect(() => {
    if (page !== "voice" || selected || create || !isTauri()) return;
    const off = listen(
      "notebook-window-hidden",
      () => void navigateRef.current("home", false),
    );
    return () => {
      void off.then((stop) => stop()).catch(() => {});
    };
  }, [page, selected, create]);
  useLayoutEffect(() => {
    const main = document.getElementById("main-content");
    if (!main) return;
    const location = lastList.current;
    if (returning.current && !selected && location?.page === page && !create) {
      returning.current = false;
      lastList.current = null;
      main.scrollTop = location.top;
      const target = location.agenda
        ? main.querySelector<HTMLElement>(
            `[data-agenda-id="${CSS.escape(location.agenda)}"]`,
          )
        : main.querySelector<HTMLElement>(
            `[data-history-id="${CSS.escape(location.id)}"]`,
          );
      (target ?? main).focus({ preventScroll: true });
      return;
    }
    returning.current = false;
    main.scrollTop = 0;
  }, [page, create, selected?.id, settingsPage]);
  const chooseFiles = async () => {
    if (saveBarrier.current && !(await saveBarrier.current())) return;
    if (files.length && create !== "import") {
      setCreate("import");
      setSelected(null);
      return;
    }
    try {
      const result = await open({
        multiple: true,
        filters: [
          {
            name: t("workspace.audioFiles"),
            extensions: ["wav", "mp3", "m4a", "flac", "ogg"],
          },
        ],
      });
      if (result) {
        setFiles((previous) => [
          ...new Set([
            ...previous,
            ...(Array.isArray(result) ? result : [result]),
          ]),
        ]);
        setCreate("import");
        setSelected(null);
      }
    } catch (e) {
      toastError(t("workspace.errors.addFiles"), e);
    }
  };
  const importing = useRef(false);
  useEffect(() => {
    if (entry === "import" && !importing.current) {
      importing.current = true;
      void chooseFiles();
    }
  }, [entry]);
  const beginMeeting = async (draft?: Document) => {
    if (submitLock.current || feed.document()) return;
    if (saveBarrier.current && !(await saveBarrier.current())) return;
    setFromNote(draft?.id ?? null);
    setTargetApp("");
    setPreparedId(draft?.id ?? null);
    setEventId("");
    if (draft) setTitle(draft.title);
    setCreate("meeting");
    if (!draft) setSelected(null);
  };
  const submit = async (draft?: Document) => {
    const meeting = !!draft || create === "meeting";
    if (submitLock.current || (meeting && (!micReady || feed.document())))
      return;
    submitLock.current = true;
    const timing =
      create === "import" && files.length === 1
        ? meetingTiming.begin("import")
        : undefined;
    let measuredImport: string | undefined;
    setWorking(true);
    try {
      if (meeting) {
        setCaptureError("");
        if (fromNote && selected?.id === fromNote) {
          const barrier = saveBarrier.current;
          if (
            !barrier ||
            !(await barrier()) ||
            barrier !== saveBarrier.current ||
            selectedRef.current?.id !== fromNote ||
            feed.document()
          )
            return;
        }
        const prepared =
          draft?.id ??
          preparedId ??
          (eventId ? (await api.prepare(title, eventId)).id : null);
        stopAll();
        const started = await api.start({
          prepared_id: prepared,
          // The editor can rename the page while setup is open. A blank
          // override tells native capture to keep the latest saved title.
          title:
            draft?.title ??
            (fromNote && selected?.id === fromNote ? "" : title),
          microphone_id: device || null,
          system_audio: useMac,
          screen: screenSession.options,
          options: recordingOptions,
          target_bundle_id: !draft && useMac && targetApp ? targetApp : null,
        });
        if (!started.document_id)
          throw new Error(t("workspace.errors.startMeeting"));

        feed.publish(started);
        setFromNote(null);
        setTitle("");
        setPreparedId(null);
        setEventId("");
        // Open the meeting on your notes, the way you'd start typing in one.
        setCreate(null);
        await openDocument(
          started.document_id,
          null,
          undefined,
          undefined,
          "note",
        );
        void refresh();
        return;
      } else {
        setImportProgress({
          name: files[0]?.split(/[\\/]/).pop() ?? "",
          copied: 0,
          total: 1,
        });
        // Persist before IPC so a process exit cannot lose the retry identity.
        writeSetup("import-request", importRequest.current);
        const result = await api.import(
          files,
          runOptions,
          importRequest.current,
        );
        if (timing?.imported(result.documents))
          measuredImport = result.documents[0].id;
        setImportErrors(result.errors);
        setFiles(result.remaining_paths);
        writeSetup("pending-files", result.remaining_paths);
        if (!result.remaining_paths.length) {
          importRequest.current = crypto.randomUUID();
          writeSetup("import-request", importRequest.current);
        }
        if (!result.documents.length) return;
      }
      setCreate(null);
      setPage("library");
      if (measuredImport && !(await openDocument(measuredImport)))
        timing?.failed();
      await refresh();
    } catch (e) {
      timing?.failed();
      if (meeting) {
        setCaptureError(String(e));
        setCaptureAttempt((v) => v + 1);
        void feed.refresh().catch(() => {});
        return;
      }
      toastError(t("workspace.errors.startImport"), e);
    } finally {
      submitLock.current = false;
      setWorking(false);
      setImportProgress(null);
    }
  };
  const control = async (operation: CaptureAction) => {
    const id = feed.document();
    if (!id || captureLock.current) return;
    captureLock.current = true;
    feed.invalidate();
    const timing =
      operation === "stop" && id ? meetingTiming.begin("stop", id) : undefined;
    if (timing) meetingTiming.selection(selectedRef.current?.id);
    setCaptureOperation(operation);
    try {
      const next = await api.control(operation);
      if (feed.document() === id) feed.publish(next);
      await refresh();
    } catch (e) {
      timing?.failed();
      void feed.refresh().catch(() => {});
      toastError(t("workspace.errors.controlRecording"), e);
    } finally {
      captureLock.current = false;
      setCaptureOperation(null);
    }
  };
  // Where to start in the transcript that opens, e.g. from a citation.
  const [openAt, setOpenAt] = useState<number | null>(null);
  const [openSegment, setOpenSegment] = useState<string | null>(null);
  // The meeting just started from here, whose notes take focus once.
  const [firstCaret, setFirstCaret] = useState<number>();
  const [focusNotesFor, setFocusNotesFor] = useState<string | null>(null);
  // Bumped on every open, so the transcript takes focus once per open.
  const [openToken, setOpenToken] = useState(0);
  // Only the latest open wins when opens overlap.
  const openTicket = useRef(0);
  const openDocument = async (
    id: string,
    at: number | null = null,
    match?: Pick<DocumentSummary, "match_segment_id" | "revision">,
    joinPending?: () => boolean,
    origin?: "pinned" | "filing" | "note",
    agendaId?: string,
  ): Promise<boolean> => {
    const ticket = ++openTicket.current;
    const barrier = saveBarrier.current;
    const current = () =>
      ticket === openTicket.current &&
      (!joinPending || (joinPending() && barrier === saveBarrier.current));
    try {
      if (barrier && !(await barrier())) return false;
      if (!current()) return false;
      const doc = await api.get(id);
      if (!current() || doc?.id !== id) return false;
      // New edits can arrive during the fetch. A failed save keeps the old
      // page and draft intact and tells native Join to leave the link closed.
      if (joinPending && barrier && !(await barrier())) return false;
      if (!current()) return false;
      const commit = () => {
        if (joinPending || (origin && page === "trash")) setPage("library");
        if (!selectedRef.current) {
          lastList.current = {
            page,
            top: document.getElementById("main-content")?.scrollTop ?? 0,
            id,
            agenda: agendaId ?? null,
          };
        }
        setReaderNavigation(false);
        setOpenFiling(origin === "filing");
        setFocusNotesFor(origin === "note" ? id : null);
        setFirstCaret(undefined);
        setFromNote(null);
        setPreparedId(null);
        setOpenAt(at);
        // A replacement transcript may reuse IDs at different timestamps.
        setOpenSegment(
          match && doc.revision === match.revision
            ? (match.match_segment_id ?? null)
            : null,
        );
        setOpenToken((token) => token + 1);
        setSelected(doc);
        setCreate(null);
      };
      if (joinPending) {
        flushSync(commit);
        return joinPending() && selectedRef.current?.id === id;
      }
      commit();
      return true;
    } catch (e) {
      if (current()) toastError(t("workspace.errors.openTranscript"), e);
      return false;
    }
  };
  const openDocumentRef = useRef(openDocument);
  openDocumentRef.current = openDocument;
  const active = jobs;
  const [installingBundle, setInstallingBundle] = useState("");
  const remaining = (pack: ModelPack) =>
    Math.max(0, packBytes(pack) - (pack.staged_bytes || 0));
  const displayBytes = useDisplayBytes(meetingI18n.language);
  const preferredMixed =
    availableModels(installed, "mixed").models[0]?.value ??
    (packs.some((p) => p.id === "trelis") ? "trelis" : "indic-flex");
  const preferredLabel =
    preferredMixed === "trelis"
      ? "Trelis"
      : preferredMixed === "maya"
        ? "Maya"
        : "Flex";
  const missingPacks = packs.filter(
    (p) =>
      mixedPacks(options.model, options.speaker_model ?? undefined).includes(
        p.id,
      ) && !installed.includes(p.id),
  );
  async function installGroup(plan: ModelPack[], primary?: string) {
    const steps = plan.map((p) => ({ ...p }));
    transfer.current = { plan: steps, primary };
    try {
      for (const pack of steps) {
        if (!primary) setInstallingBundle(pack.name);
        setDownload(
          combineTransfer(
            steps,
            {
              id: pack.id,
              downloaded: pack.staged_bytes || 0,
              total: packBytes(pack),
            },
            primary,
          ),
        );
        await api.install(pack.id);
        pack.staged_bytes = packBytes(pack);
        setVerification((previous) => ({ ...previous, [pack.id]: true }));
      }
    } finally {
      transfer.current = null;
      setDownload(null);
      setInstallingBundle("");
      await loadPacks();
    }
  }
  async function installBundle() {
    try {
      await installGroup(missingPacks);
    } catch (e) {
      toast.error(String(e));
    }
  }
  const chooseEngine = (model: string) =>
    setOptions(selectEngine(options, model));
  const sound = !!settings?.audio_feedback && !recordingId;
  useEffect(() => {
    if (!sound) stopAll();
  }, [sound]);
  const openNote = async (
    id = "new",
    eventTitle = "",
    text: string | null = null,
    file = false,
  ) => {
    if (saveBarrier.current && !(await saveBarrier.current())) return;
    try {
      const events =
        id === "new" || eventTitle ? [] : await api.upcomingMeetings();
      const note = await api.prepare(
        eventTitle || events.find((e) => e.id === id)?.title || "",
        id === "new" ? null : id,
        text,
      );

      setShowPaste(false);
      if (text !== null) setPaste("");
      if (
        !(await openDocument(
          note.id,
          null,
          undefined,
          undefined,
          file ? "filing" : "note",
          id === "new" ? undefined : id,
        ))
      )
        return;
      if (sound) play("open");
      void refresh();
    } catch (e) {
      toast.error(String(e));
    }
  };
  // Welcome and voice practice are separate drafts. Hold unsubmitted text in
  // memory only. A retry after a read failure reopens the same saved page.
  const [firstDraft, setFirstDraft] = useState(welcomeSeed);
  const welcomeIntent = useRef(entry);
  const [keeping, setKeeping] = useState(false);
  const savingFirst = useRef(false);
  const pendingNote = useRef<
    Partial<Record<"welcome" | "voice", { id: string; text: string }>>
  >({});
  const keepPrivateNote = async (
    source: "welcome" | "voice",
    seed: WelcomeSeed,
    setup = false,
  ) => {
    if (savingFirst.current) return;
    savingFirst.current = true;
    setKeeping(true);
    const ticket = openTicket.current;
    try {
      const saved = pendingNote.current[source];
      const { id } =
        saved && saved.text === seed.text
          ? saved
          : await api.prepare(
              setup ? "" : t("a1.untitled", "Untitled note"),
              null,
              null,
              seed.text,
            );
      pendingNote.current[source] = { id, text: seed.text };
      void refreshRef.current();
      if (ticket !== openTicket.current) return;
      if (!(await openDocument(id, null, undefined, undefined, "note"))) {
        throw new Error(t("workspace.errors.openTranscript"));
      }
      delete pendingNote.current[source];
      if (source === "welcome") setFirstDraft(undefined);
      setFirstCaret(seed.caret);
      if (setup && !feed.document()) {
        setFromNote(id);
        setPreparedId(id);
        setTargetApp("");
        setEventId("");
        setCreate("meeting");
      }
    } finally {
      setKeeping(false);
      savingFirst.current = false;
    }
  };
  const keepWelcome = () => {
    if (!firstDraft) return;
    void keepPrivateNote(
      "welcome",
      firstDraft,
      welcomeIntent.current === "record",
    ).catch((error) =>
      toastError(
        t("a1.saveFailed", "Couldn’t open your note. Try again."),
        error,
      ),
    );
  };
  const openedWelcome = useRef(false);
  useEffect(() => {
    if (openedWelcome.current || !firstDraft) return;
    openedWelcome.current = true;
    if (entry === "note" || (entry === "record" && firstDraft.text.trim()))
      keepWelcome();
  }, [entry, firstDraft]);
  const continueWelcomeNote =
    firstDraft?.text.trim() || (firstDraft && entry === "note") ? (
      <button
        type="button"
        className="a1-continue"
        onClick={keepWelcome}
        disabled={keeping}
      >
        <PenLine size={16} aria-hidden />
        {keeping
          ? t("a1.opening", "Opening your note…")
          : t("a1.continuePrivate", "Continue your private note")}
        <ArrowRight size={15} aria-hidden />
      </button>
    ) : null;
  const findMeeting = () =>
    void navigateRef
      .current("library", false)
      .then(() =>
        requestAnimationFrame(() =>
          document.querySelector<HTMLInputElement>(".ws-search input")?.focus(),
        ),
      );
  const closePaste = () => {
    setShowPaste(false);
    pasteToggle.current?.focus();
  };
  const openNoteRef = useRef(openNote);
  openNoteRef.current = openNote;
  useEffect(() => {
    const id = sessionStorage.getItem("ss-open-note");
    if (id) {
      sessionStorage.removeItem("ss-open-note");
      void openNoteRef.current(id);
    }
    const listeners = !isTauri()
      ? []
      : [
          listen<string>(
            "calendar-open-note",
            (e) => void openNoteRef.current(e.payload),
          ),
          listen("calendar-updated", () => void loadCalendar()),
        ];
    const keys = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector("dialog[open], [aria-modal=true]")
      )
        return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setFinding(true);
      } else if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "f"
      ) {
        e.preventDefault();
        findMeeting();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        void openNoteRef.current();
      }
    };
    window.addEventListener("keydown", keys);
    return () => {
      window.removeEventListener("keydown", keys);
      listeners.forEach((p) => void p.then((off) => off()).catch(() => {}));
    };
  }, [loadCalendar]);
  const onOpen = (id: string, start: number | null) =>
    void openDocument(id, start);
  const onSetupEngine = () => {
    void navigate("settings");
    setSettingsPage("meetings");
  };
  const ask = (
    <AskPanel
      onOpen={onOpen}
      onSetupEngine={onSetupEngine}
      focusRequest={askFocus}
      shortcut={t(
        osType === "macos"
          ? "workspace.ask.shortcut"
          : "workspace.ask.shortcutOther",
      )}
      meetings={documents.some((doc) => doc.source !== "dictation")}
    />
  );

  const recent = home
    ? documents
        .filter(
          (d) =>
            !busy(d.stage) &&
            !attention.slice(0, 5).some((a) => a.id === d.id) &&
            d.source !== "dictation",
        )
        .slice(0, 8)
    : [];
  const fileFromHome = (id: string) => {
    setChecked([id]);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLInputElement>(".ss-home-selection input[type=text]")
        ?.focus(),
    );
  };
  const renderRows = (
    items: ActiveDocument[],
    libraryResults = false,
    isHistory = false,
  ) => (
    <div className="ws-document-list">
      {items.map((doc, index) => (
        <div key={doc.id}>
          {home &&
            (!index ||
              day(doc.created_at) !== day(items[index - 1].created_at)) && (
              <h3 className="day-label">{day(doc.created_at)}</h3>
            )}
          <div
            className="ws-document-row"
            data-history={isHistory || undefined}
          >
            {isHistory && (
              <label className="ss-history-check">
                <input
                  type="checkbox"
                  aria-label={t("desktop.selectNote", { title: doc.title })}
                  checked={checked?.includes(doc.id) ?? false}
                  disabled={movingNotes}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...(checked ?? []), doc.id]
                      : (checked ?? []).filter((id) => id !== doc.id);
                    setChecked(next.length ? next : null);
                  }}
                />
              </label>
            )}
            {libraryResults &&
              checked !== null &&
              doc.source !== "dictation" && (
                <label className="ws-pick-row">
                  <input
                    type="checkbox"
                    aria-label={doc.title}
                    checked={checked.includes(doc.id)}
                    disabled={
                      movingNotes ||
                      (checked.length >= 100 && !checked.includes(doc.id))
                    }
                    onChange={(e) =>
                      setChecked(
                        e.target.checked
                          ? [...checked, doc.id]
                          : checked.filter((id) => id !== doc.id),
                      )
                    }
                  />
                </label>
              )}
            <button
              className="ws-document-main"
              data-history-id={doc.id}
              onClick={() =>
                void openDocument(
                  doc.id,
                  null,
                  libraryResults ? doc : undefined,
                )
              }
            >
              <span
                className={`ws-source-icon ${doc.source}`}
                aria-hidden="true"
              >
                {doc.source === "meeting" ? (
                  <Avatar identity={doc.id} />
                ) : doc.source === "file" ? (
                  <Upload size={18} />
                ) : (
                  <Mic size={19} />
                )}
              </span>
              <span className="ws-document-title">
                <strong dir="auto">{doc.title}</strong>
                {isHistory ? (
                  <span className="ss-row-context">
                    {doc.speaker_preview?.length
                      ? doc.speaker_preview.join(", ")
                      : doc.speaker_count
                        ? t("workspace.speakerCount", {
                            count: doc.speaker_count,
                          })
                        : t(`workspace.source.${doc.source}`)}
                    {!!doc.speaker_preview?.length &&
                      doc.speaker_count > doc.speaker_preview.length &&
                      t("desktop.moreSpeakers", {
                        count: doc.speaker_count - doc.speaker_preview.length,
                      })}
                    {doc.folder && ` · ${doc.folder}`}
                    {doc.duration > 0 && ` · ${duration(doc.duration)}`}
                  </span>
                ) : (
                  <span>
                    {t(`workspace.source.${doc.source}`)} ·{" "}
                    {new Date(doc.created_at * 1000).toLocaleDateString()}{" "}
                    {doc.duration > 0 && `· ${duration(doc.duration)}`}
                    {doc.speaker_count > 0 &&
                      ` · ${t("workspace.speakerCount", { count: doc.speaker_count })}`}
                    {!!doc.folders?.length
                      ? ` · ${doc.folders.join(" · ")}`
                      : doc.folder && ` · ${doc.folder}`}
                    {doc.notes_available && ` · ${t("workspace.notes")}`}
                  </span>
                )}
                {libraryResults && doc.match_excerpt && (
                  <span className="ws-match-excerpt">{doc.match_excerpt}</span>
                )}
              </span>
              {home && doc.stage === "complete" && !doc.stage_errors?.length ? (
                <time>{clock(doc.created_at)}</time>
              ) : (
                <span className={`ws-status ${doc.stage}`}>
                  <span />
                  {doc.segment_count > 0 &&
                  ((doc.stage_errors ?? []).length > 0 ||
                    doc.stage === "failed")
                    ? t("workspace.transcriptReadyWarning")
                    : t(`workspace.stage.${doc.stage}`)}
                  {["transcribing", "diarizing", "notes"].includes(
                    doc.stage,
                  ) && (
                    <WorkProgress
                      key={doc.attempt_id}
                      progress={doc.progress}
                      work={doc.work}
                    />
                  )}
                </span>
              )}
              <ArrowUpRight size={16} className="ws-row-arrow" />
            </button>
            {isHistory && !checked && (
              <HistoryActions
                doc={doc}
                onFile={() => fileFromHome(doc.id)}
                onOpen={() => void openDocument(doc.id)}
                onTrash={() =>
                  setTrashCandidate({ id: doc.id, title: doc.title })
                }
              />
            )}
            {page === "trash" && (
              <button
                className="ws-text-button"
                onClick={() =>
                  void api
                    .trash(doc.id, false)
                    .then(refresh)
                    .catch((e) => toast.error(String(e)))
                }
              >
                {meetingI18n.t("workspace.personal.restore")}
              </button>
            )}
            {busy(doc.stage) &&
              !["recording", "paused"].includes(doc.stage) && (
                <button
                  className="ws-icon-button"
                  aria-label={t("workspace.cancelJob", { title: doc.title })}
                  onClick={async () => {
                    try {
                      await api.cancel(doc.id);
                      await refresh();
                    } catch (e) {
                      toastError(t("workspace.errors.cancelJob"), e);
                    }
                  }}
                >
                  <X size={16} />
                </button>
              )}
          </div>
        </div>
      ))}
    </div>
  );
  const pickerState = {
    packs,
    verification,
    verifying,
    download,
    runtime,
    displayBytes,
  };
  const modelOptions = (
    <div className="ws-form-grid">
      <ModelPicker
        {...pickerState}
        label={t("workspace.transcriptionModel")}
        value={options.model}
        onChange={chooseEngine}
        options={[
          // Keep the preferred Hinglish path adjacent to Maya for keyboard
          // navigation when an older local installation offers Flex first.
          ...(preferredMixed === "indic-flex"
            ? [...speechEngines].reverse()
            : speechEngines),
          { value: "small", label: "Whisper Small" },
          { value: "medium", label: "Whisper Medium" },
          { value: "qwen3-asr", label: t("workspace.meetingEngines.accurate") },
          { value: "large", label: t("workspace.meetingEngines.large") },
          { value: "turbo", label: t("workspace.meetingEngines.balanced") },
          {
            value: "parakeet-tdt-0.6b-v3",
            label: t("workspace.meetingEngines.fastest"),
          },
          { value: "native", label: t("workspace.currentDictationModel") },
        ]}
      />
      {!mixed(options.model) && (
        <>
          <WsSelect
            label={t("workspace.language")}
            value={options.language}
            onChange={(language) => setOptions({ ...options, language })}
            options={[
              ...new Set([
                "auto",
                options.language,
                ...(assessment?.languages ??
                  (options.model === "qwen3-asr"
                    ? ["English"]
                    : LANGUAGES.filter((l) => l.value !== "auto").map(
                        (l) => l.value,
                      ))),
              ]),
            ].map((value) => ({
              value,
              label:
                value === "auto"
                  ? t("workspace.autoLanguage")
                  : (LANGUAGES.find((l) => l.value === value)?.label ?? value),
            }))}
          />
          <WsToggle
            checked={options.speakers}
            onChange={(speakers) => setOptions({ ...options, speakers })}
            label={t("workspace.detectSpeakers")}
            hint={`Nemotron 3 · ${t("workspace.speakersHint")}`}
          />
        </>
      )}
      {(options.speakers || mixed(options.model)) && (
        <ModelPicker
          {...pickerState}
          label={t("meetingModels.speakers")}
          value={options.speaker_model ?? "nemotron-3"}
          onChange={(id) =>
            setOptions({ ...options, speaker_model: speakerModel(id) })
          }
          options={[...speakerEngines]}
        />
      )}
      <ModelPicker
        {...pickerState}
        label={t("workspace.localNotes")}
        value={options.notes_model ?? ""}
        onChange={(value) =>
          setOptions({ ...options, notes_model: value || null })
        }
        options={[
          { value: "", label: t("workspace.noAutomaticNotes") },
          { ...compactNotes, label: t("meetingModels.quick") },
          { value: "qwen3.5-9b", label: t("meetingModels.detailed") },
          { value: "qwen3.6-27b", label: t("workspace.notesModel27") },
        ]}
      />
      {options.notes_model && (
        <WsSelect
          label={t("workspace.templates.label")}
          value={options.notes_template ?? "general"}
          onChange={(value) =>
            setOptions({
              ...options,
              notes_template: value === "general" ? null : value,
            })
          }
          options={NOTE_TEMPLATES.map((id) => ({
            value: id,
            label: t(`workspace.templates.names.${id}`),
          }))}
        />
      )}
    </div>
  );
  const processingChoices = create ? (
    <>
      <h2>{t("workspace.processing")}</h2>
      <div
        className="ws-presets"
        role="group"
        aria-label={t("workspace.processing")}
      >
        <button
          className="ws-secondary"
          aria-pressed={options.model === preferredMixed}
          onClick={() => chooseEngine(preferredMixed)}
        >
          {t("meetingModels.hinglish", { model: preferredLabel })}
        </button>
        <button
          className="ws-secondary"
          aria-pressed={activePreset === "fast"}
          onClick={() =>
            setOptions({
              ...selectEngine(options, fastEnglish(installed)),
              language: fastEnglish(installed) === "native" ? "auto" : "en",
              speakers: false,
              notes_model: null,
            })
          }
        >
          {t("workspace.presetFast")}
        </button>
        <button
          className="ws-secondary"
          aria-pressed={activePreset === "detailed"}
          onClick={() =>
            setOptions({
              ...selectEngine(options, "qwen3-asr"),
              language: "en",
              speakers: false,
              notes_model: null,
            })
          }
        >
          {t("workspace.presetDetailed")}
        </button>
        <button
          className="ws-secondary"
          aria-pressed={activePreset === "notes"}
          onClick={() =>
            setOptions({
              ...options,
              notes_model: notesChoice(installed, options.notes_model),
            })
          }
        >
          {t("workspace.presetNotes")}
        </button>
      </div>
      <div className="ws-capability-note ws-engine-route">
        <span>
          {t(
            enginePinned ? "meetingModels.pinned" : "meetingModels.automatic",
            {
              model: modelLabel(options.model),
            },
          )}
        </span>
        {proposed && (
          <div role="status">
            {t(usingBackup ? "meetingModels.using" : "meetingModels.backup", {
              model: [
                modelLabel(proposed.next.model),
                proposed.next.speakers &&
                  modelLabel(proposed.next.speaker_model ?? "nemotron-3"),
                proposed.next.notes_model,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
            {enginePinned && (
              <button
                type="button"
                className="ws-text-button"
                onClick={() =>
                  setBackup({ ...proposed, useOnce: !proposed.useOnce })
                }
              >
                {t(
                  proposed.useOnce
                    ? "meetingModels.cancel"
                    : "meetingModels.useOnce",
                )}
              </button>
            )}
          </div>
        )}
        <details>
          <summary>{t("meetingModels.guide")}</summary>
          <p>{t("meetingModels.mixedOrder")}</p>
          <p>{t("meetingModels.englishOrder")}</p>
          <p>{t("meetingModels.notesOrder")}</p>
        </details>
      </div>
      {mixed(options.model) && (
        <section className="mixed-setup">
          <strong>
            {speechEngines.find((e) => e.value === options.model)?.label}
          </strong>
          <p>
            {meetingI18n.t(
              "workspace.personal.nemotron3SeparatesSpeakersAfterRecordingHindi",
            )}
          </p>
          {options.model === "indic-flex" && (
            <p>
              {installed.includes("indic-flex-kv")
                ? t("setupFix.cached", "Cached decoder installed")
                : t(
                    "setupFix.cachedHelp",
                    "Flex setup includes the cached decoder for faster first use. Existing installations can still use the standard decoder.",
                  )}
            </p>
          )}
          {missingPacks.length > 0 && (
            <>
              <p>
                {meetingI18n.t("workspace.personal.fromHuggingFace")}{" "}
                {missingPacks
                  .map((p) => p.name + " (" + p.license + ")")
                  .join(", ")}
              </p>
              <button
                className="ws-secondary"
                disabled={!!download || !!installingBundle}
                onClick={() => void installBundle()}
              >
                {installingBundle
                  ? (download?.verifying
                      ? t("workspace.verifyingFiles", "Verifying files…")
                      : t("workspace.downloading")) +
                    " · " +
                    installingBundle
                  : t("workspace.download") +
                    " · " +
                    displayBytes(
                      missingPacks.reduce((n, pack) => n + remaining(pack), 0),
                    )}
              </button>
              {storage && (
                <p>
                  {t("workspace.freeStorage")} ·{" "}
                  {displayBytes(storage.free_bytes)}
                </p>
              )}
              {installingBundle && (
                <>
                  {download && (
                    <TransferStatus
                      download={download}
                      displayBytes={displayBytes}
                    />
                  )}
                  <button
                    className="ws-text-button"
                    onClick={() => void api.cancelDownload()}
                  >
                    {meetingI18n.t("workspace.personal.cancel")}
                  </button>
                </>
              )}
            </>
          )}
        </section>
      )}
      <details className="ws-processing-details">
        <summary>{t("workspace.processingDetails")}</summary>
        <p className="ws-capability-note">
          {t(
            "workspace.finalOnly",
            "These choices apply to final meeting transcripts or imported recordings. Voice typing controls the live preview.",
          )}
        </p>
        {modelOptions}
      </details>
      {ready && (
        <p className="ws-capability-note">
          {t(`workspace.timing.${ready.timing}`, {
            model: ready.transcription_model,
          })}
        </p>
      )}
      {assessment && options.notes_model && (
        <p className="ws-capability-note">
          {t("workspace.memoryAvailable", {
            gb: (assessment.available_memory_bytes / 1024 ** 3).toFixed(1),
          })}{" "}
          {assessment.notes_observation
            ? t("workspace.memoryObserved", {
                gb: (
                  assessment.notes_observation.peak_bytes /
                  1024 ** 3
                ).toFixed(1),
                count: assessment.notes_observation.samples,
              })
            : t("workspace.memoryUnmeasured")}
        </p>
      )}
      {ready && !ready.can_process && (
        <div className="ws-alert" role="status">
          <p>
            {create === "import"
              ? t(
                  "setupFix.import",
                  "Choose an installed engine or download the missing files to transcribe this audio.",
                )
              : t("workspace.setupNeeded")}
          </p>
          <ul>
            {ready.issues.map((issue, i) => (
              <li key={i}>
                {t(`workspace.readiness.${issue.code}`, {
                  model: issue.model,
                })}
              </li>
            ))}
          </ul>
          {ready.issues.some((issue) => issue.code === "memory") && (
            <button
              type="button"
              onClick={() => setReadinessCheck((v) => v + 1)}
            >
              {t("workspace.recheckMemory")}
            </button>
          )}
          <button
            onClick={async () => {
              if (saveBarrier.current && !(await saveBarrier.current())) return;
              setSelected(null);
              setReturnToSetup(create);
              setPage("settings");
              setSettingsPage("models");
              setCreate(null);
            }}
          >
            {t("workspace.modelSetup")}
          </button>
          {((options.speakers && !mixed(options.model)) ||
            options.notes_model) && (
            <button
              onClick={() =>
                setOptions({
                  ...options,
                  speakers: mixed(options.model),
                  notes_model: null,
                })
              }
            >
              {t("workspace.withoutEnhancements")}
            </button>
          )}
        </div>
      )}
    </>
  ) : null;
  const inlineSetup =
    !!fromNote && selected?.id === fromNote && create === "meeting";
  const closeSetup = () => {
    if (submitLock.current) return;
    setCreate(null);
    setFromNote(null);
    setPreparedId(null);
    setEventId("");
    setTargetApp("");
  };
  const captureSection = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (create !== "meeting") return;
    captureSection.current?.focus({ preventScroll: true });
  }, [create, inlineSetup]);
  const capturePane =
    create === "meeting" ? (
      <section
        ref={captureSection}
        tabIndex={-1}
        aria-label={t("workspace.recordMeeting")}
        className={`ws-creation capture-page${inlineSetup ? " a1-recording-setup" : ""}`}
        onKeyDown={(event) => {
          if (
            event.key === "Escape" &&
            !event.defaultPrevented &&
            !event.nativeEvent.isComposing &&
            !(event.target as HTMLElement).closest(
              '[aria-expanded="true"],[role="listbox"]',
            )
          ) {
            event.preventDefault();
            event.stopPropagation();
            closeSetup();
          }
        }}
      >
        <button
          type="button"
          className="ws-text-button"
          disabled={working}
          onClick={closeSetup}
        >
          <ArrowLeft size={16} aria-hidden />
          {inlineSetup
            ? t("a1.keepWriting", "Keep writing")
            : t("workspace.back")}
        </button>
        {inlineSetup ? (
          <h2>{t("a1.source", "What should we record?")}</h2>
        ) : (
          <div className="capture-hero">
            <Scenery scene={9} />
            <h1>{t("workspace.recordMeeting")}</h1>
            <input
              aria-label={t("workspace.title")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("workspace.meetingTitle")}
            />
          </div>
        )}
        <div
          className="a1-audio-source"
          role="group"
          aria-label={t("a1.audioSource", "Audio source")}
        >
          <button
            type="button"
            aria-pressed={!system}
            disabled={working}
            onClick={() => setSystem(false)}
          >
            <Mic size={16} aria-hidden />
            {t("capture.mic", "Mic only")}
          </button>
          <button
            type="button"
            aria-pressed={system}
            disabled={working}
            onClick={() => setSystem(true)}
          >
            <AudioLines size={16} aria-hidden />
            {t("capture.both", "Mic + computer")}
          </button>
        </div>
        <div className="capture-lines">
          <WsSelect
            label={t("workspace.microphone")}
            value={device}
            onChange={setDevice}
            options={[
              { value: "", label: t("workspace.defaultMicrophone") },
              ...devices.map((d) => ({ value: d.id, label: d.name })),
            ]}
          />
          {captureCheckError ? (
            <div role="alert">
              <WsErrorDetail
                message={t("workspace.errors.captureCheck")}
                detail={captureCheckError}
              />
              <button onClick={() => setCaptureAttempt((v) => v + 1)}>
                {t("workspace.retry")}
              </button>
            </div>
          ) : !captureReadiness ? (
            <p role="status">{t("capture.checking", "Checking microphone…")}</p>
          ) : !captureReadiness.supported ? (
            <p role="alert">{t("workspace.captureUnsupported")}</p>
          ) : !captureReadiness.microphone ? (
            <button
              className="capture-allow"
              onClick={() => void requestInput("microphone")}
            >
              {requested.microphone
                ? t("capture.openMicrophone", "Open Microphone settings")
                : t("workspace.allowMicrophone")}
            </button>
          ) : missingInput ? (
            <p role="alert">
              {t("workspace.microphoneUnavailable")}{" "}
              <button onClick={() => setCaptureAttempt((v) => v + 1)}>
                {t("workspace.retry")}
              </button>
            </p>
          ) : null}
          {system && captureReadiness?.supported && !captureReadiness.system ? (
            <div className="capture-missing">
              <span>{t("capture.noMac", "Computer audio is off")}</span>
              <button
                className="capture-allow"
                onClick={() => void requestInput("system")}
              >
                {requested.system
                  ? t(
                      "capture.openComputer",
                      "Open Screen & System Audio settings",
                    )
                  : t("workspace.allowComputerAudio")}
              </button>
            </div>
          ) : null}
          {useMac && (callApps.length > 0 || targetApp) && (
            <WsSelect
              label={t("workspace.captureFrom.label")}
              value={targetApp}
              onChange={setTargetApp}
              options={[
                {
                  value: "",
                  label: t("workspace.captureFrom.allApps"),
                },
                ...callApps.map((app) => ({
                  value: app.bundle_id,
                  label: app.name,
                })),
              ]}
            />
          )}
        </div>
        <div className="capture-action">
          <button
            className="ws-primary"
            disabled={working || !micReady || !!recordingId}
            onClick={() => void submit()}
          >
            {working ? (
              <>
                <GlowOrb state="idle" level={0} size={22} />
                {t("meetingOrb.starting", "Starting…")}
              </>
            ) : (
              <>
                <Mic size={17} aria-hidden />
                {micReady && !useMac
                  ? t("capture.only", "Record mic only")
                  : ready && !ready.can_process
                    ? t("workspace.recordForLater")
                    : t("workspace.startRecording")}
              </>
            )}
          </button>
          <span>
            {screenEnabled && (
              <strong>{t("capture.context", "Screen context on")} · </strong>
            )}
            {usingBackup ? (
              <span>
                {t("meetingModels.using", {
                  model: modelLabel(runOptions.model),
                })}
              </span>
            ) : ready && !ready.can_process ? (
              t("workspace.setupNeeded")
            ) : (
              t("capture.after", "Transcribes when you stop.")
            )}
          </span>
        </div>
        {captureError && <p role="alert">{captureError}</p>}
        <ScreenSetup
          session={screenSession}
          disabled={working}
          bundle={useMac ? targetApp : ""}
          computerAudio={useMac}
          speakerSeparation={recordingOptions.speakers}
        />
        <details className="capture-options">
          <summary>
            <SlidersHorizontal size={15} />
            {t("capture.options", "Recording options")}
            {proposed && !usingBackup && (
              <span>
                {t("meetingModels.backup", {
                  model: modelLabel(proposed.next.model),
                })}
              </span>
            )}
          </summary>
          {!preparedId && agenda.length > 0 && (
            <WsSelect
              label={meetingI18n.t("workspace.personal.calendarEvent")}
              value={eventId}
              onChange={(id) => {
                setEventId(id);
                setTitle(agenda.find((e) => e.id === id)?.title ?? "");
              }}
              options={[
                { value: "", label: "No event" },
                ...agenda.map((e) => ({
                  value: e.id,
                  label:
                    day(e.start) + " · " + clock(e.start) + " · " + e.title,
                })),
              ]}
            />
          )}
          <button className="ws-text-button" onClick={copyConsentMessage}>
            {t("workspace.consent.copy")}
          </button>
          {processingChoices}
        </details>
      </section>
    ) : null;
  // Returning users can revisit the first page without re-running onboarding,
  // losing a voice draft, or changing the next launch destination.
  if (page === "welcome" && !selected && !create && !recordingId) {
    return (
      <Welcome
        initial={firstDraft}
        onStart={async (action, seed) => {
          welcomeIntent.current = action;
          if (action === "note" || (action === "record" && seed.text.trim())) {
            await keepPrivateNote("welcome", seed, action === "record");
            setPage("home");
            return;
          }
          setFirstDraft(seed.text.trim() ? seed : undefined);
          await navigate(action === "voice" ? "voice" : "home");
          if (action === "voice") setSetupVoice(true);
          if (action === "record") await beginMeeting();
          if (action === "import") await chooseFiles();
        }}
      />
    );
  }
  return (
    <div
      className="ws-shell"
      data-reader={!!selected}
      data-collapsed={sidebarHidden}
    >
      {finding && (
        <QuickFind
          folders={folders}
          upcoming={upcoming}
          close={() => setFinding(false)}
          note={(event) => void openNote(event?.id, event?.title)}
          read={(doc) =>
            void openDocument(doc.id, null, doc, undefined, "pinned")
          }
          go={(id, filter) => void navigate(id, true, filter)}
        />
      )}
      <a className="ws-skip" href="#main-content">
        {t("workspace.skipToContent")}
      </a>
      <button
        className="ss-sidebar-toggle"
        type="button"
        aria-label={t("desktop.sidebar")}
        title={t("desktop.sidebar")}
        aria-expanded={!sidebarHidden}
        aria-controls="ss-navigation"
        onClick={toggleSidebar}
      >
        <PanelLeft size={17} />
      </button>
      <aside className="ws-sidebar" id="ss-navigation" hidden={sidebarHidden}>
        <div className="ws-brand">
          <SilkScribeWordmark height={25} width={130} />
        </div>
        <button
          type="button"
          className="ss-quick-search"
          aria-keyshortcuts="Meta+J Control+J"
          aria-label={t("workspace.personal.searchMeetings")}
          onClick={(event) => {
            // Safari doesn't focus the clicked button before showModal.
            event.currentTarget.focus({ preventScroll: true });
            setFinding(true);
          }}
        >
          <Search size={16} />
          {t("workspace.personal.search")}
          <kbd>{osType === "macos" ? "⌘J" : "Ctrl J"}</kbd>
        </button>
        <div className="ws-create-actions">
          <button
            className="ws-primary"
            disabled={!!recordingId}
            aria-label={t("workspace.recordMeeting")}
            title={t("workspace.recordMeeting")}
            onClick={() => void beginMeeting()}
          >
            <Mic size={17} />
            {t("desktop.record")}
          </button>
          <button
            className="ws-secondary"
            aria-label={t("workspace.importAudio")}
            title={t("workspace.importAudio")}
            onClick={() => void chooseFiles()}
          >
            <Upload size={17} />
          </button>
        </div>
        <nav aria-label={t("workspace.navigation")}>
          {[
            { id: "home", icon: Home },
            {
              id: "voice",
              icon: AudioLines,
              label: t("workspace.personal.voiceTyping"),
            },
            { id: "library", icon: Library },
            {
              id: "chat",
              icon: MessageSquare,
              label: t("workspace.personal.chat"),
            },
            {
              id: "recipes",
              icon: BookOpen,
              label: t("workspace.personal.recipes"),
            },
          ].map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              aria-current={page === id ? "page" : undefined}
              className={page === id ? "is-active" : ""}
              onClick={() => {
                if (sound) play("select");
                void navigate(id);
              }}
            >
              <Icon size={18} />
              {label ?? t(`workspace.${id}`)}
            </button>
          ))}
          <div className="ss-nav-group">
            <button
              className="ss-fold"
              aria-expanded={pinsVisible}
              aria-label={t("desktop.togglePins")}
              onClick={() => setPinsVisible((v) => !v)}
            >
              <ChevronRight size={14} />
            </button>
            <button
              className="ss-nav-label"
              onClick={() => void navigate("library", true, "saved")}
              aria-label={t("desktop.pinned")}
            >
              {t("desktop.pinned")}
              <ArrowUpRight size={14} />
            </button>
          </div>
          {pinsVisible &&
            pinned.map(({ id, title }) => (
              <button
                key={id}
                className="ss-shortcut ss-pin"
                title={title}
                aria-label={t("desktop.pinnedNote", { title })}
                onClick={() =>
                  void openDocument(id, null, undefined, undefined, "pinned")
                }
              >
                <i aria-hidden="true">{Array.from(title.trim())[0]}</i>
                <span>{title} ↗</span>
              </button>
            ))}
          {pinsVisible && !pinned.length && (
            <p className="ss-pin-hint">{t("desktop.pinHint")}</p>
          )}
          <div className="ss-nav-group">
            <button
              className="ss-fold"
              aria-expanded={foldersVisible}
              aria-label={t("desktop.toggleFolders")}
              onClick={() => setFoldersVisible((v) => !v)}
            >
              <ChevronRight size={14} />
            </button>
            <button
              className={`ss-nav-label ${page === "folder" ? "is-active" : ""}`}
              aria-current={page === "folder" ? "page" : undefined}
              onClick={() => void navigate("folder")}
            >
              {t("desktop.folders")}
              <ArrowUpRight size={14} />
            </button>
          </div>
          {foldersVisible &&
            folders.slice(0, 4).map((name) => (
              <button
                key={name}
                className={`ss-shortcut ss-folder ${inLibrary && filter === "folder:" + name ? "is-active" : ""}`}
                title={name}
                aria-label={t("desktop.openFolder", { name })}
                onClick={() => void navigate("library", true, "folder:" + name)}
              >
                <Folder size={16} fill="currentColor" />
                <span>{name}</span>
              </button>
            ))}
        </nav>
        <div className="ws-sidebar-bottom">
          {active.length > 0 && (
            <button
              className="ws-text-button"
              onClick={() => setActivity(true)}
            >
              {t("workspace.activeCount", { count: active.length })}
            </button>
          )}
          <p>
            {cloudProvider || settings?.mcp_enabled ? (
              <Cloud size={15} />
            ) : (
              <ShieldCheck size={15} />
            )}
            <span>
              {cloudProvider
                ? t("workspace.cleanupUses", { provider: cloudProvider })
                : !settings?.mcp_enabled && t("workspace.localOnly")}
              {settings?.mcp_enabled && (
                <span className="a1-access">
                  {t("a1Home.libraryAccess", "AI apps can read your library")}
                </span>
              )}
            </span>
          </p>
          {/* Checks at launch and handles the tray's "Check for Updates…". */}
          <UpdateChecker className="ws-update-checker" />
          <nav>
            <button
              aria-current={page === "settings" ? "page" : undefined}
              className={page === "settings" ? "is-active" : ""}
              onClick={() => navigate("settings")}
            >
              <Portrait mine identity="self" size={30} />
              {t("workspace.settings")}
            </button>
            {[
              { id: "person", icon: Users, label: t("desktop.people") },
              { id: "company", icon: Building2, label: t("desktop.companies") },
              { id: "trash", icon: Trash2, label: t("desktop.trash") },
            ].map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                aria-label={label}
                title={label}
                aria-current={page === id ? "page" : undefined}
                className={page === id ? "is-active" : ""}
                onClick={() => void navigate(id)}
              >
                <Icon size={17} />
              </button>
            ))}
          </nav>
        </div>
        <Scenery
          scene={
            recordingId || create === "meeting"
              ? 1
              : selected
                ? readingScene
                : showPaste
                  ? 3
                  : ((
                      {
                        home: 0,
                        chat: 4,
                        person: 5,
                        company: 5,
                        recipes: 7,
                        voice: 9,
                        settings: 10,
                      } as Record<string, number>
                    )[page] ?? 6)
          }
        />
      </aside>
      <ConfirmDialog
        open={!!trashCandidate}
        title={t("workspace.editor.moveToTrash")}
        description={t("desktop.trashHint", {
          title: trashCandidate?.title ?? "",
        })}
        confirmLabel={t("workspace.editor.moveToTrash")}
        cancelLabel={t("workspace.cancel")}
        destructive
        onCancel={() => setTrashCandidate(null)}
        onConfirm={async () => {
          if (!trashCandidate) return;
          try {
            await api.trash(trashCandidate.id, true);
            setTrashCandidate(null);
            updateSidebar((v) => v + 1);
            await refreshRef.current();
          } catch (error) {
            toast.error(String(error));
          }
        }}
      />
      <ConfirmDialog
        open={!!removePack}
        title={t("workspace.removeModelTitle", {
          name: packs.find((pack) => pack.id === removePack)?.name ?? "",
        })}
        description={t("workspace.removeModelHelp")}
        confirmLabel={t("workspace.remove")}
        cancelLabel={t("workspace.cancel")}
        destructive
        onCancel={() => setRemovePack(null)}
        onConfirm={async () => {
          if (removePack) {
            try {
              await api.removePack(removePack);
              await loadPacks();
            } catch (e) {
              toastError(t("workspace.errors.removeEngine"), e);
            }
          }
          setRemovePack(null);
        }}
      />
      <main className="ws-main" id="main-content" tabIndex={-1}>
        {importProgress && (
          <aside className="ws-alert" role="status">
            <strong>
              {t("workspace.importAudio")} · {importProgress.name}
            </strong>
            <WsMeter
              variant="progress"
              label={t("workspace.importAudio")}
              value={
                importProgress.total
                  ? importProgress.copied / importProgress.total
                  : 0
              }
            />
            <button
              onClick={() =>
                void api
                  .cancelImport()
                  .catch((error) =>
                    toastError(t("workspace.errors.cancelJob"), error),
                  )
              }
            >
              {t("workspace.cancel")}
            </button>
          </aside>
        )}
        {importErrors.length > 0 && (
          <aside className="ws-alert" role="status">
            <h2>{t("workspace.importProblems")}</h2>
            <ul>
              {importErrors.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
            <button onClick={() => setImportErrors([])}>
              {t("workspace.dismiss")}
            </button>
          </aside>
        )}
        {recordingId && (
          <RecordingBar
            feed={feed}
            operation={captureOperation}
            control={control}
            openNotes={
              selected?.id !== recordingId
                ? () => void openDocument(recordingId)
                : undefined
            }
            copyConsent={consentReminder ? copyConsentMessage : undefined}
          />
        )}
        {recordingId && selected?.id !== recordingId && (
          <ScreenContext documentId={recordingId} live />
        )}
        <div
          className={`ws-content ${selected ? "ss-review-view" : create ? "ss-create-view" : home ? "personal-home" : inLibrary || page === "trash" ? "ss-library-view" : ""}`}
        >
          {showPaste && !selected && !create && home && (
            <form
              className="personal-paste"
              id="paste-panel"
              onKeyDown={(event) => {
                if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  closePaste();
                }
              }}
              onSubmit={(e) => {
                e.preventDefault();
                void openNote("new", "Imported transcript", paste);
              }}
            >
              <textarea
                autoFocus
                aria-label={meetingI18n.t("workspace.personal.pasteTranscript")}
                placeholder={meetingI18n.t(
                  "workspace.personal.pasteATranscriptToKeepOnThis",
                )}
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
              />
              <div className="ss-paste-actions">
                <button
                  className="ws-text-button"
                  type="button"
                  onClick={closePaste}
                >
                  {t("workspace.cancel")}
                </button>
                <button className="ws-primary" disabled={!paste.trim()}>
                  {meetingI18n.t("workspace.personal.importTranscript")}
                </button>
              </div>
            </form>
          )}
          {!selected &&
            !create &&
            page !== "settings" &&
            importBatches.length > 0 && (
              <section
                className="ws-activity"
                aria-label={t("workspace.unfinishedImports")}
              >
                <h2>{t("workspace.unfinishedImports")}</h2>
                {importBatches.map((batch) => (
                  <div className="ws-import-batch" key={batch.request_id}>
                    <p dir="auto">
                      {batch.paths
                        .map((path) => path.split(/[\\/]/).pop())
                        .join(", ")}
                    </p>
                    {batch.errors.map((error, index) => (
                      <p role="status" key={index}>
                        {error}
                      </p>
                    ))}
                    <button
                      disabled={working}
                      onClick={() => {
                        importRequest.current = batch.request_id;
                        writeSetup("import-request", batch.request_id);
                        setFiles(batch.paths);
                        setWorkflowOptions((previous) => ({
                          ...previous,
                          import: batch.options,
                        }));
                        setCreate("import");
                      }}
                    >
                      {t("workspace.resumeImport")}
                    </button>
                    <button
                      disabled={working}
                      onClick={async () => {
                        try {
                          await api.discardImportBatch(batch.request_id);
                          if (importRequest.current === batch.request_id)
                            setFiles([]);
                          await refresh();
                        } catch (error) {
                          toastError(
                            t("workspace.errors.discardImport"),
                            error,
                          );
                        }
                      }}
                    >
                      {t("workspace.discardImport")}
                    </button>
                  </div>
                ))}
              </section>
            )}
          {activity && (
            <section
              className="ws-activity"
              aria-label={t("workspace.activity")}
            >
              <div className="ws-section-heading">
                <h2>{t("workspace.activity")}</h2>
                <button
                  onClick={() => setActivity(false)}
                  aria-label={t("workspace.close")}
                >
                  <X size={18} />
                </button>
              </div>
              {active.length ? (
                renderRows(active)
              ) : (
                <p>{t("workspace.noActiveJobs")}</p>
              )}
            </section>
          )}
          {selected ? (
            <Transcript
              recordingFeed={feed}
              initialCaret={firstCaret}
              recordingSetup={fromNote === selected.id ? capturePane : null}
              onVoiceSetup={() =>
                void navigate("voice").then(() => setSetupVoice(true))
              }
              onScene={setReadingScene}
              onVersionChanged={(next) =>
                setSelected((current) =>
                  current?.id === next.id ? next : current,
                )
              }
              recordingControls={(draft, flush, locked) => (
                <div className="note-recorder">
                  <button
                    type="button"
                    className="ws-primary ws-note-record"
                    disabled={locked || working || !!recordingId}
                    aria-label={
                      micReady && !screenEnabled && !working
                        ? t("workspace.personal.recordThisMeeting")
                        : undefined
                    }
                    aria-describedby="capture-mode"
                    onClick={async () => {
                      if (!(await flush())) return;
                      if (!micReady || screenEnabled)
                        await beginMeeting(draft());
                      else await submit(draft());
                    }}
                  >
                    <Mic size={15} aria-hidden />
                    {working
                      ? t("meetingOrb.starting", "Starting…")
                      : !micReady || screenEnabled
                        ? t("capture.setup", "Set up recording")
                        : t("capture.record", "Record")}
                  </button>
                  <button
                    type="button"
                    id="capture-mode"
                    disabled={locked || working || !!recordingId}
                    title={t("capture.options", "Recording options")}
                    onClick={async () => {
                      if (await flush()) await beginMeeting(draft());
                    }}
                  >
                    {screenEnabled
                      ? t("capture.context", "Screen context on")
                      : useMac
                        ? t("capture.both", "Mic + computer")
                        : t("capture.mic", "Mic only")}
                    <SlidersHorizontal size={14} aria-hidden />
                  </button>
                  {captureError && <p role="alert">{captureError}</p>}
                </div>
              )}
              inTrash={page === "trash"}
              saveBarrier={saveBarrier}
              installed={installed}
              onSetupModels={(notes = false) => {
                setPage("settings");
                setSettingsPage(notes ? "meetings" : "models");
                setSelected(null);
              }}
              key={`${selected.id}-${busy(selected.stage) ? selected.stage : "editable"}-${openAt ?? ""}`}
              progressDetail={
                jobs.find(
                  (j) =>
                    j.id === selected.id &&
                    j.attempt_id === selected.attempt_id &&
                    j.stage === selected.stage &&
                    j.revision === selected.revision,
                )?.work
              }
              progress={
                jobs.find(
                  (j) =>
                    j.id === selected.id &&
                    j.attempt_id === selected.attempt_id &&
                    j.stage === selected.stage &&
                    j.revision === selected.revision,
                )?.progress ?? selected.progress
              }
              document={selected}
              openAt={openAt}
              openSegment={openSegment}
              focusNotes={focusNotesFor === selected.id}
              openToken={openToken}
              openFiling={openFiling}
              onBack={() => {
                setFromNote(null);
                setCreate(null);
                setPreparedId(null);
                returning.current = true;
                setSelected(null);
                void refresh();
              }}
              onUpdated={() => {
                updateSidebar((v) => v + 1);
                void refresh();
              }}
            />
          ) : create === "meeting" ? (
            capturePane
          ) : create === "import" ? (
            <section className="ws-creation">
              <button
                className="ws-text-button"
                onClick={() => setCreate(null)}
              >
                <ArrowLeft size={16} />
                {t("workspace.back")}
              </button>
              <h1>
                <AudioLines aria-hidden="true" />
                {t("workspace.importAudio")}
              </h1>
              <p className="ws-description">{t("workspace.importHelp")}</p>
              <div className="ws-file-selection">
                {inspecting && (
                  <p role="status">{t("workspace.checkingFiles")}</p>
                )}
                {inspectionError && (
                  <div role="alert">
                    <WsErrorDetail
                      message={t("workspace.errors.inspectFiles")}
                      detail={inspectionError}
                    />
                  </div>
                )}
                {files.map((file, i) => (
                  <div key={`${file}-${i}`}>
                    <AudioLines size={17} />
                    <span>
                      {file.split(/[\\/]/).pop()}
                      {inspections.find((item) => item.path === file) && (
                        <small className="ws-file-detail">
                          {(() => {
                            const item = inspections.find(
                              (item) => item.path === file,
                            )!;
                            return (
                              item.error ||
                              `${t("workspace.sizeMB", { value: (item.bytes / 1024 ** 2).toFixed(1) })} · ${item.duration === null ? t("workspace.durationUnknown") : duration(item.duration)}`
                            );
                          })()}
                        </small>
                      )}
                    </span>
                    <button
                      className="ws-icon-button"
                      aria-label={t("workspace.removeFile")}
                      disabled={working}
                      onClick={async () => {
                        try {
                          await api.discardPartialImport(file);
                          setFiles((current) =>
                            current.filter((path) => path !== file),
                          );
                        } catch (error) {
                          toastError(t("workspace.errors.removeFile"), error);
                        }
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
                <button
                  className="ws-text-button"
                  onClick={() => void chooseFiles()}
                >
                  {t("workspace.chooseFiles")}
                </button>
              </div>

              {processingChoices}
              <button
                className="ws-primary"
                disabled={
                  working ||
                  !files.length ||
                  inspecting ||
                  !!inspectionError ||
                  inspections.some((item) => !!item.error) ||
                  !ready?.can_process
                }
                onClick={() => void submit()}
              >
                {working
                  ? t("workspace.working")
                  : t("workspace.startTranscription")}
                <ArrowUpRight size={17} />
              </button>
            </section>
          ) : page === "settings" ? (
            <section>
              <h1>{t("workspace.settings")}</h1>
              <div className="ws-settings-layout">
                <nav
                  className="ws-settings-tabs"
                  role="tablist"
                  aria-orientation="vertical"
                  aria-label={t("workspace.settings")}
                  onKeyDown={(event) => {
                    // Arrow keys move between sections, as in any tab list.
                    const ids = SETTINGS_PAGES.map((item) => item.id);
                    const step =
                      event.key === "ArrowDown" || event.key === "ArrowRight"
                        ? 1
                        : event.key === "ArrowUp" || event.key === "ArrowLeft"
                          ? -1
                          : 0;
                    if (!step && event.key !== "Home" && event.key !== "End")
                      return;
                    event.preventDefault();
                    const current = ids.findIndex(
                      (id) =>
                        document.activeElement?.id === `settings-tab-${id}`,
                    );
                    const next =
                      event.key === "Home"
                        ? ids[0]
                        : event.key === "End"
                          ? ids[ids.length - 1]
                          : ids[
                              ((current < 0
                                ? ids.indexOf(settingsPage)
                                : current) +
                                step +
                                ids.length) %
                                ids.length
                            ];
                    setSettingsPage(next);
                    document.getElementById(`settings-tab-${next}`)?.focus();
                  }}
                >
                  {SETTINGS_PAGES.map((item) => (
                    <button
                      key={item.id}
                      id={`settings-tab-${item.id}`}
                      role="tab"
                      aria-selected={settingsPage === item.id}
                      aria-controls="settings-panel"
                      tabIndex={settingsPage === item.id ? 0 : -1}
                      className={settingsPage === item.id ? "is-active" : ""}
                      onClick={() => setSettingsPage(item.id)}
                    >
                      <item.icon size={16} aria-hidden="true" />
                      {t(`workspace.settingsTabs.${item.id}`)}
                    </button>
                  ))}
                </nav>
                <div
                  id="settings-panel"
                  role="tabpanel"
                  aria-labelledby={`settings-tab-${settingsPage}`}
                  className="ws-settings-panel"
                >
                  {returnToSetup && (
                    <button
                      className="ws-secondary"
                      onClick={async () => {
                        if (fromNote && returnToSetup === "meeting") {
                          if (
                            !(await openDocument(
                              fromNote,
                              null,
                              undefined,
                              undefined,
                              "note",
                            ))
                          )
                            return;
                          setPreparedId(fromNote);
                          setFromNote(fromNote);
                        }
                        setCreate(returnToSetup);
                        setReturnToSetup(null);
                        void loadPacks();
                      }}
                    >
                      <ArrowLeft size={16} />
                      {t("workspace.returnToSetup")}
                    </button>
                  )}
                  {settingsPage === "meetings" && (
                    <SettingsGroup title={t("workspace.settingsTabs.meetings")}>
                      <div className="ws-settings-toggles">
                        <WsToggle
                          checked={settings?.suggest_meeting_notes ?? true}
                          onChange={(value) =>
                            void updateSetting("suggest_meeting_notes", value)
                          }
                          label={t("workspace.suggestNotes.label")}
                          hint={t("workspace.suggestNotes.hint")}
                        />
                        <WsToggle
                          checked={consentReminder}
                          onChange={(value) =>
                            void updateSetting(
                              "meeting_consent_reminder",
                              value,
                            )
                          }
                          label={t("workspace.consent.setting")}
                          hint={t("workspace.consent.settingHint")}
                        />
                      </div>
                    </SettingsGroup>
                  )}
                  {settingsPage === "meetings" || settingsPage === "models" ? (
                    <div className="ws-models">
                      <h2>
                        {t(
                          settingsPage === "models"
                            ? "workspace.localIntelligence"
                            : "workspace.localNotes",
                        )}
                      </h2>
                      <p className="ws-description">
                        {t(
                          settingsPage === "models"
                            ? "workspace.localModelsHelp"
                            : "workspace.notesEnginesHelp",
                        )}
                      </p>
                      {settingsPage === "meetings" && (
                        <ModelPicker
                          {...pickerState}
                          label={t(
                            "workspace.chatEngine",
                            "Chat and recipe model",
                          )}
                          value={chatEngine}
                          onChange={(value) => {
                            writeSetup("chat-model", value);
                            setChatEngine(value);
                          }}
                          options={[
                            {
                              value: "",
                              label: t(
                                "workspace.smallestInstalled",
                                "Automatic · smallest installed",
                              ),
                            },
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
                        />
                      )}
                      <div className={`ws-alert ${runtime ? "ready" : ""}`}>
                        {runtimeError ? (
                          <WsErrorDetail
                            message={t("workspace.errors.runtimeCheck")}
                            detail={runtimeError}
                          />
                        ) : runtime ? (
                          t(
                            "workspace.engineDownloads",
                            "Downloads include the tools needed to run each model offline. Installed tools are reused.",
                          )
                        ) : (
                          t(
                            runtime === null
                              ? "common.loading"
                              : "workspace.runtimeMissing",
                          )
                        )}
                      </div>
                      {packs
                        .filter((pack) =>
                          settingsPage === "models"
                            ? pack.purpose !== "notes" &&
                              pack.purpose !== "benchmark"
                            : pack.purpose === "notes",
                        )
                        .sort(
                          (a, b) =>
                            Number(a.purpose === "vision") -
                            Number(b.purpose === "vision"),
                        )
                        .map((pack, index, visible) => (
                          <Fragment key={pack.id}>
                            {settingsPage === "models" &&
                              (index === 0 ||
                                (pack.purpose === "vision" &&
                                  visible[index - 1].purpose !== "vision")) && (
                                <h3 className="ss-pack-heading">
                                  {pack.purpose === "vision"
                                    ? t(
                                        "workspace.visionGroup",
                                        "Screen understanding",
                                      )
                                    : t(
                                        "workspace.speechGroup",
                                        "Meeting speech and speakers",
                                      )}
                                </h3>
                              )}
                            <div className="ws-pack">
                              <span className="ws-source-icon">
                                <Cpu size={21} />
                              </span>
                              <div>
                                <h3>{pack.name}</h3>
                                <p>
                                  {pack.purpose === "translation"
                                    ? t("workspace.englishTranslation")
                                    : pack.purpose === "vision"
                                      ? t(
                                          "workspace.visionGroup",
                                          "Screen understanding",
                                        )
                                      : pack.purpose === "decoder"
                                        ? t(
                                            "setupFix.decoder",
                                            "Included in Flex setup. Used automatically when available.",
                                          )
                                        : t(
                                            `workspace.purpose.${pack.purpose}`,
                                          )}{" "}
                                  ·{" "}
                                  {pack.artifacts.length
                                    ? t("workspace.sizeGB", {
                                        value: (
                                          pack.artifacts.reduce(
                                            (n, a) => n + a.bytes,
                                            0,
                                          ) / 1e9
                                        ).toFixed(1),
                                      })
                                    : t("workspace.unpublished")}{" "}
                                  · {pack.license}
                                </p>
                                <p>
                                  {t("workspace.memoryGuidance", {
                                    gb: pack.minimum_memory_gb,
                                  })}
                                </p>
                                {!!pack.staged_bytes &&
                                  download?.id !== pack.id && (
                                    <p>
                                      {t("workspace.download")} ·{" "}
                                      {displayBytes(
                                        installPlan(pack, packs).reduce(
                                          (n, p) => n + remaining(p),
                                          0,
                                        ),
                                      )}
                                    </p>
                                  )}
                                {download?.id === pack.id && (
                                  <TransferStatus
                                    download={download}
                                    displayBytes={displayBytes}
                                  />
                                )}
                              </div>
                              <button
                                className="ws-secondary"
                                disabled={
                                  (pack.installed &&
                                    !pack.staged_bytes &&
                                    verification[pack.id] !== false) ||
                                  !!download ||
                                  !!verifying ||
                                  !pack.artifacts.length
                                }
                                onClick={async () => {
                                  try {
                                    await installGroup(
                                      installPlan(pack, packs),
                                      pack.id,
                                    );
                                  } catch (e) {
                                    toastError(
                                      t("workspace.errors.installEngine"),
                                      e,
                                    );
                                  }
                                }}
                              >
                                {pack.installed &&
                                !pack.staged_bytes &&
                                verification[pack.id] !== false ? (
                                  <>
                                    <Check size={15} />
                                    {t("workspace.installed")}
                                  </>
                                ) : (
                                  t(
                                    pack.staged_bytes
                                      ? "workspace.resume"
                                      : verification[pack.id] === false
                                        ? "modelSelector.retryDownload"
                                        : "workspace.download",
                                  )
                                )}
                              </button>
                              {pack.installed && (
                                <button
                                  className="ws-text-button"
                                  disabled={!!verifying || !!download}
                                  onClick={async () => {
                                    setVerifying(pack.id);
                                    try {
                                      const result = await api.verifyPack(
                                        pack.id,
                                      );
                                      setVerification((current) => ({
                                        ...current,
                                        [pack.id]: result.valid,
                                      }));
                                    } catch (error) {
                                      toastError(
                                        t("workspace.errors.verifyEngine"),
                                        error,
                                      );
                                    } finally {
                                      setVerifying(null);
                                    }
                                  }}
                                >
                                  {verifying === pack.id
                                    ? t(
                                        "workspace.verifyingFiles",
                                        "Verifying files…",
                                      )
                                    : t("workspace.verifyModel")}
                                </button>
                              )}
                              {verification[pack.id] !== undefined && (
                                <span role="status">
                                  {t(
                                    verification[pack.id]
                                      ? "workspace.modelVerified"
                                      : "workspace.modelDamaged",
                                  )}
                                </span>
                              )}
                              {(pack.installed || !!pack.staged_bytes) && (
                                <button
                                  className="ws-text-button"
                                  disabled={!!verifying || !!download}
                                  onClick={() => setRemovePack(pack.id)}
                                >
                                  {t("workspace.removeModel")}
                                </button>
                              )}
                              {download?.id === pack.id && (
                                <button
                                  className="ws-text-button"
                                  onClick={() => void api.cancelDownload()}
                                >
                                  {t("workspace.pauseDownload")}
                                </button>
                              )}
                            </div>
                          </Fragment>
                        ))}
                      {settingsPage === "models" && (
                        <AdvancedSettings group="runtime" />
                      )}
                      {settingsPage === "meetings" && (
                        <>
                          <CalendarSettings />
                          <AudioRetention />
                          <ScreenSetup />
                        </>
                      )}
                    </div>
                  ) : (
                    <>
                      {settingsPage === "history" && storage && (
                        <div className="ws-storage">
                          <h2>{t("workspace.storageUsage")}</h2>
                          {[
                            ["audioStorage", storage.audio_bytes],
                            ["modelStorage", storage.model_bytes],
                            ["freeStorage", storage.free_bytes],
                          ].map(([label, bytes]) => (
                            <p key={label}>
                              {t(`workspace.${label}`)}{" "}
                              <strong>
                                {t("workspace.sizeGB", {
                                  value: (Number(bytes) / 1e9).toFixed(1),
                                })}
                              </strong>
                            </p>
                          ))}
                        </div>
                      )}
                      {settingsPage === "general" && !recordingId && (
                        <button
                          type="button"
                          className="ws-text-button"
                          onClick={() => void navigate("welcome")}
                        >
                          <PenLine size={16} aria-hidden />
                          {t("a1.revisit", "Open Welcome")}
                        </button>
                      )}
                      <Preferences
                        page={settingsPage}
                        onVoice={() =>
                          void navigate("voice").then(() => setSetupVoice(true))
                        }
                      />
                      {settingsPage === "history" && settings?.debug_mode && (
                        <details>
                          <summary>{t("workspace.debug")}</summary>
                          {renderSettings("debug")}
                        </details>
                      )}
                    </>
                  )}
                </div>
              </div>
            </section>
          ) : (
            <>
              {page === "recipes" ? (
                <RecipesPage onOpen={onOpen} onSetupEngine={onSetupEngine} />
              ) : page === "chat" ? (
                <AskPanel
                  shortcut="⌘K"
                  fullPage
                  onOpen={onOpen}
                  onSetupEngine={onSetupEngine}
                />
              ) : page in categories ? (
                <>
                  {page === "folder" &&
                    (folderError || (foldersKnown && !folders.length)) && (
                      <FolderHint
                        error={folderError}
                        retry={retryFolders}
                        home={false}
                        onOpen={() => void openNote("new", "", null, true)}
                      />
                    )}
                  <Directory
                    key={page}
                    kind={page as keyof typeof categories}
                    onChoose={(name) => {
                      setFilter(name);
                      setPage("library");
                    }}
                  />
                </>
              ) : page === "lessons" ? (
                <IllustratedLessons
                  start="guide"
                  back={() => void navigate("home")}
                  finish={() => void navigate("home")}
                />
              ) : page === "voice" ? (
                <VoicePage
                  onKeepNote={(text) =>
                    keepPrivateNote("voice", { text, caret: text.length })
                  }
                  startSetup={setupVoice}
                  postcard={{
                    text: postcard,
                    write: setPostcard,
                    written,
                    setWritten,
                    open: postOpen,
                    setOpen: setPostOpen,
                  }}
                  onDictationEnabled={onDictationEnabled}
                  onHome={() => {
                    void navigate("home");
                  }}
                  onHistory={() => void navigate("library", true, "dictation")}
                  onOpen={openDocument}
                  onSettings={(tab) => {
                    void navigate("settings");
                    setSettingsPage(tab);
                  }}
                />
              ) : (
                <>
                  {home ? (
                    <>
                      <Agenda
                        welcomeNote={continueWelcomeNote}
                        primary={
                          <button
                            className="ws-primary"
                            aria-keyshortcuts="Meta+N Control+N"
                            title={osType === "macos" ? "⌘N" : "Ctrl+N"}
                            onClick={() => void openNote()}
                          >
                            <Plus size={16} />
                            {t("workspace.personal.newNote")}
                          </button>
                        }
                        onPractice={() =>
                          void navigate("voice").then(() => setSetupVoice(true))
                        }
                        onRecord={
                          recordingId ? undefined : () => void beginMeeting()
                        }
                        utilities={
                          <>
                            {sidebarHidden && (
                              <button
                                type="button"
                                aria-label={t(
                                  "workspace.personal.searchMeetings",
                                )}
                                onClick={(event) => {
                                  // Safari doesn't focus the clicked button before showModal.
                                  event.currentTarget.focus({
                                    preventScroll: true,
                                  });
                                  setFinding(true);
                                }}
                              >
                                <Search size={16} />
                              </button>
                            )}
                            {!cloudProvider && !settings?.mcp_enabled && (
                              <span className="sr-only">
                                {t("workspace.onDevice")}
                              </span>
                            )}
                            <button
                              ref={pasteToggle}
                              title={t("workspace.personal.pasteTranscript")}
                              aria-expanded={showPaste}
                              aria-controls={
                                showPaste ? "paste-panel" : undefined
                              }
                              onClick={() => setShowPaste((v) => !v)}
                            >
                              <NotebookPen size={15} />
                              <span className="a1-paste-label">
                                {t("workspace.personal.pasteTranscript")}
                              </span>
                            </button>
                            <button onClick={() => void chooseFiles()}>
                              <Upload size={16} />
                              {t("a1Home.import", "Import")}
                            </button>
                          </>
                        }
                        events={upcoming}
                        connected={!!calendar?.connected}
                        reminders={settings?.calendar_reminders ?? true}
                        loadedAt={calendarLoaded}
                        calendarFailed={calendarFailed}
                        onConnect={onSetupEngine}
                        cursor={agendaCursor}
                        selection={homeSelection}
                        onFile={(e) => void openNote(e.id, e.title, null, true)}
                        onOpen={(e) => void openNote(e.id, e.title)}
                      />
                      <div className="fn-hints">
                        {calendar?.connected &&
                          settings?.calendar_reminders &&
                          upcoming.some(
                            (e) =>
                              e.join_url &&
                              /^https:\/\/(?:teams\.|(?:[\w-]+\.)*zoom\.(?:us|com)\/)/i.test(
                                e.join_url,
                              ),
                          ) && <NotificationAccess home />}
                        <AudioHint
                          onOpen={() => {
                            setSettingsPage("audio");
                            void navigate("settings");
                          }}
                        />
                        <VoiceHint
                          onOpen={() =>
                            void navigate("voice").then(() =>
                              setSetupVoice(true),
                            )
                          }
                        />
                      </div>
                      {active.length > 0 && (
                        <section className="ws-active-jobs">
                          <h2>{t("workspace.inProgress")}</h2>
                          {renderRows(active)}
                        </section>
                      )}
                      {attention.length > 0 && (
                        <section
                          className="ws-active-jobs"
                          aria-label={t("workspace.stage.failed")}
                        >
                          <div className="ws-section-heading">
                            <h2>
                              {t("workspace.stage.failed")}{" "}
                              <span
                                className="ss-review-count"
                                key={attention.length}
                              >
                                {new Intl.NumberFormat(
                                  meetingI18n.language,
                                ).format(attention.length)}
                                {attention.length === 100 ? "+" : ""}
                              </span>
                            </h2>
                            <button
                              className="ws-text-button"
                              onClick={async () => {
                                await navigate("library");
                                setFilter("attention");
                              }}
                            >
                              {t("workspace.viewLibrary")}
                              <ArrowUpRight size={15} />
                            </button>
                          </div>
                          {renderRows(attention.slice(0, 5))}
                        </section>
                      )}
                    </>
                  ) : (
                    <h1>
                      {page === "trash"
                        ? t("desktop.trash")
                        : filter.includes(":")
                          ? filter.substring(filter.indexOf(":") + 1)
                          : t("workspace.library")}
                    </h1>
                  )}
                  <div className="ws-section-heading">
                    <h2 className={home ? undefined : "sr-only"}>
                      {t(
                        page === "home"
                          ? "workspace.recent"
                          : "workspace.transcripts",
                      )}
                    </h2>
                    {page === "home" && (
                      <button
                        className="ws-text-button"
                        onClick={() => navigate("library")}
                      >
                        {t("workspace.viewLibrary")}
                        <ArrowUpRight size={15} />
                      </button>
                    )}
                  </div>
                  {home && checked && (
                    <div className="ss-home-selection">
                      <LibraryTools
                        compact
                        range={noDates}
                        setRange={setDates}
                        checked={checked}
                        setChecked={setChecked}
                        moving={movingNotes}
                        setMoving={setMovingNotes}
                        eligible={recent.map((d) => d.id)}
                        folders={folders}
                        sourceFolder={null}
                        refresh={() => {
                          updateSidebar((v) => v + 1);
                          void refreshRef.current();
                        }}
                      />
                    </div>
                  )}
                  {page === "library" && (
                    <>
                      <label className="ws-search">
                        <Search size={18} />
                        <input
                          aria-label={t("workspace.searchLibrary")}
                          placeholder={t("workspace.searchLibrary")}
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                        />
                        {query && (
                          <button
                            className="ws-icon-button"
                            aria-label={t("workspace.clearSearch")}
                            onClick={() => setQuery("")}
                          >
                            <X size={15} />
                          </button>
                        )}
                      </label>
                      <div className="ws-filters">
                        {[
                          "all",
                          "dictation",
                          "meeting",
                          "file",
                          "saved",
                          "attention",
                        ].map((value) => (
                          <button
                            key={value}
                            aria-pressed={filter === value}
                            className={filter === value ? "is-active" : ""}
                            onClick={() => setFilter(value)}
                          >
                            {t(
                              value === "attention"
                                ? "workspace.stage.failed"
                                : `workspace.filter.${value}`,
                            )}
                          </button>
                        ))}
                        {folders.length > 0 && (
                          <Dropdown
                            ariaLabel={t("workspace.folders.label")}
                            selectedValue={
                              filter.startsWith("folder:") ? filter : ""
                            }
                            options={[
                              { value: "", label: t("workspace.folders.all") },
                              ...folders.map((name) => ({
                                value: `folder:${name}`,
                                label: name,
                              })),
                            ]}
                            onSelect={(value) => setFilter(value || "all")}
                          />
                        )}
                      </div>
                      <LibraryTools
                        range={dates}
                        setRange={setDates}
                        checked={checked}
                        setChecked={setChecked}
                        moving={movingNotes}
                        setMoving={setMovingNotes}
                        eligible={loading || error ? [] : eligible}
                        folders={folders}
                        sourceFolder={
                          filter.startsWith("folder:") ? filter.slice(7) : null
                        }
                        refresh={() => {
                          updateSidebar((v) => v + 1);
                          void refreshRef.current();
                        }}
                      />
                    </>
                  )}
                  {error ? (
                    <div role="alert" className="ws-alert">
                      <strong>{t("workspace.errors.loadLibrary")}</strong>
                      <p>{error}</p>
                      <button onClick={() => void refresh()}>
                        {t("workspace.retry")}
                      </button>
                    </div>
                  ) : loading ? (
                    <div className="ws-loading" role="status">
                      {t("workspace.loading")}
                    </div>
                  ) : documents.length ? (
                    renderRows(home ? recent : documents, inLibrary, home)
                  ) : home ? (
                    <div className="ws-empty">
                      <h2>{t("setupFix.start", "Start with a few words")}</h2>
                      <p>
                        {t(
                          "setupFix.empty",
                          "Write privately, paste a transcript or explore a fictional launch review. No recording or calendar needed.",
                        )}
                      </p>
                      <div className="fn-get-started">
                        <button
                          className="ws-primary"
                          onClick={() => void openNote()}
                        >
                          {t("setupFix.private", "Start a private note")}
                        </button>
                        <button
                          className="ws-secondary"
                          onClick={() =>
                            void openNote(
                              "new",
                              t("setupFix.demoTitle", "Sample · Launch review"),
                              sampleMeeting,
                            )
                          }
                        >
                          {t("setupFix.demo", "Create sample meeting")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="ws-empty">
                      <Library size={30} />
                      <h2>
                        {t(
                          query ||
                            filter !== "all" ||
                            dates.from ||
                            dates.through
                            ? "workspace.noResults"
                            : "workspace.emptyTitle",
                        )}
                      </h2>
                      <p>
                        {t(
                          query ||
                            filter !== "all" ||
                            dates.from ||
                            dates.through
                            ? "workspace.trySearch"
                            : "workspace.emptyDescription",
                        )}
                      </p>
                      {inLibrary &&
                        (query ||
                          filter !== "all" ||
                          dates.from ||
                          dates.through) && (
                          <button
                            className="ws-secondary"
                            onClick={() => {
                              setQuery("");
                              setFilter("all");
                              setDates(noDates);
                              document
                                .querySelector<HTMLInputElement>(
                                  ".ss-library-view .ws-search input",
                                )
                                ?.focus();
                            }}
                          >
                            {t(
                              "a1Home.clearFilters",
                              "Clear search and filters",
                            )}
                          </button>
                        )}
                      {!query &&
                        filter === "all" &&
                        !dates.from &&
                        !dates.through && (
                          <button
                            className="ws-secondary"
                            onClick={() => void chooseFiles()}
                          >
                            {t("workspace.importAudio")}
                          </button>
                        )}
                    </div>
                  )}
                  {home && (
                    <div className="fn-hints a1-resources">
                      {(folderError ||
                        (foldersKnown &&
                          !folders.length &&
                          documents.some((d) => d.source !== "dictation"))) && (
                        <FolderHint
                          error={folderError}
                          retry={retryFolders}
                          home
                          onOpen={() => void navigate("folder")}
                        />
                      )}
                      <button
                        className="ws-text-button postcard-lessons"
                        onClick={() => void navigate("lessons")}
                      >
                        {t("postcard.guide", "Illustrated lessons")} →
                      </button>
                    </div>
                  )}
                  {!home && more && (
                    <button
                      className="ws-secondary ws-load-more"
                      disabled={loadingMore}
                      onClick={async () => {
                        setLoadingMore(true);
                        const ticket = request.current;
                        try {
                          const next = await pageOfResults(documents.length);
                          if (ticket !== request.current) return;
                          setDocuments((current) => [
                            ...current,
                            ...next.filter(
                              (item) =>
                                !current.some(
                                  (existing) => existing.id === item.id,
                                ),
                            ),
                          ]);
                          setMore(next.length === 100);
                        } catch (e) {
                          toastError(t("workspace.errors.loadMore"), e);
                        } finally {
                          setLoadingMore(false);
                        }
                      }}
                    >
                      {t(
                        loadingMore
                          ? "workspace.working"
                          : "workspace.loadMore",
                      )}
                    </button>
                  )}
                  {page !== "trash" && (
                    <div className="personal-composer">{ask}</div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </main>
      {dragging && (
        <div className="ws-drop-overlay">
          <Upload size={36} />
          <h2>{t("workspace.dropAudio")}</h2>
          <p>{"WAV · MP3 · M4A · FLAC · OGG"}</p>
        </div>
      )}
    </div>
  );
}
