import { expect, test } from "bun:test";
import { light } from "../../src/components/field/light";
import { speakerAt } from "../../src/components/field/speaker";
test("The valley blends through midnight and all eight local anchors", () => {
  [0, 5, 6.5, 9, 12.5, 16.5, 18.5, 20.5].forEach((h, i) =>
    expect(light(h)).toEqual({ i, j: (i + 1) % 8, k: i, f: 0 }),
  );
  expect(light(23.999).f).toBeCloseTo(1);
  expect(light(2.5).f).toBeCloseTo(0.5);
});
test("Speaker follows the playhead through gaps, overlaps and backwards seeks", () => {
  const at = speakerAt(
    [
      [1, 8],
      [2, 4],
      [5, 6],
      [9, 11],
    ].map(([start, end], i) => ({
      start,
      end,
      id: String(i),
      speaker: "p" + i,
      text: "",
      original_text: "",
    })),
  );
  expect([0, 1, 2, 4, 5, 7, 8, 9, 11, 1].map(at)).toEqual([
    null,
    "p0",
    null,
    "p0",
    null,
    "p0",
    null,
    "p3",
    null,
    "p0",
  ]);
});
