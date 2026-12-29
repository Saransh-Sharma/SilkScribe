import { test, expect } from "bun:test";
import type { Document } from "../../src/bindings";
import {
  captureMerge,
  revertMerge,
} from "../../src/components/workspace/speakerUndo";
test("undo only reverses the merge and preserves later speaker edits", () => {
  const initial = {
    speakers: [
      { id: "a", name: "Ira" },
      { id: "b", name: "Sam" },
    ],
    segments: [
      { id: "one", speaker: "a" },
      { id: "two", speaker: "a" },
      { id: "three", speaker: "b" },
    ],
    turns: [{ speaker: "a" }, { speaker: "a" }, { speaker: "b" }],
  } as Document;
  const merge = captureMerge(initial, "a", "b");
  const after = {
    speakers: [
      { id: "b", name: "Sam Patel" },
      { id: "c", name: "Lee" },
    ],
    segments: [
      { id: "one", speaker: "b", text: "Edited" },
      { id: "two", speaker: "c" },
      { id: "three", speaker: "b" },
    ],
    turns: [{ speaker: "b" }, { speaker: "c" }, { speaker: "b" }],
  } as Document;
  const restored = revertMerge(after, merge);
  expect(restored.speakers.map((s) => s.name)).toEqual([
    "Ira",
    "Sam Patel",
    "Lee",
  ]);
  expect(restored.segments.map((s) => s.speaker)).toEqual(["a", "c", "b"]);
  expect(restored.turns.map((s) => s.speaker)).toEqual(["a", "c", "b"]);
  expect(restored.segments[0].text).toBe("Edited");
});
