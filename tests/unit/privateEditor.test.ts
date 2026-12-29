import { test, expect } from "bun:test";
import {
  initialEntry,
  formatLines,
  moveLine,
  replaceText,
  PrivateHistory,
  toggleTask,
} from "../../src/components/workspace/privateEditor";
import { continueList } from "../../src/components/workspace/UserNotes";
const note = (body: string) => initialEntry({ body, blocks: [] });
const point = (start: number) => ({ start, end: start, scroll: 5 });
test("list shortcuts support completed tasks and nesting", () => {
  expect(continueList("  - [x] Ready", 13)?.text).toEqual(
    "  - [x] Ready\n  - [ ] ",
  );
  expect(continueList("  - [ ] ", 8)).toEqual({ text: "", caret: 0 });
  const original = note("Ship\nReview");
  const tasks = formatLines({ ...original, start: 0 }, "task");
  expect(tasks.body).toEqual("- [ ] Ship\n- [ ] Review");
  const indented = formatLines({ ...tasks, start: tasks.end }, "indent");
  expect(indented.blocks[1].depth).toBe(1);
  const done = toggleTask(indented, 1);
  expect(done.body).toEqual("- [ ] Ship\n  - [x] Review");
  expect(done.blocks[1].revision).toBe(4);
  expect(done.blocks.map((x) => x.id)).toEqual(
    original.blocks.map((x) => x.id),
  );
});
test("moving and editing assistant lines preserves source ids without storing quoted text", () => {
  const original = note("Personal thought");
  const citation = {
    document_id: "one",
    revision: 3,
    attempt_id: "run",
    start: 10,
  };
  const appended = replaceText(
    original,
    "Personal thought\n\nDraft",
    point(23),
    { origin: "assistant", sources: [citation] },
  );
  const moved = moveLine(appended, -1);
  expect(moved.body).toBe("Personal thought\nDraft\n");
  expect(moved.blocks[1]).toEqual(appended.blocks[2]);
  const edited = replaceText(moved, "Personal thought\nEdited\n", point(23));
  expect(edited.blocks[1].origin).toBe("edited_assistant");
  expect(edited.blocks[1].sources).toEqual([citation]);
  const inserted = replaceText(edited, "Intro\n" + edited.body, point(5));
  expect(inserted.blocks[2]).toEqual(edited.blocks[1]);
  expect(JSON.stringify(inserted.blocks)).not.toContain("Personal thought");
});
test("undo restores scroll, selection and block identities, with contiguous typing grouped", () => {
  const original = { ...note("- one"), ...point(5) };
  const history = new PrivateHistory(original);
  history.replace(replaceText(original, "- one!", point(6)), "insertText", 10);
  history.replace(
    replaceText(history.current, "- one!!", point(7)),
    "insertText",
    200,
  );
  expect(history.travel()).toBe(true);
  expect(history.current).toEqual(original);
  expect(history.travel(true)).toBe(true);
  expect(history.current.body).toEqual("- one!!");
  history.travel();
  history.replace(formatLines(history.current, "heading"));
  expect(history.canRedo).toBe(false);
});
