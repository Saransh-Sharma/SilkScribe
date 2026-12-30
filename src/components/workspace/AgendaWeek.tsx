import { memo } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { WeekStrip } from "../../ui/rare/WeekStrip";
import { dateKey, localWeek, nearbyDay } from "./agendaDays";
import type { CalendarEvent } from "@/bindings";

type Props = {
  compact?: boolean;
  selected: Date;
  now: Date;
  through: Date;
  groups: Map<string, CalendarEvent[]>;
  onSelect: (value: Date) => void;
};

// Uses the same seven date cells for the illustrative onboarding week and
// the live, bounded calendar. Never fetch a separate day or request access.
export const AgendaWeek = memo(function AgendaWeek(
  props: Props | { sample: true },
) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language || "en";
  const sample = "sample" in props;
  const now = sample ? new Date() : props.now;
  const today = dateKey(now);
  const selected = sample ? now : props.selected;
  const last = sample ? today : dateKey(props.through);
  // Week boundaries follow the Mac's regional settings even when the app
  // language has no region (e.g. English in the UK).
  const week = localWeek(selected, navigator.language || locale);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const full = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
  const short = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  });
  const range = short.format(week[0]) + " – " + short.format(week[6]);
  const previous = nearbyDay(selected, -7);
  const next = nearbyDay(selected, 7);
  const sampleTitle = t("calendarFlow.sample", "Sample agenda");
  return (
    <div className="ss-agenda-week">
      {!sample && !props.compact && (
        <div className="ss-week-head">
          <strong>{range}</strong>
          <button
            className="ws-text-button"
            onClick={() => props.onSelect(now)}
          >
            {t("calendarFlow.today", "Today")}
          </button>
          <button
            className="ws-text-button"
            aria-label={t("calendarFlow.prevWeek", "Previous week")}
            disabled={dateKey(week[0]) <= today}
            onClick={() =>
              props.onSelect(dateKey(previous) < today ? now : previous)
            }
          >
            <ChevronLeft size={15} />
          </button>
          <button
            className="ws-text-button"
            aria-label={t("calendarFlow.nextWeek", "Next week")}
            disabled={dateKey(week[6]) >= last}
            onClick={() =>
              props.onSelect(dateKey(next) > last ? props.through : next)
            }
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}
      <WeekStrip
        label={sample ? sampleTitle : range}
        selected={dateKey(selected)}
        days={week.map((d) => {
          const key = dateKey(d);
          const count = sample
            ? key === today
              ? 2
              : 0
            : (props.groups.get(key)?.length ?? 0);
          const disabled = sample || key < today || key > last;
          const detail =
            disabled && !sample
              ? t("calendarFlow.outside", "Outside the loaded range")
              : t(
                  "calendarFlow.upcomingCount",
                  "Upcoming meetings · {{total}}",
                  { total: count },
                );
          return {
            key,
            number: d.getDate(),
            label: weekday.format(d),
            description: full.format(d) + " · " + detail,
            disabled,
            today: key === today,
            count,
          };
        })}
        onSelect={(key) => {
          const date = week.find((d) => dateKey(d) === key);
          if (date && !sample && key >= today && key <= last)
            props.onSelect(date);
        }}
      />
      {!sample && !props.compact && (
        <small className="ss-range">
          {t("calendarFlow.range", "Upcoming meetings through {{end}}", {
            end: props.through.toLocaleString(locale, {
              dateStyle: "medium",
              timeStyle: "short",
            }),
          })}
        </small>
      )}
    </div>
  );
});
