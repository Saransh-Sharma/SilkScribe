import type { RecordingStatus } from "../bindings";
import type { GlowOrbState } from "../ui/rare/GlowOrb";

export type CaptureAction = "pause" | "resume" | "stop" | "save";

export function boundedLevel(level: number) {
  return Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
}

/** Both meeting windows must agree about *which* sources can light the orb. */
export function recordingSignal(
  status: RecordingStatus,
  pending: CaptureAction | null,
  stale: boolean,
) {
  const state: GlowOrbState = status.error
    ? "error"
    : pending === "stop" || pending === "save"
      ? "saving"
      : stale || !status.document_id
        ? "idle"
        : status.paused
          ? "paused"
          : status.waiting_for_audio
            ? "idle"
            : "recording";
  const live = state === "recording" && !pending;
  const microphone =
    live && !status.mic_gated ? boundedLevel(status.microphone_level) : 0;
  const computer =
    live && !status.microphone_only ? boundedLevel(status.system_level) : 0;
  return {
    state,
    microphone,
    computer,
    level: Math.max(microphone, computer),
    noMicSignal: live && !!status.mic_silent && !status.mic_gated,
  };
}
