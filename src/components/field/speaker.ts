import type { Segment } from "@/bindings";

// Keep the two longest-running turns for every prefix of the time-ordered
// transcript. Even a backwards seek after a nested overlap costs O(log n).
export function speakerAt(segments: Segment[]) {
  let longest: Segment | undefined;
  let secondEnd = -Infinity;
  const active = segments.map((turn) => {
    if (!longest || turn.end >= longest.end) {
      secondEnd = longest?.end ?? -Infinity;
      longest = turn;
    } else secondEnd = Math.max(secondEnd, turn.end);
    return { longest, secondEnd };
  });
  return (seconds: number) => {
    let lo = 0,
      hi = segments.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (segments[mid].start <= seconds) lo = mid + 1;
      else hi = mid;
    }
    const entry = active[lo - 1];
    if (!entry || seconds >= entry.longest.end || entry.secondEnd > seconds)
      return null;
    return entry.longest.speaker;
  };
}

export const selfKey = (id: string) => "silkscribe.me.v1." + id;
export function forgetLink(id: string) {
  try {
    localStorage.removeItem(selfKey(id));
  } catch {
    /* Storage may be unavailable. */
  }
}
