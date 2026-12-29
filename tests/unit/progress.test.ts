import { expect, test } from "bun:test";
import {
  applyProgress,
  mergeJobs,
  type ProgressEvent,
} from "../../src/components/workspace/progress";
import type { DocumentSummary } from "../../src/bindings";
const doc = {
  id: "one",
  attempt_id: "attempt-b",
  stage: "notes",
  revision: 3,
  progress: 0.4,
} as DocumentSummary;
const event: ProgressEvent = {
  version: 2,
  id: "one",
  attempt_id: "attempt-b",
  stage: "notes",
  revision: 3,
  progress: 0.7,
};
test("progress cannot overwrite a newer attempt, stage, revision or terminal state", () => {
  for (const stale of [
    { ...event, stage: "transcribing" as const },
    { ...event, revision: 2 },
    { ...event, version: 1 },
    { ...event, attempt_id: "attempt-a" },
    { ...event, attempt_id: "" },
    { ...event, progress: NaN },
  ]) {
    expect(applyProgress([doc], stale)[0]).toBe(doc);
  }
  const complete = { ...doc, stage: "complete" as const };
  expect(applyProgress([complete], { ...event, stage: "complete" })[0]).toBe(
    complete,
  );
  expect(applyProgress([doc], event)[0].progress).toBe(0.7);
  expect(applyProgress([doc], { ...event, progress: 0.1 })[0].progress).toBe(
    0.4,
  );
});

test("turn counts and stage detail stay scoped to the attempt across refreshes", () => {
  const row = { ...doc, stage: "transcribing" as const };
  const update = {
    ...event,
    stage: row.stage,
    task: "flex" as const,
    done: 7,
    total: 10,
  };
  const result = applyProgress([row], update);
  expect(result[0].work?.done).toBe(7);
  expect(mergeJobs(result, [{ ...row, title: "New" }])[0]).toMatchObject({
    title: "New",
    progress: 0.7,
    work: { task: "flex", done: 7 },
  });
  expect(
    mergeJobs(result, [{ ...row, attempt_id: "again" }])[0].work,
  ).toBeUndefined();
  expect(applyProgress(result, { ...update, done: 3, progress: 0.2 })[0]).toBe(
    result[0],
  );
  const translating = applyProgress(result, {
    ...update,
    task: "translate",
    done: 0,
    progress: 0.75,
  });
  expect(translating[0].work).toEqual({
    task: "translate",
    done: 0,
    total: 10,
  });
  expect(
    applyProgress(result, { ...update, done: 11 })[0].work,
  ).toBeUndefined();
});
