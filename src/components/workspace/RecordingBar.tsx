import { Portrait } from "../field/Portrait";
import { Users } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { MicOff, NotebookPen, Pause, Play, Square } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { CaptureAction } from "../../meeting-orb/recordingSignal";
import { useRecordingSignal } from "../../meeting-orb/useRecordingSignal";
import { GlowOrb } from "../../ui/rare/GlowOrb";
import { api, duration, type RecordingStatus } from "./api";
import { WsMeter } from "./controls";
import "./RecordingBar.css";

// Cadence comes from the existing native supervisor. Only the small bar
// needs each meter reading. The editor subscribes to document changes only.
function createFeed() {
  let status: RecordingStatus | null = null;
  let generation = 0;
  const listeners = new Set<() => void>();
  function publish(value: RecordingStatus) {
    generation++;
    status = value.document_id ? value : null;
    listeners.forEach((notify) => notify());
  }
  async function refresh() {
    const request = ++generation;
    const value = await api.status();
    if (request === generation) publish(value);
  }
  return {
    snapshot: () => status,
    document: () => status?.document_id ?? null,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    publish,
    refresh,
    invalidate: () => {
      generation++;
    },
  };
}

export function useRecordingFeed() {
  const [feed] = useState(createFeed);
  const id = useSyncExternalStore(feed.subscribe, feed.document);
  useEffect(() => {
    let disposed = false;
    let off: (() => void) | undefined;
    const reconcile = () => void feed.refresh().catch(() => {});
    // A stale event cannot resurrect an old meeting or retire a new one.
    void listen<RecordingStatus>("meeting-status", ({ payload }) => {
      if (disposed) return;
      if (payload.document_id === feed.document()) feed.publish(payload);
      else reconcile();
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else off = unlisten;
      })
      .catch(() => {})
      .finally(() => {
        if (!disposed) reconcile();
      });
    window.addEventListener("focus", reconcile);
    return () => {
      disposed = true;
      feed.invalidate();
      off?.();
      window.removeEventListener("focus", reconcile);
    };
  }, [feed]);
  return { feed, id };
}

interface RecordingBarProps {
  feed: ReturnType<typeof createFeed>;
  operation: CaptureAction | null;
  control: (operation: CaptureAction) => void;
  openNotes?: () => void;
  copyConsent?: () => void;
}

export function RecordingBar({ feed, ...props }: RecordingBarProps) {
  const status = useSyncExternalStore(feed.subscribe, feed.snapshot);
  return status ? (
    <BarContents
      key={status.document_id}
      {...props}
      feed={feed}
      status={status}
    />
  ) : null;
}

function BarContents({
  status,
  feed,
  operation,
  control,
  openNotes,
  copyConsent,
}: RecordingBarProps & { status: RecordingStatus }) {
  const { t } = useTranslation();
  const signal = useRecordingSignal(status, operation, feed.refresh);
  const busy = operation !== null;
  const gated = status.mic_gated && !status.paused;
  return (
    <div className="ws-recording-bar" data-state={signal.state}>
      <div className="ss-recording-controls">
        <span className="ss-capture-indicator">
          <GlowOrb size={38} state={signal.state} level={signal.level} />
          <strong role={status.error ? undefined : "status"}>
            {signal.label}
          </strong>
          <time className="ws-time">{duration(status.seconds)}</time>
        </span>
        <div className="ss-capture-source">
          <span>
            <Portrait
              mine
              identity="self"
              size={22}
              pose={
                signal.state === "recording" && !gated ? "listening" : "idle"
              }
            />
            {gated && <MicOff size={12} aria-hidden />}
            {status.microphone_only
              ? t("capture.mic", "Mic only")
              : t("meetingOrb.microphone")}
          </span>
          <WsMeter
            label={t("workspace.microphoneLevel")}
            value={signal.microphone}
          />
        </div>
        {!status.microphone_only && (
          <div className="ss-capture-source">
            <span>
              <Users size={16} aria-hidden />
              {t("meetingOrb.computerAudio")}
            </span>
            <WsMeter
              label={t("workspace.systemLevel")}
              value={signal.computer}
            />
          </div>
        )}
        <button
          disabled={busy}
          className="ws-secondary ss-capture-toggle"
          onClick={() => control(status.paused ? "resume" : "pause")}
        >
          {status.paused ? (
            <Play size={14} aria-hidden />
          ) : (
            <Pause size={14} aria-hidden />
          )}
          {t(status.paused ? "workspace.resume" : "workspace.pause")}
        </button>
      </div>
      <div className="ss-recording-actions">
        <button
          disabled={busy}
          className="ws-secondary ss-capture-stop"
          onClick={() => control("stop")}
        >
          <Square size={12} fill="currentColor" aria-hidden />{" "}
          {t("workspace.stopTranscribe")}
        </button>
        <button
          disabled={busy}
          className="ws-text-button"
          onClick={() => control("save")}
        >
          {t("workspace.stopSave")}
        </button>
        {openNotes && (
          <button className="ws-text-button" onClick={openNotes}>
            <NotebookPen size={15} /> {t("workspace.openNotes")}
          </button>
        )}
      </div>
      {status.error && <p role="alert">{status.error}</p>}
      {signal.noMicSignal && <p role="alert">{t("meetingOrb.noSignal")}</p>}
      {gated && (
        <p className="ws-consent" role="status">
          {t(
            "a1Review.dictating",
            "Dictating · Meeting mic track paused. Your call mic is unchanged.",
          )}
        </p>
      )}
      {copyConsent && status.seconds < 60 && !status.paused && (
        <p className="ws-consent">
          {t("workspace.consent.reminder")}{" "}
          <button className="ws-text-button" onClick={copyConsent}>
            {t("workspace.consent.copy")}
          </button>
        </p>
      )}
    </div>
  );
}
