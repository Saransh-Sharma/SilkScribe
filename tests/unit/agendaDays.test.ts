import { test, expect } from "bun:test";
import {
  agendaDays,
  dateKey,
  localWeek,
  nearbyDay,
} from "../../src/components/workspace/agendaDays";
import type { CalendarEvent } from "../../src/bindings";

test("the agenda preserves occurrences through midnight and overlaps", () => {
  const now = new Date(2026, 11, 31, 0, 5);
  const event = (id: string, start: number, end: number): CalendarEvent => ({
    id,
    title: "Sync",
    start: now.getTime() / 1000 + start,
    end: now.getTime() / 1000 + end,
  });
  const items = [
    event("next", 86400, 86500),
    event("second", 120, 240),
    event("earlier", -900, 200),
    event("first", 60, 240),
    event("ended", -600, 0),
  ];
  const days = agendaDays(items, now);
  expect([...days.keys()]).toEqual(["2026-12-31", "2027-01-01"]);
  expect(days.get("2026-12-31")?.map((row) => row.id)).toEqual([
    "earlier",
    "first",
    "second",
  ]);
  expect(items[0].id).toBe("next");
});

test("weeks follow local days across spring and fall clock changes and regional week starts", () => {
  const original = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    for (const day of [new Date(2026, 2, 8), new Date(2026, 10, 1)]) {
      const week = localWeek(day, "en-GB");
      expect(week[0].getDay()).toBe(1);
      expect(dateKey(week[6])).toBe(dateKey(day));
      expect(week.every((date) => date.getHours() === 12)).toBeTrue();
      expect(dateKey(localWeek(day, "en-US")[0])).toBe(dateKey(day));
      expect(nearbyDay(day, 1).getDate()).toBe(day.getDate() + 1);
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
