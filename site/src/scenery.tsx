import { useEffect, useRef, useContext } from "react";
import { Motion } from "./cast";

// One observer per scene. The breeze starts only while the illustration is visible.
export function Scenery({
  kind = "valley",
  base = "./",
}: {
  kind?: "valley" | "meadow" | "dusk" | "night" | "flock" | "flight";
  base?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { paused, reduced } = useContext(Motion);
  useEffect(() => {
    const scene = ref.current!;
    if (reduced || paused) return;
    let frame = 0;
    const draw = () => {
      frame = 0;
      const rect = scene.getBoundingClientRect();
      // Normalize to the visible part of the page, independent of wheel speed.
      const progress = Math.max(
        0,
        Math.min(1, (innerHeight - rect.top) / (innerHeight + rect.height)),
      );
      scene.style.setProperty("--travel", progress.toFixed(4));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const observer = new IntersectionObserver(([entry]) => {
      scene.classList.toggle("running", entry.isIntersecting);
      if (entry.isIntersecting) {
        scene.classList.add("entered");
        window.addEventListener("scroll", schedule, { passive: true });
        schedule();
      } else window.removeEventListener("scroll", schedule);
    });
    observer.observe(scene);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
    };
  }, [reduced, paused]);
  const valley = kind === "valley" || kind === "dusk";
  return (
    <div ref={ref} aria-hidden="true" className={"scenery " + kind}>
      {valley && <img className="hills" src={base + "valley.webp"} alt="" />}
      {kind === "night" && (
        <div className="lake">
          <img src={base + "lake.webp"} alt="" loading="lazy" />
          <div className="boat">
            <svg viewBox="0 0 60 64">
              <path fill="#ffefc4" d="M31 3L5 48L31 44Z" />
              <path fill="#e7af69" d="M34 12L53 47L34 44Z" />
              <path fill="#452f25" d="M2 50H57L48 57H12Z" />
              <path fill="none" stroke="#ffdfa7" d="M15 59H50M10 62H36" />
            </svg>
          </div>
          {Array.from({ length: 9 }, (_, i) => (
            <i
              key={i}
              className="glint"
              style={{
                left: 30 + ((i * 17) % 41) + "%",
                bottom: 4 + ((i * 7) % 15) + "%",
                animationDelay: -i * 0.62 + "s",
              }}
            />
          ))}
        </div>
      )}
      {kind === "flight" && (
        <svg className="airmail" viewBox="0 0 1200 200">
          <path
            d="M-20 122C162 240 309 -16 424 103S618 65 565 62S554 230 827 114Q1025 34 1224 120"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="5 10"
          />
          <g className="plane">
            <path
              d="M-39 -26L40 0L-44 25L-26 2Z"
              fill="#e59d59"
              stroke="#753a23"
              strokeWidth="1.4"
            />
            <path d="M-26 2L40 0L-15 12L-28 25Z" fill="#a54622" />
            <path
              d="M-39 -26L40 0L-26 2Z"
              fill="#ffefc1"
              stroke="#753a23"
              strokeWidth="1.4"
            />
          </g>
        </svg>
      )}
      {(valley || kind === "night") && (
        <div className="horizon">
          <i className="sun" />
        </div>
      )}
      {kind === "night" &&
        Array.from({ length: 21 }, (_, i) => (
          <i
            className="star"
            key={i}
            style={{
              left: ((i * 37) % 100) + "%",
              top: ((i * 17) % 80) + 5 + "%",
              animationDelay: -i * 0.42 + "s",
            }}
          />
        ))}
      {valley &&
        [0, 1, 2, 3, 4, 5].map((i) => (
          <img
            key={i}
            className={"tree t" + i}
            style={{ animationDelay: i * 0.105 + "s" }}
            src={base + "cypress.webp"}
            alt=""
          />
        ))}
      {(valley || kind === "meadow") &&
        [0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={"stem f" + i}>
            <img
              src={base + "poppies.webp"}
              alt=""
              style={{ animationDelay: -i * 1.55 + "s" }}
            />
          </span>
        ))}
      {(valley || kind === "flock") && (
        <div className="flock-wrap">
          <svg viewBox="0 0 120 60" className="swallows" fill="currentColor">
            {[
              [2, 24, 1],
              [45, 4, 0.74],
              [77, 32, 0.58],
            ].map(([x, y, k]) => (
              <g key={x} transform={`translate(${x},${y}) scale(${k})`}>
                <path
                  style={{ animationDelay: -x * 0.12 + "s" }}
                  d="M0 0Q12 0 17 8Q24 2 36 5Q23 6 16 13Q11 5 0 0"
                />
              </g>
            ))}
          </svg>
        </div>
      )}
    </div>
  );
}
