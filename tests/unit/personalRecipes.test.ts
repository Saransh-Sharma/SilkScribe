import { expect, test } from "bun:test";
import {
  recipes,
  stages,
  matches,
  personalCopy,
  editedRecipe,
  validation,
  emptySelection,
  needs,
  recipeRequest,
  validSnapshot,
  validAnswer,
  type Answer,
  snapshot,
  filterSources,
  liveExcerpts,
} from "../../src/components/workspace/recipeLibrary";
import type { DocumentSummary } from "../../src/bindings";

const meeting = (
  id: string,
  source: "meeting" | "file" | "dictation" = "meeting",
): DocumentSummary => ({
  id,
  title: "Pilot " + id,
  attempt_id: "a",
  revision: 4,
  segment_count: 2,
  source,
  created_at: 1000,
  duration: 20,
  stage: "complete",
  progress: 1,
  saved: false,
  speaker_count: 2,
  notes_available: true,
  stage_errors: [],
});
test("53 distinct reviewed recipes, six featured and 67 placements", () => {
  expect(new Set(recipes.map((r) => r.id)).size).toBe(53);
  expect(recipes.filter((r) => r.featured)).toHaveLength(6);
  expect(
    Object.keys(stages).map(
      (s) => recipes.filter((r) => r.stages.includes(s)).length,
    ),
  ).toEqual([32, 6, 12, 17]);
  for (const query of [
    "1:1",
    "TLDR",
    "todo",
    "schedule follow up meeting",
    "create linear ticket",
    "write follow up email",
  ]) {
    expect(recipes.some((r) => matches(r, query))).toBe(true);
  }
});
for (const recipe of recipes) {
  test(
    recipe.name +
      " requires positive evidence and prepares a bounded local request",
    () => {
      const scope = {
        ...emptySelection,
        kind:
          recipe.requires === "folder"
            ? "folder"
            : recipe.requires === "date"
              ? "date"
              : "all",
      };
      const params = [scope, "Asha", "Pilot review Friday"] as const;
      expect(needs(recipe, [], ...params)).not.toBe("");
      expect(needs(recipe, [meeting("pilot")], ...params)).toBe("");
      if (recipe.input)
        expect(needs(recipe, [meeting("demo")], scope, "", "Pilot")).toBe(
          recipe.input,
        );
      if (recipe.scope === "single")
        expect(needs(recipe, [meeting("1"), meeting("2")], ...params)).not.toBe(
          "",
        );
      expect(recipe.prompt.length).toBeGreaterThan(65);
      expect(recipe.example).toBeTruthy();
      const output = recipeRequest(recipe, "Asha", "");
      expect(output).toEqual({ recipe: recipe.id, input: "Asha" });
      expect(
        recipeRequest(personalCopy(recipe), "Asha", "").input.length,
      ).toBeLessThan(1000);
    },
  );
}
test("edits are independent from catalog updates and duplicate names are blocked", () => {
  const orig = recipes[1];
  const saved = personalCopy(orig);
  const edit = editedRecipe(
    saved,
    "Best questions",
    "Ask one question",
    "Me",
    "single",
  );
  expect(edit.parent).toBe(orig.id);
  expect(edit.id).toBe(saved.id);
  expect(edit.version).toBe(2);
  expect(orig.prompt).not.toBe(edit.prompt);
  expect(validation([edit], personalCopy(orig, "Best questions"))).toContain(
    "already",
  );
  expect(validation([edit], edit)).toBe("");
});
test("a whole week includes more than 12 eligible meetings, excludes dictation and invalidates modified evidence", () => {
  const docs = Array.from({ length: 24 }, (_, i) => meeting(String(i)));
  const all = [
    ...docs,
    meeting("dictation", "dictation"),
    { ...meeting("empty"), segment_count: 0 },
    meeting("file", "file"),
  ];
  const scope = filterSources(
    all,
    { ...emptySelection, kind: "week" },
    2000000,
  );
  expect(scope).toHaveLength(25);
  const selected = filterSources(all, {
    ...emptySelection,
    kind: "selected",
    ids: ["3", "7", "dictation"],
  });
  expect(selected.map((d) => d.id)).toEqual(["3", "7"]);
  const before = selected.map(snapshot);
  expect(validSnapshot(before, docs)).toBe(true);
  expect(
    validSnapshot(
      before,
      docs.filter((d) => d.id !== "7"),
    ),
  ).toBe(false);
  docs[3].revision++;
  expect(validSnapshot(before, docs)).toBe(false);
});

