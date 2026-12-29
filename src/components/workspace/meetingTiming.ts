import type { Document as Meeting } from "./api";

type Start = "stop" | "import";
type Temperature = "cold" | "warm";
type Outcome =
  | "rendered"
  | "incomplete"
  | "failed"
  | "interrupted"
  | "cancelled"
  | "reloaded"
  | "replaced"
  | "not_visible"
  | "timed_out";
type Sample = {
  source: Start;
  condition: Temperature;
  outcome: Outcome;
  elapsed_ms: number;
  saved_seen_ms?: number;
};
type Run = {
  source: Start;
  condition: Temperature;
  start: number;
  id?: string;
  attempt?: string;
  saved?: number;
};

const key = "silkscribe.meetingTiming";

// Only a one-shot operator label and a bounded, content-free result live in
// the webview session. No console, native logs, clock dates, IPC or analytics.
function consume(source: Start): Temperature | undefined {
  try {
    const value = sessionStorage.getItem(key + ".next");
    if (value === "cold" || value === "warm") {
      sessionStorage.removeItem(key + ".next");
      // A previous success must not look like a result from the new run.
      sessionStorage.removeItem([key, source, value].join("."));
      return value;
    }
  } catch {
    /* unavailable storage disables diagnostics */
  }
}

function save(sample: Sample) {
  try {
    sessionStorage.setItem(
      [key, sample.source, sample.condition].join("."),
      JSON.stringify(sample),
    );
  } catch {
    /* never interfere with saving a meeting */
  }
}

function fullNotesCount(doc: Meeting): number {
  const n = doc.notes;
  if (
    !n ||
    !doc.attempt_id ||
    !doc.options.notes_model ||
    !doc.segments.length ||
    doc.error ||
    doc.failed_stage ||
    doc.stage_errors?.length ||
    doc.review_sources?.length ||
    (doc.options.speakers &&
      (!doc.diarized ||
        !doc.speakers.length ||
        !doc.segments.some((s) => s.speaker) ||
        doc.segments.some(
          (s) => s.speaker && !doc.speakers.some((p) => p.id === s.speaker),
        ))) ||
    doc.notes_candidate ||
    doc.notes_section ||
    n.generated_section ||
    n.transcript_revision !== doc.revision ||
    (doc.options.notes_template ?? "general") !== (n.template ?? "general") ||
    !Array.isArray(n.summary) ||
    !Array.isArray(n.decisions) ||
    !Array.isArray(n.actions) ||
    doc.segments.some((s) =>
      s.text.includes("[Translation unclear. Check audio.]"),
    )
  )
    return 0;

  const items = [
    ...n.summary,
    ...n.decisions,
    ...(n.sections ?? []).flatMap((s) => s.items),
    ...n.actions,
  ];
  const ids = new Set(doc.segments.map((s) => s.id));
  let cited = false;
  for (const item of items) {
    if (!item.text.trim()) return 0;
    if (item.origin === "user") continue;
    if (!item.sources.length || !item.sources.every((id) => ids.has(id)))
      return 0;
    cited = true;
  }
  return cited ? items.length : 0;
}

export class MeetingTiming {
  private run?: Run;
  private timeout?: ReturnType<typeof setTimeout>;
  private frame?: number;

  constructor(
    private readonly arm = consume,
    private readonly write = save,
    private readonly now = () => performance.now(),
    private readonly request = (fn: () => void) => requestAnimationFrame(fn),
    private readonly cancel = (frame: number) => cancelAnimationFrame(frame),
  ) {}

  begin(source: Start, id?: string) {
    const start = this.now();
    if (this.run) this.finish("replaced");
    const condition = this.arm(source);
    if (!condition) return;
    const run: Run = { source, condition, start, id };
    this.run = run;
    this.timeout = setTimeout(() => this.finish("timed_out"), 60 * 60 * 1000);
    return {
      failed: () => {
        if (this.run === run) this.finish("failed");
      },
      imported: (docs: Meeting[]) => {
        if (this.run !== run || source !== "import") return false;
        // Replayed import requests can return a document that already finished.
        if (
          docs.length !== 1 ||
          docs[0].source !== "file" ||
          docs[0].stage !== "queued" ||
          docs[0].attempt_id
        ) {
          this.finish("incomplete");
          return false;
        }
        run.id = docs[0].id;
        return true;
      },
    };
  }

  targets(id: string) {
    return this.run?.id === id;
  }

  leave = () => this.finish("reloaded");

  selection(id?: string) {
    if (this.run?.id && this.run.id !== id) this.finish("not_visible");
  }

  // Only called with a persisted document from workspaceGet. The "saved"
  // field is a bookmark, not an indication that generation finished.
  observed(doc: Meeting, visibleCount: () => number) {
    const run = this.run;
    if (!run || run.id !== doc.id) return;
    if (
      doc.stage === "recording" ||
      doc.stage === "paused" ||
      doc.stage === "queued"
    )
      return;
    if (
      doc.stage === "failed" ||
      doc.stage === "cancelled" ||
      doc.stage === "interrupted"
    ) {
      this.finish(doc.stage);
      return;
    }
    if (run.attempt && run.attempt !== doc.attempt_id)
      return this.finish("replaced");
    run.attempt = doc.attempt_id;
    if (doc.stage !== "complete") return;
    const expected = fullNotesCount(doc);
    if (
      !expected ||
      doc.source !== (run.source === "stop" ? "meeting" : "file")
    ) {
      this.finish("incomplete");
      return;
    }
    run.saved ??= this.now();
    // A committed React tree is not yet painted. Require a rendering
    // opportunity and a still-mounted, visible panel on the following frame.
    this.frame = this.request(() => {
      if (this.run !== run) return;
      this.frame = this.request(() => {
        if (this.run === run)
          this.finish(visibleCount() === expected ? "rendered" : "not_visible");
      });
    });
    return () => {
      if (this.run === run) this.cancelPaint();
    };
  }

  private cancelPaint() {
    if (this.frame !== undefined) this.cancel(this.frame);
    this.frame = undefined;
  }

  private finish(outcome: Outcome) {
    const run = this.run;
    if (!run) return;
    this.run = undefined;
    clearTimeout(this.timeout);
    this.cancelPaint();
    this.write({
      source: run.source,
      condition: run.condition,
      outcome,
      elapsed_ms: Math.round(this.now() - run.start),
      ...(run.saved !== undefined && {
        saved_seen_ms: Math.round(run.saved - run.start),
      }),
    });
  }
}

export const meetingTiming = new MeetingTiming();
