/* Adapted for SilkScribe from Rare UI · Copyright (c) 2026 Swami Malode. See LICENSE. */
import "./WorkSteps.css";
export function WorkSteps({
  steps,
  current,
  label,
  onSelect,
}: {
  steps: string[];
  current: number;
  label: string;
  onSelect?: (index: number) => void;
}) {
  if (!steps.length) return null;
  return (
    <div className="ss-steps" role="group" aria-label={label}>
      {steps.map((step, i) => {
        const props = {
          "aria-current": i === current ? ("step" as const) : undefined,
          "data-done": i < current,
          title: step,
        };
        return onSelect ? (
          <button
            type="button"
            key={i}
            {...props}
            aria-label={step}
            onClick={() => onSelect(i)}
          >
            {step}
          </button>
        ) : (
          <span key={i} {...props} aria-label={step} />
        );
      })}
      {!onSelect && <small>{steps[current]}</small>}
    </div>
  );
}
