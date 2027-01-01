import { MicOff, Monitor, MonitorPause } from "lucide-react";
import {
  screen,
  screenLabel,
  useScreenStatus,
} from "../components/workspace/meetingScreen";
import { GlowOrb } from "../ui/rare/GlowOrb";
import type { CaptureAction } from "./recordingSignal";
import { useRecordingSignal } from "./useRecordingSignal";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  commands,
  type LiveSegment,
  type MeetingOrbPhase,
  type MeetingPrompt,
  type RecordingStatus,
} from "@/bindings";
import i18n, { syncLanguageFromSettings } from "@/i18n";
import { getLanguageDirection } from "@/lib/utils/rtl";
import "./MeetingOrb.css";

/** Hover this long before the orb opens, so a pointer passing by doesn't. */
const EXPAND_DELAY_MS = 150;
/** Grace period after the pointer leaves, so brief exits don't close it. */
const COLLAPSE_DELAY_MS = 350;
/** Must match the `.orb-card` exit transition in MeetingOrb.css. */
const COLLAPSE_ANIMATION_MS = 160;
const DRAG_THRESHOLD_PX = 4;
/** How close to the bottom still counts as "following" the transcript. */
const FOLLOW_SLACK_PX = 24;

type Mode = "collapsed" | "expanded" | "collapsing";

interface LiveSegmentPayload {
  document_id: string;
  segment: LiveSegment;
}

interface LiveStatePayload {
  document_id: string;
  unavailable: boolean;
  behind: boolean;
}

interface OrbStatePayload {
  phase: MeetingOrbPhase;
  document_id: string | null;
  title: string;
  prompt?: MeetingPrompt | null;
}

export interface MeetingOrbPreview {
  mode: "collapsed" | "expanded";
  phase?: MeetingOrbPhase;
  title?: string;
  prompt?: Omit<MeetingPrompt, "choices"> & { choices?: Reminder[] };
  status?: Partial<RecordingStatus>;
  segments?: LiveSegment[];
  unavailable?: boolean;
  behind?: boolean;
  pinned?: boolean;
  stale?: boolean;
}

const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

const resolveTheme = (): "light" | "dark" => {
  let preference = "system";
  try {
    preference = localStorage.getItem("ss-theme-preference") ?? "system";
  } catch {
    // Storage can be unavailable; fall through to the system appearance.
  }
  if (preference === "light" || preference === "dark") return preference;
  return window.matchMedia?.(DARK_SCHEME_QUERY).matches ? "dark" : "light";
};

const formatElapsed = (seconds: number) => {
  const value = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value / 60) % 60;
  const rest = String(value % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
};

const EMPTY_STATUS: RecordingStatus = {
  document_id: null,
  paused: false,
  seconds: 0,
  microphone_level: 0,
  system_level: 0,
  error: null,
  mic_gated: false,
};

type Reminder = {
  id: string;
  start: number;
  title: string | null;
  join: boolean;
};
function CalendarReminder({
  prompt,
}: {
  prompt: MeetingPrompt & { choices: Reminder[] };
}) {
  const { t } = useTranslation();
  const choices = prompt.choices;
  const [selected, setSelected] = useState(
    choices.length === 1 ? choices[0].id : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = choices.find((c) => c.id === selected);
  const act = async (action: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await invoke("calendar_prompt", { action, id: selected });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <header className="orb-header">
        <div className="orb-heading">
          <p className="orb-title">
            {choices.length > 1
              ? "Which meeting?"
              : (active?.title ?? "Your meeting is starting")}
          </p>
          <p className="orb-meta">
            {prompt.app
              ? t("calendarFlow.detected", "Call detected in {{app}}. ", {
                  app: prompt.app.name,
                })
              : ""}
            {t(
              "calendarFlow.explicit",
              "Recording starts only when you choose it.",
            )}
          </p>
        </div>
      </header>
      {choices.length > 1 && (
        <div
          className="orb-choice-list"
          role="group"
          aria-label="Choose meeting"
        >
          {choices.map((event, index) => (
            <button
              key={event.id}
              className="orb-button"
              aria-pressed={selected === event.id}
              onClick={() => setSelected(event.id)}
            >
              {new Date(event.start * 1000).toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
              })}{" "}
              · {event.title ?? `Meeting ${index + 1}`}
            </button>
          ))}
          <button
            className="orb-button"
            aria-pressed={selected === "new"}
            onClick={() => setSelected("new")}
          >
            {t("calendarFlow.new", "New note")}
          </button>
        </div>
      )}
      {error && (
        <p className="orb-notice orb-notice-error" role="alert">
          {error}
        </p>
      )}
      <footer className="orb-footer">
        <button
          className="orb-button orb-button-primary"
          disabled={busy || !selected}
          onClick={() => void act("open")}
        >
          {t("calendarFlow.openNote", "Open note")}
        </button>
        {active?.join && (
          <button
            className="orb-button"
            disabled={busy}
            onClick={() => void act("join")}
          >
            {t("calendarFlow.join", "Join")}
          </button>
        )}
        <button
          className="orb-button"
          disabled={busy || !selected}
          onClick={() => void act("start")}
        >
          {t("calendarFlow.record", "Start recording")}
        </button>
        {active && (
          <>
            <button
              className="orb-button"
              disabled={busy}
              onClick={() => void act("snooze")}
            >
              {t("calendarFlow.snooze", "Snooze 5 min")}
            </button>
            <button
              className="orb-button"
              disabled={busy}
              onClick={() => void act("mute")}
            >
              {t("calendarFlow.mute", "Mute series")}
            </button>
          </>
        )}
        <button
          className="orb-button orb-button-quiet"
          disabled={busy}
          onClick={() => void commands.meetingOrbAnswerPrompt(false)}
        >
          {t("calendarFlow.dismiss", "Dismiss")}
        </button>
      </footer>
    </>
  );
}

