import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RecordingStatus } from "../bindings";
import { recordingSignal, type CaptureAction } from "./recordingSignal";

/** Rust publishes roughly once per second. A missing event isn't silence.
 * Reconcile only on missed heartbeats, never on the animation path. */
export function useRecordingSignal(
  status: RecordingStatus,
  pending: CaptureAction | null,
  reconcile?: () => Promise<void>,
  previewStale = false,
) {
  const { t } = useTranslation();
  const [missed, setMissed] = useState<RecordingStatus | null>(null);
  useEffect(() => {
    if (!status.document_id || !reconcile || pending) return;
    let disposed = false;
    const check = async () => {
      setMissed(status);
      try {
        await reconcile();
      } catch {
        // The native bridge may be temporarily unavailable after wake.
      }
      if (!disposed) timer = setTimeout(check, 3100);
    };
    let timer = setTimeout(check, 3100);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [status, pending, reconcile]);
  const stale = previewStale || status === missed;
  const signal = recordingSignal(status, pending, stale);
  const label =
    signal.state === "error"
      ? t("meetingOrb.needsAttention")
      : signal.state === "saving"
        ? t("meetingOrb.saving", "Saving audio…")
        : pending === "pause"
          ? t("meetingOrb.pausing", "Pausing…")
          : pending === "resume"
            ? t("meetingOrb.resuming", "Resuming…")
            : stale
              ? t("meetingOrb.checking", "Checking recording…")
              : signal.state === "paused"
                ? t("meetingOrb.paused")
                : signal.state === "recording"
                  ? t("meetingOrb.recording")
                  : t("meetingOrb.starting", "Starting…");
  return { ...signal, label, stale };
}