test("large selections retain the entire eligible scope across 2,500 meetings", () => {
  const docs = Array.from({ length: 2500 }, (_, i) => meeting(String(i)));
  const scope = {
    ...emptySelection,
    kind: "selected",
    ids: docs.map((d) => d.id),
  };
  const selected = filterSources([...docs, meeting("extra")], scope);
  expect(selected).toHaveLength(2500);
  expect(needs(undefined, selected, scope, "What happened?", "")).toBe("");
  expect(validSnapshot(selected.map(snapshot), docs)).toBe(true);
  docs[1234].attempt_id = "reprocessed";
  expect(
    validSnapshot(
      selected.map(snapshot),
      docs.map((d, i) => (i === 1234 ? { ...d, attempt_id: "old" } : d)),
    ),
  ).toBe(false);
});
test("live fallback matches complete terms and stays bounded", () => {
  const preview =
    "Sam brings screens. Sample file.\nDone today. Next. Later. Closed.";
  expect(liveExcerpts(preview, "What did Sam say?")).toEqual([
    "Sam brings screens.",
  ]);
  expect(liveExcerpts(preview, "Catch up")).toHaveLength(5);
  expect(liveExcerpts("", "Catch up")).toEqual([]);
});

test("changing a meeting date invalidates its draft and keeps legacy snapshots usable", () => {
  const doc = meeting("one");
  const { meeting_date, ...legacy } = snapshot(doc);
  expect(meeting_date).toBeUndefined();
  expect(validSnapshot([legacy], [{ ...doc, meeting_date: null }])).toBe(true);
  const moved = { ...doc, meeting_date: 123456 };
  expect(validSnapshot([legacy], [moved])).toBe(false);
  expect(validSnapshot([snapshot(moved)], [doc])).toBe(false);
});

test("saved answers require exactly the original scope, valid citations and a matching private revision", () => {
  const doc = { ...meeting("a"), private_revision: 7 };
  const now = new Map([[doc.id, doc]]);
  const source = {
    id: "p1",
    document_id: "a",
    title: "Pilot",
    created_at: 1000,
    start: 12,
    text: "Ship.",
  };
  const answer: Answer = {
    id: "1",
    time: 0,
    job: { ids: ["a"], name: "Canary", input: "?" },
    documents: [snapshot(doc)],
    result: { answer: "Ship [p1]", sources: [source] },
  };
  expect(validAnswer(answer, now)).toBe(true);
  for (const ids of [[], ["a", "a"], ["b"]]) {
    expect(validAnswer({ ...answer, job: { ...answer.job, ids } }, now)).toBe(
      false,
    );
  }
  for (const sources of [
    [],
    [{ ...source, start: null }],
    [{ ...source, document_id: "other" }],
  ]) {
    expect(
      validAnswer({ ...answer, result: { ...answer.result, sources } }, now),
    ).toBe(false);
  }
  const privateAnswer = {
    ...answer,
    job: { ...answer.job, privateNotes: true },
  };
  expect(validAnswer(privateAnswer, now)).toBe(true);
  expect(
    validAnswer({ ...privateAnswer, documents: [snapshot(meeting("a"))] }, now),
  ).toBe(false);
  doc.private_revision++;
  expect(validAnswer(privateAnswer, now)).toBe(false);
  expect(validAnswer(answer, now)).toBe(true);
  expect(
    validAnswer(
      answer,
      new Map([[doc.id, { ...doc, attempt_id: "reprocessed" }]]),
    ),
  ).toBe(false);
  expect(validAnswer(answer, new Map([["b", { ...doc, id: "b" }]]))).toBe(
    false,
  );
});
