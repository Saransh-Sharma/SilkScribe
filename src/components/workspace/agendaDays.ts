import type { CalendarEvent } from "@/bindings";

// Keep calendar arithmetic local. UTC date strings (or adding 86,400 seconds)
// would move meetings across days around midnight and DST changes.
export const dateKey = (day: Date) =>
  [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map((v) => String(v).padStart(2, "0"))
    .join("-");

export function nearbyDay(date: Date, offset: number) {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + offset,
    12,
  );
}

export function localWeek(date: Date, locale: string) {
  type Week = { firstDay: number };
  const info = new Intl.Locale(locale) as Intl.Locale & {
    getWeekInfo?: () => Week;
    weekInfo?: Week;
  };
  const first =
    info.getWeekInfo?.().firstDay ??
    info.weekInfo?.firstDay ??
    (["US", "CA", "IN", "JP"].includes(info.maximize().region ?? "") ? 0 : 1);
  const start = (date.getDay() - first + 7) % 7;
  return Array.from({ length: 7 }, (_, i) => nearbyDay(date, i - start));
}

export function agendaDays(events: CalendarEvent[], now: Date) {
  const grouped = new Map<string, CalendarEvent[]>();
  for (const event of events
    .filter((e) => e.end * 1000 > now.getTime())
    .sort((a, b) => a.start - b.start)) {
    // Meetings that began yesterday but are still active remain reachable today.
    const key = dateKey(new Date(Math.max(event.start * 1000, now.getTime())));
    const rows = grouped.get(key);
    if (rows) rows.push(event);
    else grouped.set(key, [event]);
  }
  return grouped;
}
