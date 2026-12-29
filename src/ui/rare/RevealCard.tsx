// Scratch Card adapted from Rare UI © 2026 Swami Malode · https://rareui.com
import { useId, useRef, useState, type ReactNode } from "react";
import "./RevealCard.css";

interface RevealProps {
  label: string;
  answer: string;
  revealLabel: string;
  children?: ReactNode;
}

// Use only for public examples. This is a visual coating, not a privacy boundary.
export function RevealCard({
  label,
  answer,
  revealLabel,
  children,
}: RevealProps) {
  const id = useId();
  const [revealed, reveal] = useState(false);
  const gesture = useRef<{
    id: number;
    lastX: number;
    distance: number;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  return (
    <div className="ss-reveal" data-open={revealed}>
      <strong>{label}</strong>
      <button
        type="button"
        aria-label={revealLabel}
        aria-expanded={revealed}
        aria-controls={id}
        aria-disabled={revealed}
        onClick={() => reveal(true)}
      >
        <span aria-hidden>{answer}</span>
        {!revealed && (
          <>
            <canvas
              width={320}
              height={56}
              aria-hidden
              onPointerDown={(event) => {
                if (
                  !event.isPrimary ||
                  event.button !== 0 ||
                  window.matchMedia("(prefers-reduced-motion: reduce)").matches
                )
                  return;
                const strip = event.currentTarget;
                const ctx = strip.getContext("2d");
                if (!ctx) return;
                const { left, top, width, height } =
                  strip.getBoundingClientRect();
                gesture.current = {
                  id: event.pointerId,
                  lastX: event.clientX,
                  distance: 0,
                  left,
                  top,
                  width,
                  height,
                };
                strip.setPointerCapture(event.pointerId);
                const fill = ctx.createLinearGradient(0, 0, 320, 56);
                fill.addColorStop(0, "#f5d2bd");
                fill.addColorStop(0.55, "#fff5df");
                fill.addColorStop(1, "#ebbcaf");
                ctx.globalCompositeOperation = "source-over";
                ctx.fillStyle = fill;
                ctx.fillRect(0, 0, 320, 56);
                ctx.globalCompositeOperation = "destination-out";
                ctx.lineCap = "round";
                ctx.lineWidth = 31;
                ctx.beginPath();
                ctx.moveTo(
                  (320 * (event.clientX - left)) / width,
                  (56 * (event.clientY - top)) / height,
                );
                strip.dataset.active = "true";
              }}
              onPointerMove={(event) => {
                const g = gesture.current;
                if (!g || event.pointerId !== g.id) return;
                const ctx = event.currentTarget.getContext("2d");
                if (!ctx) return;
                ctx.lineTo(
                  (320 * (event.clientX - g.left)) / g.width,
                  (56 * (event.clientY - g.top)) / g.height,
                );
                ctx.stroke();
                // Limit the path to this segment. Avoid a pixel readback or an animation loop.
                ctx.beginPath();
                ctx.moveTo(
                  (320 * (event.clientX - g.left)) / g.width,
                  (56 * (event.clientY - g.top)) / g.height,
                );
                g.distance += Math.abs(event.clientX - g.lastX);
                g.lastX = event.clientX;
                if (g.distance >= g.width * 0.32) reveal(true);
              }}
              onLostPointerCapture={() => {
                gesture.current = null;
              }}
            />
            <span className="ss-reveal-action" aria-hidden>
              {revealLabel}
            </span>
          </>
        )}
      </button>
      <div id={id} role="status">
        {revealed && (
          <>
            <span className="ss-reveal-spoken">{answer}</span>
            {children}
          </>
        )}
      </div>
    </div>
  );
}
