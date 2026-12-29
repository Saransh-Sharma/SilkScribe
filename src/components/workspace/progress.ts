import { mixed } from "./meetingModels";
import type { DocumentSummary, Stage } from "@/bindings";

type Task = "nemotron" | "flex" | "maya" | "trelis" | "translate";
export interface WorkDetail {
  task: Task;
  done: number;
  total: number;
}
export type ActiveDocument = DocumentSummary & { work?: WorkDetail };

export interface ProgressEvent extends Partial<WorkDetail> {
  version: number;
  id: string;
  attempt_id: string;
  stage: Stage;
  revision: number;
  progress: number;
}

// The database persists safe stage boundaries only. A library refresh in the
// middle of a stage must not rewind in-memory progress or carry it into a retry.
export function mergeJobs(
  current: ActiveDocument[],
  next: DocumentSummary[],
): ActiveDocument[] {
  const byId = new Map(current.map((doc) => [doc.id, doc]));
  return next.map((doc) => {
    const prev = byId.get(doc.id);
    if (
      !prev ||
      !doc.attempt_id ||
      prev.attempt_id !== doc.attempt_id ||
      prev.stage !== doc.stage ||
      prev.revision !== doc.revision ||
      prev.progress < doc.progress ||
      !["preparing", "transcribing", "diarizing", "notes"].includes(doc.stage)
    )
      return doc;
    return { ...doc, progress: prev.progress, work: prev.work };
  });
}

function workDetail({
  task,
  done,
  total,
}: ProgressEvent): WorkDetail | undefined {
  if (
    !task ||
    !["flex", "maya", "trelis", "translate", "nemotron"].includes(task) ||
    done === undefined ||
    !Number.isSafeInteger(done) ||
    !total ||
    !Number.isSafeInteger(total) ||
    done < 0 ||
    done > total
  )
    return;
  return { task, done, total };
}

export function applyProgress(
  items: ActiveDocument[],
  event: ProgressEvent,
): ActiveDocument[] {
  if (
    event.version !== 2 ||
    !event.attempt_id ||
    !Number.isFinite(event.progress) ||
    event.progress < 0 ||
    event.progress > 1
  )
    return items;
  return items.map((doc) =>
    doc.id === event.id &&
    doc.attempt_id === event.attempt_id &&
    doc.stage === event.stage &&
    doc.revision === event.revision &&
    ["transcribing", "diarizing", "notes", "preparing"].includes(doc.stage) &&
    event.progress >= doc.progress
      ? { ...doc, progress: event.progress, work: workDetail(event) }
      : doc,
  );
}

/** The worker packs mixed speech and English translation into one stage. */
export function workStages(
  doc: Pick<
    import("@/bindings").Document,
    | "stage"
    | "audio_path"
    | "options"
    | "retry_stage"
    | "failed_stage"
    | "segments"
  >,
  progress: number,
  work?: WorkDetail,
) {
  const retry = doc.retry_stage ?? doc.failed_stage;
  const notesOnly = retry === "notes" && doc.segments.length > 0;
  const speakersOnly =
    doc.retry_stage === "diarizing" && doc.segments.length > 0;
  const steps: Array<Stage | "translate"> = [];
  if (speakersOnly) steps.push("diarizing");
  else if (doc.audio_path && !notesOnly) {
    steps.push("preparing");
    if (mixed(doc.options.model))
      steps.push("diarizing", "transcribing", "translate");
    else {
      steps.push("transcribing");
      if (doc.options.speakers) steps.push("diarizing");
    }
  }
  if (!speakersOnly && doc.options.notes_model) steps.push("notes");
  steps.push("complete");
  const translating =
    doc.stage === "transcribing" &&
    mixed(doc.options.model) &&
    (work ? work.task === "translate" : progress >= 0.75);
  return {
    steps,
    current: steps.indexOf(translating ? "translate" : doc.stage),
  };
}
