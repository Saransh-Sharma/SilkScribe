/* Adapted for SilkScribe from Rare UI · Copyright (c) 2026 Swami Malode. See LICENSE. */
import "./WeekStrip.css";
type Day = {
  key: string;
  label: string;
  number: number;
  count: number;
  description: string;
  disabled?: boolean;
  today?: boolean;
};
export function WeekStrip({
  days,
  selected,
  onSelect,
  label,
}: {
  days: Day[];
  selected: string;
  onSelect: (key: string) => void;
  label: string;
}) {
  return (
    <div className="ss-week" role="group" aria-label={label}>
      {days.map((day) => (
        <button
          type="button"
          key={day.key}
          aria-label={day.description}
          title={day.description}
          disabled={day.disabled}
          aria-pressed={selected === day.key}
          aria-current={day.today ? "date" : undefined}
          onClick={() => onSelect(day.key)}
          onKeyDown={(e) => {
            const dir =
              getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1;
            const buttons = Array.from(
              e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                "button:enabled",
              ),
            );
            const i = buttons.indexOf(e.currentTarget);
            const j =
              e.key === "ArrowLeft"
                ? i - dir
                : e.key === "ArrowRight"
                  ? i + dir
                  : e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? buttons.length - 1
                      : null;
            if (j !== null) {
              e.preventDefault();
              buttons[j]?.focus();
            }
          }}
        >
          <span>{day.label}</span>
          <strong>{day.number}</strong>
          <span aria-hidden="true" className="ss-days-count">
            {Array.from({ length: Math.min(3, day.count) }, (_, i) => (
              <i key={i} />
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}
