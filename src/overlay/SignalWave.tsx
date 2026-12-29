import { memo, useEffect, useId, useRef, type MutableRefObject } from "react";

const BARS = 30;
const INTERVAL_MS = 50;
const STALE_MS = 300;

function barPath(heights: Uint8Array) {
  let result = "";
  for (let i = 0; i < BARS; i++) {
    // Round line caps leave a small dot at rest, never a synthetic level.
    result += `M${2 + i * 4.5} ${14 - heights[i]}v${2 * heights[i] || 0.01}`;
  }
  return result;
}

const REST = barPath(new Uint8Array(BARS));
export type LevelSink = MutableRefObject<((level: number) => void) | null>;

// A rolling 1.5 s window of actual speech energy. At most one path mutation
// per 50 ms. There is no canvas, animation loop or React update per sample.
export const SignalWave = memo(function SignalWave({
  sink,
}: {
  sink: LevelSink;
}) {
  const path = useRef<SVGPathElement>(null);
  const gradient = useId();
  useEffect(() => {
    const line = path.current!;
    const heights = new Uint8Array(BARS);
    let next = 0;
    let peak = 0;
    let lastSample = 0;
    let watchdog: number | undefined;
    let ink = REST;

    const reset = () => {
      heights.fill(0);
      peak = next = 0;
      ink = REST;
      line.setAttribute("d", REST);
    };
    // A muted device may stop sending events altogether. Clear stale peaks
    // without keeping a poller alive during silence.
    const expire = () => {
      watchdog = undefined;
      const remaining = STALE_MS - (performance.now() - lastSample);
      if (remaining > 0 && ink !== REST) {
        watchdog = window.setTimeout(expire, remaining);
      } else reset();
    };
    sink.current = (level) => {
      const now = performance.now();
      lastSample = now;
      peak = Math.max(peak, level);
      if (now < next) return;
      const steps =
        next === 0
          ? 1
          : Math.min(BARS, 1 + Math.floor((now - next) / INTERVAL_MS));
      next =
        next === 0 || steps === BARS
          ? now + INTERVAL_MS
          : next + steps * INTERVAL_MS;
      if (peak === 0 && ink === REST) return;
      heights.copyWithin(0, steps);
      if (steps > 1) heights.fill(0, BARS - steps);
      heights[BARS - 1] = Math.round(12 * Math.sqrt(peak));
      peak = 0;
      const nextInk = barPath(heights);
      if (ink !== nextInk) {
        ink = nextInk;
        line.setAttribute("d", ink);
      }
      if (watchdog === undefined && ink !== REST) {
        watchdog = window.setTimeout(expire, STALE_MS);
      }
    };
    return () => {
      sink.current = null;
      window.clearTimeout(watchdog);
    };
  }, [sink]);

  return (
    <svg
      className="overlay-signal"
      viewBox="0 0 135 28"
      width="135"
      height="28"
      fill="none"
      aria-hidden="true"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient
          id={gradient}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2="135"
          y2="0"
        >
          <stop stopColor="var(--ov-copper)" />
          <stop offset="55%" stopColor="var(--ov-peach)" />
          <stop offset="100%" stopColor="var(--ov-honey)" />
        </linearGradient>
      </defs>
      <path
        ref={path}
        d={REST}
        stroke={`url(#${gradient})`}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
});
