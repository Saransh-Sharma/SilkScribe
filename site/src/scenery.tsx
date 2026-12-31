import { useEffect, useRef, useContext } from "react";
import { Motion } from "./cast";

// Reuse four folds across the dotted flight, the open notebook and the lake.
// Coordinates are local to a 90 × 70 sheet centered on its path.
const folds = {
  plane: [
    [-39, -26, 40, 0, -26, 2],
    [-26, 2, 40, 0, -15, 12],
    [-44, 25, -26, 2, 40, 0],
    [-28, 25, -26, 2, -15, 12],
  ],
  book: [
    [-39, -25, 0, -18, -39, 21],
    [0, -18, 0, 28, -39, 21],
    [0, -18, 37, -25, 0, 28],
    [37, -25, 37, 21, 0, 28],
  ],
  boat: [
    [-1, -32, -1, 13, -30, 15],
    [3, -22, 29, 15, 3, 13],
    [-36, 18, 36, 18, -21, 29],
    [36, 18, 21, 29, -21, 29],
  ],
  letter: [
    [-35, -20, 35, -20, 0, 6],
    [-35, -20, 0, 6, -35, 25],
    [-35, 25, 0, 6, 35, 25],
    [35, -20, 35, 25, 0, 6],
  ],
};
function Paper({ shape }: { shape: keyof typeof folds }) {
  return (
    <g
      className="paper-fold"
      stroke="#844523"
      strokeWidth="1"
      strokeLinejoin="round"
    >
      {folds[shape].map((face, i) => (
        <polygon
          key={i}
          points={face.join(" ")}
          fill={["#fff3c8", "#ffc376", "#ed9f54", "#ffd695"][i]}
        />
      ))}
    </g>
  );
}
export function foldSheet(
  sheet: Element,
  from: keyof typeof folds,
  to: keyof typeof folds,
  t: number,
) {
  const amount = Math.min(1, Math.max(0, t));
  const progress = amount * amount * (3 - 2 * amount);
  Array.from(sheet.children).forEach((face, i) =>
    face.setAttribute(
      "points",
      folds[from][i]
        .map((v, j) => (v + (folds[to][i][j] - v) * progress).toFixed(1))
        .join(" "),
    ),
  );
}

// One observer per scene. The breeze starts only while the illustration is visible.
export function Scenery({
  kind = "valley",
  base = "./",
  evening = false,
}: {
  kind?: "valley" | "meadow" | "dusk" | "night" | "flock" | "flight";
  base?: string;
  evening?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { paused, reduced } = useContext(Motion);
  useEffect(() => {
    const scene = ref.current!;
    if (reduced || paused) return;
    let frame = 0;
    const paper = scene.querySelector(".boat .paper-fold");
    const draw = () => {
      frame = 0;
      const rect = scene.getBoundingClientRect();
      // Normalize to the visible part of the page, independent of wheel speed.
      const progress = Math.max(
        0,
        Math.min(1, (innerHeight - rect.top) / (innerHeight + rect.height)),
      );
      scene.style.setProperty("--travel", progress.toFixed(4));
      if (paper) {
        const crossing = 1 - rect.bottom / innerHeight;
        if (crossing < 0.48)
          foldSheet(paper, "plane", "boat", (crossing + 0.025) / 0.24);
        else foldSheet(paper, "boat", "letter", (crossing - 0.56) / 0.25);
        scene.style.setProperty(
          "--crossing",
          String(Math.max(0, Math.min(1, crossing))),
        );
      }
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
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule);
    };
  }, [reduced, paused]);
  const valley = kind === "valley" || kind === "dusk";
  return (
    <div ref={ref} aria-hidden="true" className={"scenery " + kind}>
      {kind === "valley" && (
        <>
          <img
            className="hills"
            src={base + "a1-valley.webp"}
            alt=""
            width="1774"
            height="887"
          />
          {evening && (
            <img
              className="hills afterglow"
              src={base + "a1-dusk.webp"}
              alt=""
              width="1774"
              height="887"
            />
          )}
        </>
      )}
      {kind === "dusk" && (
        <img
          className="hills"
          src={base + "valley.webp"}
          alt=""
          loading="lazy"
        />
      )}
      {kind === "dusk" && (
        <div className="lamps">
          {[
            [12.83, 42.24],
            [14.69, 42.24],
            [11.5, 49.3],
            [12.9, 49.3],
            [14.69, 49.3],
            [17.58, 52.3],
            [19.53, 52.3],
          ].map(([left, top], i) => (
            <i
              key={i}
              style={{
                left: left + "%",
                top: top + "%",
                animationDelay: 1.3 + i * 0.32 + "s",
              }}
            />
          ))}
        </div>
      )}
      {valley &&
        Array.from({ length: 16 }, (_, i) => (
          <i
            className="mote"
            key={i}
            style={{
              left: ((i * 37) % 96) + "%",
              bottom: 7 + ((i * 7) % 39) + "%",
              animationDelay: -i * 1.7 + "s",
              animationDuration: 7 + (i % 5) + "s",
            }}
          />
        ))}
      {kind === "night" && (
        <div className="lake">
          <img src={base + "lake.webp"} alt="" loading="lazy" />
          <div className="boat">
            <svg viewBox="-45 -35 90 70">
              <Paper shape="boat" />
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
            <Paper shape="plane" />
          </g>
        </svg>
      )}
      {(kind === "dusk" || kind === "night") && (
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
      {kind === "dusk" &&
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
        (kind === "valley" ? [0, 3] : [0, 1, 2, 3, 4, 5]).map((i) => (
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
