/* Adapted for SilkScribe from Rare UI · Copyright (c) 2026 Swami Malode. See LICENSE. */
import "./RecipeReel.css";
type Item = { id: string; title: string };
export function RecipeReel({
  items,
  value,
  onChange,
  label,
}: {
  items: Item[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  const active = items.findIndex((i) => i.id === value);
  return (
    <div className="ss-reel" role="group" aria-label={label}>
      {items.map(({ id, title }, i) => {
        const delta = active < 0 ? 0 : i - active;
        return (
          <button
            type="button"
            key={id}
            aria-pressed={id === value}
            onClick={() => onChange(id)}
            onKeyDown={(event) => {
              const target =
                event.key === "ArrowUp"
                  ? i - 1
                  : event.key === "ArrowDown"
                    ? i + 1
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? items.length - 1
                        : null;
              if (target === null) return;
              event.preventDefault();
              if (!items[target]) return;
              (
                event.currentTarget.parentElement?.children[
                  target
                ] as HTMLElement
              )?.focus({ preventScroll: true });
              onChange(items[target].id);
            }}
          >
            <span
              style={
                {
                  "--ss-curve": Math.min(Math.abs(delta), 3),
                  "--ss-angle": Math.max(-3, Math.min(delta, 3)) * -7 + "deg",
                } as React.CSSProperties
              }
            >
              {title}
            </span>
          </button>
        );
      })}
    </div>
  );
}
