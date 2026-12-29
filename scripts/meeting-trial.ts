import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// A relative date keeps the sample in the agenda on any fresh checkout.
const now = new Date();
const start = new Date(now);
start.setDate(start.getDate() + 1);
start.setHours(10, 0, 0, 0);
const end = new Date(start.getTime() + 30 * 60_000);
const stamp = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const event = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//SilkScribe//Local demo//EN",
  "BEGIN:VEVENT",
  "UID:launch-review@silkscribe.invalid",
  "DTSTAMP:" + stamp(now),
  "DTSTART:" + stamp(start),
  "DTEND:" + stamp(end),
  "SUMMARY:Launch review (sample)",
  "DESCRIPTION:Discuss the launch date and the final budget estimate.",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
];
const folder = resolve(".build", "meeting-trial");
await mkdir(folder, { recursive: true });
const file = resolve(folder, "launch-review.ics");
await writeFile(file, event.join("\r\n"));
console.log("Sample calendar for " + start.toLocaleString() + "\n" + file);
