// Adapted from Rare UI • https://rareui.com • swamimalode07/rare-ui@3f3bd9b7
// Copyright (c) 2026 Swami Malode. MIT + Commons Clause v1.0 + Attribution.
// See the Rare UI license in the bundled third-party notices.
import { memo, type CSSProperties } from "react";
import "./GlowOrb.css";

export type GlowOrbState = "recording" | "paused" | "saving" | "error" | "idle";

export interface GlowOrbProps {
  state: GlowOrbState;
  /** Measured amplitude, never inferred from the recording state. */
  level: number;
  /** Includes the halo. */
  size?: number;
}

// Decorative only. The host owns the button, localized label and announcements.
// One bounded CSS gradient replaces per-lobe RAF work and SVG grain filters.
export const GlowOrb = memo(function GlowOrb({
  state,
  level,
  size = 40,
}: GlowOrbProps) {
  const signal =
    state === "recording" && Number.isFinite(level)
      ? Math.max(0, Math.min(1, level))
      : 0;
  return (
    <span
      className="ss-glow"
      data-state={state}
      data-compact={size <= 28 || undefined}
      aria-hidden="true"
      style={
        { width: size, height: size, "--ss-signal": signal } as CSSProperties
      }
    >
      <span className="ss-glow-pearl" />
    </span>
  );
});
