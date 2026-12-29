import { expect, test } from "bun:test";
import type { Document as Meeting } from "../../src/bindings";
import { MeetingTiming } from "../../src/components/workspace/meetingTiming";

const doc = {
  id: "private-id",
  title: "private-title",
  attempt_id: "private-attempt",
  stage: "complete",
  revision: 4,
  source: "meeting",
  options: { notes_model: "private-model" },
  segments: [{ id: "private-segment", text: "secret transcript" }],
  notes: {
    transcript_revision: 4,
    summary: [{ text: "secret summary", sources: ["private-segment"] }],
    decisions: [],
    actions: [],
  },
} as Meeting;
function harness(temperature: "cold" | "warm" | undefined = "cold") {
  let now = 10;
  const writes: unknown[] = [];
  const frames = new Map<number, () => void>();
  let counter = 0;
  const timing = new MeetingTiming(
    () => temperature,
    (sample) => writes.push(sample),
    () => now,
    (fn) => {
      frames.set(++counter, fn);
      return counter;
    },
    (id) => {
      frames.delete(id);
    },
  );
  function step() {
    now += 16;
    const pending = Array.from(frames.values());
    frames.clear();
    for (const cb of pending) cb();
  }
  return {
    timing,
    writes,
    step,
    wait: (ms: number) => {
      now += ms;
    },
  };
}

test("stop includes queue and two frames after the full saved revision, with no contents or identifiers", () => {
  const { timing, writes, wait, step } = harness();
  timing.begin("stop", doc.id);
  wait(500);
  for (const stage of ["queued", "transcribing", "notes"] as const)
    timing.observed({ ...doc, stage }, () => 1);
  timing.observed({ ...doc, id: "other" }, () => 1);
  wait(5000);
  timing.observed(doc, () => 1);
  step();
  expect(writes).toEqual([]);
  step();
  timing.observed(doc, () => 1);
  step();
  step();
  expect(writes).toEqual([
    {
      source: "stop",
      condition: "cold",
      outcome: "rendered",
      saved_seen_ms: 5500,
      elapsed_ms: 5532,
    },
  ]);
});

test("import starts before copy, is separate from Stop, and rejects replayed documents", () => {
  const { timing, writes, wait, step } = harness("warm");
  const imported: Meeting = { ...doc, source: "file" };
  expect(timing.begin("import")?.imported([imported])).toBe(false);
  const sample = timing.begin("import");
  wait(1200);
  expect(
    sample?.imported([{ ...imported, stage: "queued", attempt_id: "" }]),
  ).toBe(true);
  wait(6000);
  timing.observed(imported, () => 1);
  step();
  step();
  expect(writes).toEqual([
    {
      source: "import",
      condition: "warm",
      outcome: "incomplete",
      elapsed_ms: 0,
    },
    {
      source: "import",
      condition: "warm",
      outcome: "rendered",
      saved_seen_ms: 7200,
      elapsed_ms: 7232,
    },
  ]);
});

test("candidate, section, stale or unsupported notes never finish a benchmark", () => {
  const n = doc.notes!;
  for (const invalid of [
    { notes: null },
    { attempt_id: "" },
    { segments: [] },
    { notes_candidate: n },
    { review_sources: ["private-segment"] },
    { options: { ...doc.options, speakers: true }, diarized: false },
    { notes_section: "summary" },
    { notes: { ...n, generated_section: "summary" } },
    { notes: { ...n, transcript_revision: 3 } },
    { notes: { ...n, summary: [] } },
    { notes: { ...n, summary: [{ ...n.summary[0], sources: ["missing"] }] } },
    { notes: { ...n, summary: [{ ...n.summary[0], origin: "user" }] } },
    { stage_errors: [{ stage: "notes", message: "secret error" }] },
    {
      segments: [
        { ...doc.segments[0], text: "[Translation unclear. Check audio.]" },
      ],
    },
  ]) {
    const { timing, writes, step } = harness();
    timing.begin("stop", doc.id);
    timing.observed({ ...doc, ...invalid } as Meeting, () => 1);
    step();
    step();
    expect(writes).toEqual([
      {
        source: "stop",
        condition: "cold",
        outcome: "incomplete",
        elapsed_ms: 0,
      },
    ]);
  }
});

test("unmounted, hidden or incomplete panels and reloads cannot finish a sample", () => {
  for (const mode of ["unmounted", "reload", "hidden"]) {
    const { timing, writes, step } = harness();
    timing.begin("stop", doc.id);
    const cleanup = timing.observed(doc, () => (mode === "hidden" ? 0 : 1));
    step();
    if (mode === "unmounted") {
      cleanup?.();
      timing.selection("another");
    }
    if (mode === "reload") timing.leave();
    step();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      outcome: mode === "reload" ? "reloaded" : "not_visible",
    });
  }
});

test("IPC failure, cancellation, interruption or a retry are not successful runs", () => {
  for (const mode of [
    "failed",
    "cancelled",
    "interrupted",
    "replaced",
    "ipc",
  ] as const) {
    const { timing, writes, step } = harness();
    const sample = timing.begin("stop", doc.id);
    timing.observed({ ...doc, stage: "preparing" }, () => 1);
    if (mode === "ipc") sample?.failed();
    else if (mode === "replaced")
      timing.observed({ ...doc, attempt_id: "retry" }, () => 1);
    else timing.observed({ ...doc, stage: mode }, () => 1);
    timing.observed(doc, () => 1);
    step();
    step();
    expect(writes).toEqual([
      {
        source: "stop",
        condition: "cold",
        outcome: mode === "ipc" ? "failed" : mode,
        elapsed_ms: 0,
      },
    ]);
  }
});

test("no storage or no opt-in leaves the app unchanged", () => {
  const timing = new MeetingTiming(() => undefined);
  expect(timing.begin("stop", doc.id)).toBeUndefined();
  expect(timing.targets(doc.id)).toBe(false);
  expect(
    timing.observed(doc, () => {
      throw new Error("Should not read DOM");
    }),
  ).toBeUndefined();
});

test("one-shot session opt-in consumes the label and stores only a whitelisted result", () => {
  const key = "silkscribe.meetingTiming";
  const values = new Map([
    [`${key}.next`, "cold"],
    [`${key}.stop.cold`, "old"],
  ]);
  const original = Object.getOwnPropertyDescriptor(
    globalThis,
    "sessionStorage",
  );
  try {
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (name: string) => values.get(name),
        removeItem: (name: string) => values.delete(name),
        setItem: (name: string, value: string) => values.set(name, value),
      },
    });
    const timer = new MeetingTiming(undefined, undefined, () => 10);
    timer.begin("stop", doc.id);
    expect(values.size).toBe(0);
    timer.leave();
    expect(JSON.parse(values.get(`${key}.stop.cold`)!)).toEqual({
      source: "stop",
      condition: "cold",
      outcome: "reloaded",
      elapsed_ms: 0,
    });
    expect(new MeetingTiming().begin("stop", doc.id)).toBeUndefined();
    values.set(`${key}.next`, "secret-unknown-label");
    expect(timer.begin("import")).toBeUndefined();
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