const OrbTranscriptLines = React.memo(function OrbTranscriptLines({
  segments,
}: {
  segments: LiveSegment[];
}) {
  const { t } = useTranslation();
  return (
    <>
      {segments.map((segment, index) => {
        const speakerChanged =
          index === 0 || segments[index - 1].source !== segment.source;
        return (
          <li
            key={segment.id}
            className="orb-line"
            data-source={segment.source}
            data-first={speakerChanged || undefined}
          >
            {speakerChanged && (
              <span className="orb-speaker">
                {segment.source === "mic"
                  ? t("meetingOrb.you")
                  : t("meetingOrb.others")}
              </span>
            )}
            <span className="orb-text">{segment.text}</span>
          </li>
        );
      })}
    </>
  );
});

const MeetingOrb: React.FC<{ preview?: MeetingOrbPreview }> = ({ preview }) => {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<MeetingOrbPhase>(
    preview?.phase ?? (preview ? "recording" : "hidden"),
  );
  const [documentId, setDocumentId] = useState<string | null>(null);
  const screenId = !preview && phase === "recording" ? documentId : null;
  const {
    state: screenState,
    offline: screenOffline,
    update: updateScreen,
  } = useScreenStatus(screenId, true, undefined, true);
  const [stoppingScreen, setStoppingScreen] = useState(false);
  const [title, setTitle] = useState(preview?.title ?? "");
  const [prompt, setPrompt] = useState<MeetingPrompt | null>(
    preview?.prompt
      ? { ...preview.prompt, choices: preview.prompt.choices ?? [] }
      : null,
  );
  const [status, setStatus] = useState<RecordingStatus>({
    ...EMPTY_STATUS,
    document_id: preview ? "fixture" : null,
    ...preview?.status,
  });
  const [segments, setSegments] = useState<LiveSegment[]>(
    preview?.segments ?? [],
  );
  const [unavailable, setUnavailable] = useState(preview?.unavailable ?? false);
  const [behind, setBehind] = useState(preview?.behind ?? false);
  const [mode, setMode] = useState<Mode>(preview?.mode ?? "collapsed");
  const [pinned, setPinned] = useState(preview?.pinned ?? false);
  const [following, setFollowing] = useState(true);
  const [consentCopied, setConsentCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [operation, setOperation] = useState<CaptureAction | null>(null);
  const commandRef = useRef<CaptureAction | null>(null);
  const generation = useRef(0);
  const reading = useRef(0);
  const modeRef = useRef<Mode>(mode);
  const pinnedRef = useRef(pinned);
  const insideRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const dragRef = useRef<{ startY: number; moved: boolean } | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const documentIdRef = useRef<string | null>(null);
  modeRef.current = mode;
  pinnedRef.current = pinned;

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const expand = useCallback(async () => {
    clearTimer();
    if (modeRef.current === "expanded") return;
    // Grow the native panel first so the card never renders clipped.
    const session = generation.current;
    await commands.meetingOrbSetExpanded(true);
    if (generation.current === session) setMode("expanded");
  }, []);

  const collapse = useCallback(() => {
    clearTimer();
    if (modeRef.current !== "expanded") return;
    setMode("collapsing");
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const session = generation.current;
      void commands.meetingOrbSetExpanded(false).then(() => {
        if (generation.current !== session) return;
        // The pointer may have come back during the exit animation.
        if (insideRef.current) {
          setMode("collapsed");
          void expand();
        } else {
          setMode("collapsed");
        }
      });
    }, COLLAPSE_ANIMATION_MS);
  }, [expand]);

  /** Re-evaluate open/closed after any pointer, pin, or drag change. */
  const reconcile = useCallback(() => {
    if (dragRef.current?.moved) return;
    clearTimer();
    const current = modeRef.current;
    if (insideRef.current && current === "collapsed") {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void expand();
      }, EXPAND_DELAY_MS);
    } else if (
      !insideRef.current &&
      current === "expanded" &&
      !pinnedRef.current
    ) {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        collapse();
      }, COLLAPSE_DELAY_MS);
    }
  }, [collapse, expand]);

  // Theme: follow the app preference mirror and the OS appearance. Fixtures pin
  // the theme on the document themselves.
  useEffect(() => {
    if (preview) return;
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme();
    };
    apply();
    const query = window.matchMedia?.(DARK_SCHEME_QUERY);
    query?.addEventListener("change", apply);
    window.addEventListener("storage", apply);
    return () => {
      query?.removeEventListener("change", apply);
      window.removeEventListener("storage", apply);
    };
  }, [preview]);

  // Backend state. Fetch a snapshot first so a reloaded webview catches up.
  useEffect(() => {
    if (preview) return;
    let disposed = false;
    const cleanups: Array<() => void> = [];

    let observedState = false;
    const acceptDocument = (id: string | null) => {
      if (id !== documentIdRef.current) {
        clearTimer();
        generation.current++;
        commandRef.current = null;
        setOperation(null);
        dragRef.current = null;
        insideRef.current = false;
        pinnedRef.current = false;
        documentIdRef.current = id;
        setDocumentId(id);
        setSegments([]);
        setUnavailable(false);
        setBehind(false);
        setFollowing(true);
        setPinned(false);
        setActionError(null);
        setConsentCopied(false);
        setStatus({
          ...EMPTY_STATUS,
          document_id: id,
          waiting_for_audio: true,
        });
      }
    };

    const setup = async () => {
      const handlers = [
        listen<OrbStatePayload>("meeting-orb-state", ({ payload }) => {
          if (disposed) return;
          observedState = true;
          acceptDocument(payload.document_id);
          // The window lives all session: pick up a language changed in
          // Settings each time it shows.
          if (payload.phase !== "hidden") void syncLanguageFromSettings();
          setPhase((previous) => {
            // A prompt opens the panel expanded; once it's answered or a
            // meeting replaces it, the panel is back to the orb.
            if (payload.phase === "prompt") {
              clearTimer();
              setMode("expanded");
            } else if (previous === "prompt") {
              clearTimer();
              setMode("collapsed");
            }
            return payload.phase;
          });
          setTitle(payload.title);
          setPrompt(payload.prompt ?? null);
          if (payload.phase === "hidden") {
            clearTimer();
            setMode("collapsed");
          }
        }),
        listen<RecordingStatus>("meeting-status", ({ payload }) => {
          if (
            !disposed &&
            !commandRef.current &&
            payload.document_id &&
            payload.document_id === documentIdRef.current
          ) {
            reading.current++;
            setStatus(payload);
          }
        }),
        listen<LiveSegmentPayload>("meeting-live-segment", ({ payload }) => {
          if (disposed || payload.document_id !== documentIdRef.current) return;
          setSegments((current) =>
            current.some((segment) => segment.id === payload.segment.id)
              ? current
              : [...current, payload.segment],
          );
        }),
        listen<LiveStatePayload>("meeting-live-state", ({ payload }) => {
          if (disposed || payload.document_id !== documentIdRef.current) return;
          setUnavailable(payload.unavailable);
          setBehind(payload.behind);
        }),
        listen<{ inside: boolean }>("meeting-orb-pointer", ({ payload }) => {
          if (disposed || !documentIdRef.current) return;
          insideRef.current = payload.inside;
          reconcile();
        }),
      ];
      for (const handler of handlers) {
        const off = await handler;
        if (disposed) off();
        else cleanups.push(off);
      }

      if (disposed) return;
      const version = reading.current;
      const [snapshot, transcript, recording] = await Promise.all([
        commands.meetingOrbSnapshot(),
        commands.workspaceLiveTranscript(),
        commands.workspaceRecordingStatus(),
      ]);
      if (disposed || observedState) return;
      acceptDocument(snapshot.document_id);
      setPhase(snapshot.phase);
      if (snapshot.phase === "prompt") setMode("expanded");
      setTitle(snapshot.title);
      setPrompt(snapshot.prompt ?? null);
      if (transcript && transcript.document_id === snapshot.document_id) {
        setSegments(transcript.segments);
        setUnavailable(transcript.unavailable);
        setBehind(transcript.behind);
      }
      if (
        recording.status === "ok" &&
        version === reading.current &&
        recording.data.document_id === snapshot.document_id
      )
        setStatus(recording.data);
    };

    void setup();
    return () => {
      disposed = true;
      generation.current++;
      clearTimer();
      cleanups.forEach((off) => off());
    };
  }, [preview, reconcile]);

  // Keep the newest line in view while the reader is following along.
  useEffect(() => {
    const list = listRef.current;
    if (list && following) list.scrollTop = list.scrollHeight;
  }, [segments, following, mode]);

  const handleScroll = () => {
    const list = listRef.current;
    if (!list) return;
    setFollowing(
      list.scrollHeight - list.scrollTop - list.clientHeight < FOLLOW_SLACK_PX,
    );
  };

  const jumpToLatest = () => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
    setFollowing(true);
  };

  // The orb is both the drag handle and the pin toggle: a press that moves
  // more than a few points drags the panel along the screen edge, a press that
  // doesn't is a click.
  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || preview) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startY: event.screenY, moved: false };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = event.screenY - drag.startY;
    if (!drag.moved && Math.abs(delta) < DRAG_THRESHOLD_PX) return;
    if (!drag.moved) clearTimer();
    drag.moved = true;
    void commands.meetingOrbDrag(delta, false);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.moved) {
      void commands.meetingOrbDrag(event.screenY - drag.startY, true);
      reconcile();
      return;
    }
    if (modeRef.current === "collapsed") {
      setPinned(true);
      void expand();
    } else {
      pinnedRef.current = !pinnedRef.current;
      setPinned(pinnedRef.current);
      reconcile();
    }
  };

  const runControl = async (action: CaptureAction) => {
    if (
      commandRef.current ||
      !documentId ||
      documentId !== documentIdRef.current
    )
      return;
    const session = generation.current;
    reading.current++;
    commandRef.current = action;
    setOperation(action);
    setActionError(null);
    try {
      const result = await commands.workspaceRecordingControl(action);
      if (generation.current !== session) return;
      if (result.status === "error") setActionError(result.error);
      else if (result.data.document_id === documentId) setStatus(result.data);
    } catch (error) {
      if (generation.current === session) setActionError(String(error));
    } finally {
      if (generation.current === session) {
        commandRef.current = null;
        setOperation(null);
      }
    }
  };

  const recoverStatus = useCallback(async () => {
    const version = reading.current;
    const session = generation.current;
    const result = await commands.workspaceRecordingStatus();
    if (
      generation.current !== session ||
      reading.current !== version ||
      commandRef.current
    )
      return;
    if (
      result.status === "ok" &&
      result.data.document_id === documentIdRef.current
    )
      setStatus(result.data);
  }, []);
  const openDocument = () => {
    if (documentId) void commands.meetingOrbOpenDocument(documentId);
  };
  const signal = useRecordingSignal(
    status,
    phase === "finishing" ? "stop" : operation,
    preview || phase !== "recording" ? undefined : recoverStatus,
    preview?.stale,
  );
  const showScreen =
    !!screenId &&
    !!(screenState?.enabled || screenState?.issue || screenOffline);
  const screenStatus =
    screenState && !screenOffline
      ? screenLabel(
          { ...screenState, paused: status.paused || screenState.paused },
          t,
        )
      : t("meetingScreen.unavailable");
  const stopScreen = async () => {
    if (!screenId || screenId !== documentIdRef.current || stoppingScreen)
      return;
    setStoppingScreen(true);
    setActionError(null);
    try {
      const result = await screen({ action: "stop", id: screenId });
      if (screenId === documentIdRef.current) updateScreen(result);
    } catch (error) {
      if (screenId === documentIdRef.current) setActionError(String(error));
    } finally {
      setStoppingScreen(false);
    }
  };
  const stateLabel = signal.label;
  const gated = status.mic_gated && !status.paused;
  if (phase === "hidden") return null;
  const expanded = mode !== "collapsed";
  const direction = getLanguageDirection(i18n.language);

  if (phase === "prompt") {
    // A calendar meeting's name says the most; otherwise the call app's.
    const calendar = prompt as
      | (MeetingPrompt & { choices?: Reminder[] })
      | null;
    if (calendar?.choices?.length) {
      return (
        <div
          className="orb-stage"
          data-mode="expanded"
          data-state="prompt"
          dir={direction}
        >
          <section
            className="orb-card orb-prompt"
            aria-label="Meeting reminder"
          >
            <CalendarReminder
              key={calendar.choices.map((c) => c.id).join("-")}
              prompt={{ ...calendar, choices: calendar.choices }}
            />
          </section>
        </div>
      );
    }
    const app = prompt?.app?.name ?? title;
    const question = prompt?.title
      ? t("meetingOrb.prompt.titleEvent", { title: prompt.title })
      : t("meetingOrb.prompt.title", { app });
    const body =
      prompt && !prompt.app
        ? t("meetingOrb.prompt.bodyEvent")
        : t("meetingOrb.prompt.body", { app });
    return (
      <div
        className="orb-stage"
        data-mode="expanded"
        data-state="prompt"
        dir={direction}
      >
        <section className="orb-card orb-prompt" aria-label={question}>
          <header className="orb-header">
            <div className="orb-heading">
              <p className="orb-title">{question}</p>
              <p className="orb-meta">{body}</p>
            </div>
          </header>
          <footer className="orb-footer">
            <button
              type="button"
              className="orb-button orb-button-primary"
              onClick={() => void commands.meetingOrbAnswerPrompt(true)}
            >
              {t("meetingOrb.prompt.start")}
            </button>
            <button
              type="button"
              className="orb-button orb-button-quiet"
              onClick={() => void commands.meetingOrbAnswerPrompt(false)}
            >
              {t("meetingOrb.prompt.notNow")}
            </button>
          </footer>
        </section>
      </div>
    );
  }

  return (
    <div
      className="orb-stage"
      data-mode={mode}
      data-state={signal.state}
      data-gated={gated || undefined}
      dir={direction}
    >
      {expanded && (
        <section className="orb-card" aria-label={t("meetingOrb.cardLabel")}>
          <header className="orb-header">
            <div className="orb-heading">
              <p className="orb-title" title={title}>
                {title || t("meetingOrb.untitled")}
              </p>
              <p className="orb-meta">
                <span
                  className="orb-state-label"
                  role={status.error ? undefined : "status"}
                >
                  {stateLabel}
                  {gated && (
                    <span className="sr-only">
                      {" "}
                      · {t("meetingOrb.micGated")}
                    </span>
                  )}
                </span>
                <span aria-hidden="true">·</span>
                <span className="orb-elapsed">
                  {formatElapsed(status.seconds)}
                </span>
              </p>
            </div>
          </header>

          <div className="orb-sources">
            <span className="orb-source">
              <span className="orb-source-label">
                {gated && <MicOff size={12} aria-hidden />}
                {t("meetingOrb.microphone")}
              </span>
              <span
                className="orb-meter"
                role="meter"
                aria-label={t("workspace.microphoneLevel")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(signal.microphone * 100)}
              >
                <span
                  style={{
                    transform: `scaleX(${signal.microphone})`,
                  }}
                />
              </span>
            </span>
            {!status.microphone_only && (
              <span className="orb-source">
                <span className="orb-source-label">
                  {t("meetingOrb.computerAudio")}
                </span>
                <span
                  className="orb-meter"
                  role="meter"
                  aria-label={t("workspace.systemLevel")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(signal.computer * 100)}
                >
                  <span style={{ transform: `scaleX(${signal.computer})` }} />
                </span>
              </span>
            )}
          </div>

          {showScreen && (
            <div className="orb-screen">
              <Monitor size={14} aria-hidden />
              <span role="status" title={screenStatus}>
                {screenStatus}
              </span>
              {(screenState?.enabled || screenOffline) && (
                <button
                  className="orb-button orb-button-quiet"
                  type="button"
                  title={t("meetingScreen.audioContinues")}
                  disabled={stoppingScreen}
                  onClick={() => void stopScreen()}
                >
                  {t("workspace.personal.stopScreen")}
                </button>
              )}
            </div>
          )}
          {gated && (
            <p className="orb-notice" aria-hidden="true">
              {t("meetingOrb.micGated")}
            </p>
          )}
          {signal.noMicSignal && (
            <p className="orb-notice orb-notice-error" role="alert">
              {t("meetingOrb.noSignal")}
            </p>
          )}
          {(status.error || actionError) && (
            <p className="orb-notice orb-notice-error" role="alert">
              {status.error ?? actionError}
            </p>
          )}

          <div className="orb-transcript-wrap">
            {segments.length === 0 ? (
              <div className="orb-empty">
                <p className="orb-empty-title">
                  {unavailable
                    ? t("meetingOrb.unavailableTitle")
                    : t("meetingOrb.listening")}
                </p>
                <p className="orb-empty-body">
                  {unavailable
                    ? t("meetingOrb.unavailableBody")
                    : t("meetingOrb.listeningBody")}
                </p>
              </div>
            ) : (
              <ol
                className="orb-transcript"
                ref={listRef}
                onScroll={handleScroll}
                aria-label={t("meetingOrb.transcriptLabel")}
              >
                <OrbTranscriptLines segments={segments} />
              </ol>
            )}
            {!following && segments.length > 0 && (
              <button type="button" className="orb-chip" onClick={jumpToLatest}>
                {t("meetingOrb.jumpToLatest")}
              </button>
            )}
            {behind && (
              <p className="orb-behind" role="status">
                {t("meetingOrb.catchingUp")}
              </p>
            )}
          </div>

          <footer className="orb-footer">
            {phase === "finishing" ? (
              <p className="orb-finishing">{stateLabel}</p>
            ) : (
              <>
                <button
                  type="button"
                  className="orb-button"
                  disabled={!!operation}
                  onClick={() =>
                    void runControl(status.paused ? "resume" : "pause")
                  }
                >
                  {status.paused
                    ? t("meetingOrb.resume")
                    : t("meetingOrb.pause")}
                </button>
                <button
                  type="button"
                  className="orb-button orb-button-primary"
                  disabled={!!operation}
                  onClick={() => void runControl("stop")}
                >
                  {t("meetingOrb.stop")}
                </button>
                <button
                  type="button"
                  className="orb-button orb-button-quiet"
                  onClick={openDocument}
                  disabled={!documentId}
                >
                  {t("meetingOrb.open")}
                </button>
                <button
                  type="button"
                  className="orb-button orb-button-quiet"
                  onClick={() => {
                    const session = generation.current;
                    void commands
                      .meetingOrbCopy(t("workspace.consent.message"))
                      .then((result) => {
                        if (
                          result.status === "ok" &&
                          session === generation.current
                        )
                          setConsentCopied(true);
                      });
                  }}
                >
                  {t(
                    consentCopied
                      ? "workspace.consent.copied"
                      : "meetingOrb.letPeopleKnow",
                  )}
                </button>
              </>
            )}
          </footer>
        </section>
      )}

      <button
        type="button"
        className="orb"
        aria-label={
          t("meetingOrb.orbLabel", { state: stateLabel }) +
          (showScreen ? " · " + screenStatus : "")
        }
        aria-pressed={expanded ? pinned : undefined}
        aria-expanded={expanded}
        title={expanded ? t("meetingOrb.pinHint") : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onClick={(event) => {
          // Enter or Space (a click with no pointer) does what a tap does.
          if (event.detail !== 0 || preview) return;
          if (modeRef.current === "collapsed") {
            setPinned(true);
            void expand();
          } else {
            pinnedRef.current = !pinnedRef.current;
            setPinned(pinnedRef.current);
            reconcile();
          }
        }}
      >
        <GlowOrb state={signal.state} level={signal.level} size={40} />
        {showScreen && (
          <span className="orb-screen-mark" aria-hidden>
            {status.paused ||
            screenState?.paused ||
            screenState?.issue ||
            screenOffline ? (
              <MonitorPause size={12} />
            ) : (
              <Monitor size={12} />
            )}
          </span>
        )}
        {pinned && expanded && <span className="orb-pin" aria-hidden="true" />}
      </button>
    </div>
  );
};

export default MeetingOrb;
