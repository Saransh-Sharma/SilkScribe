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
