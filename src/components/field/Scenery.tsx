import { light } from "./light";
import { useState, useEffect, useRef } from "react";
import { useMovement } from "./movement";
import "./scenery.css";

function localHour() {
  const date = new Date();
  return date.getHours() + date.getMinutes() / 60;
}

export function Scenery({ scene }: { scene?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const moving = useMovement(el);
  const [hour, setHour] = useState(localHour);
  useEffect(() => {
    if (scene !== undefined) return;
    const sync = () => {
      if (!document.hidden) setHour(localHour());
    };
    sync();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    const id = moving ? window.setInterval(sync, 30000) : undefined;
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [scene, moving]);
  return (
    <div
      ref={el}
      aria-hidden="true"
      className={
        "fn-scene " +
        (moving ? "" : "fn-still ") +
        (scene === undefined ? "fn-sky" : "fn-print")
      }
    >
      {scene === undefined ? (
        <Sky h={hour} />
      ) : (
        <Picture key={scene} index={scene} />
      )}
    </div>
  );
}
function Sky({ h }: { h: number }) {
  const { i, j, f, k } = light(h),
    day = h >= 5.7 && h < 19.45;
  const t = day ? (h - 5.7) / 13.75 : ((h + 24 - 19.45) % 24) / 10.25;
  const elev = Math.sin(t * Math.PI),
    stars = Math.max(0, Math.min(1, Math.abs(h - 12.5) - 6));
  const dusk = Math.max(0, Math.min(1, Math.abs(h - 12.5) - 5));
  return (
    <div
      aria-hidden="true"
      className={"landscape phase" + k}
      style={
        {
          "--shade": 1 - dusk * 0.6,
          "--softness": dusk,
          "--star": stars,
        } as React.CSSProperties
      }
    >
      {[i, j].map((a, b) => (
        <div
          className="plate"
          key={a}
          style={{
            backgroundPosition: "center " + (a * 100) / 7 + "%",
            opacity: b ? f : 1,
          }}
        />
      ))}
      <i className="mist" />
      <div className="hearth">
        {[0, 1, 2].map((i) => (
          <span key={i} style={{ animationDelay: -i * 4 + "s" }} />
        ))}
      </div>
      <div className="beacon" />
      <svg className="visitor" viewBox="0 0 80 40">
        <g transform="translate(34 23)">
          <Butterfly />
        </g>
      </svg>
      <i
        className={"disc " + (day ? "solar" : "lunar")}
        style={{
          left: 19 + t * 67 + "%",
          top: 38 - 19 * elev + "%",
          opacity: Math.min(1, elev * 8),
          backgroundColor: day
            ? ["", "", "#fff4bc", "#ffb75f", "#fff8d7", "#ffde87", "#ffedac"][
                k
              ] || "#ffdf96"
            : "#fff4cb",
        }}
      />
      {Array.from({ length: 10 }, (_, i) => (
        <i
          key={i}
          className="spark"
          style={{
            left: 4 + ((i * 23) % 93) + "%",
            top: 5 + ((i * 17) % 31) + "%",
            animationDelay: -i * 2.32 + "s",
          }}
        />
      ))}
      <i className="comet" />
      <i className="tree" />
      <i className="tree t2" />
      <i className="flowers" />
      <i className="lamp" />
      <i className="lamp l2" />
      <i className="river" />
      <i className="river r2" />
      <div className="flock">
        {[0, 1, 2, 3].map((i) => (
          <svg key={i} viewBox="0 0 24 12">
            <path
              d="M1 3Q8 1 12 9Q16 1 23 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        ))}
      </div>
      {Array.from({ length: 7 }, (_, i) => (
        <i
          key={i}
          className="mote"
          style={{
            left: 7 + ((i * 31) % 88) + "%",
            bottom: 3 + ((i * 17) % 23) + "%",
            animationDelay: -i * 3.1 + "s",
          }}
        />
      ))}
    </div>
  );
}

function Butterfly() {
  return (
    <g className="flutter" stroke="#51321d" strokeWidth=".55">
      <path
        className="wing leftWing"
        fill="#f4ac33"
        d="M0 0Q-1-7-7-6Q-9-2-4 0Q-7 3-4 4Q-1 4 0 0"
      />
      <path
        className="wing rightWing"
        fill="#fcce6a"
        d="M0 0Q1-7 7-6Q9-2 4 0Q7 3 4 4Q1 4 0 0"
      />
      <path d="M-1-3L0-2V3M0-2L1-3" fill="none" />
    </g>
  );
}
function Windmill() {
  return (
    <g>
      <path d="M32 91L33 49L69 49L70 95L51 93Z" fill="#ebc187" />
      <path d="M33 52L54 53L44 70L39 92L32 91Z" fill="#b17d49" opacity=".65" />
      <path
        d="M32 54L48 28L71 54Z"
        fill="#b75c28"
        stroke="#7d4726"
        strokeWidth="1"
      />
      <path d="M32 54L48 28L41 54Z" fill="#883719" />
      <path
        d="M48 93V85a2.6 2.6 0 0 1 5.2 0V93M42 64v-5h3v5M58 64v-5h3v5"
        fill="#533525"
      />
      <path
        d="M38 56h29M44 70h4m9 3h9m-5 16h4M37 79h5"
        stroke="#a7743a"
        opacity=".6"
      />
      <path
        d="M31 90l2-2 2 2 1-3 2 3 3-2 3 3 4 1 6 1 3-1 4 2 4-2 3 1 4-1 3 4"
        fill="#a18a47"
        opacity=".8"
      />
      {[0, 1, 2].map((m) => (
        <path
          key={m}
          d={Array.from(
            { length: 111 },
            (_, j) =>
              "M" +
              (34 + ((j * 13 + m * 3) % 34)) +
              "." +
              (j % 8) +
              " " +
              (55 + ((j * 19 + Math.floor(j / 4) + m * 5) % 35)) +
              "h" +
              (j % 4 === 0 ? 1.45 : 0.6),
          ).join("")}
          stroke={["#764826", "#fff4b4", "#b67d4b"][m]}
          opacity=".41"
          strokeWidth=".67"
        />
      ))}
      <g transform="translate(54 48)">
        <g className="rotorBoost">
          <g className="rotor">
            {[0, 90, 180, 270].map((a) => (
              <g
                key={a}
                transform={"rotate(" + a + ")"}
                stroke="#764320"
                fill="none"
              >
                <path d="M0 0V-40" strokeWidth="1.35" />
                <path
                  d="M0-13H7V-40H0M3.5-13V-40M0-18H7M0-23H7M0-28H7M0-33H7M0-38H7"
                  fill="#fff0c24d"
                  strokeWidth=".68"
                />
              </g>
            ))}
            <circle r="2.4" fill="#452b19" />
          </g>
        </g>
      </g>
    </g>
  );
}
function Flourish({ index }: { index: number }) {
  const rings = (x: number, y: number, s = 1) => (
    <g transform={"translate(" + x + " " + y + ") scale(" + s + ")"}>
      {[0, 1, 2].map((i) => (
        <path
          key={i}
          className="sing"
          style={{ animationDelay: -i * 1.55 + "s" }}
          d="M5-4 Q10 0 5 4"
          stroke="#985523"
          fill="none"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      ))}
    </g>
  );
  const breeze = (
    <g
      className="breeze"
      stroke="#fff5ca"
      strokeLinecap="round"
      strokeWidth=".8"
      fill="none"
    >
      <path d="M6 43 Q32 30 52 39 T99 39 Q109 32 102 31 T100 35M23 46 Q36 41 54 45 T92 46" />
    </g>
  );
  return (
    <svg viewBox="0 0 178 132" fill="none" className="drawn" aria-hidden="true">
      <g className="lean">
        {index === 0 && (
          <g transform="translate(78 62)">
            <Butterfly />
          </g>
        )}
        {index === 1 && (
          <>
            {rings(103, 43)}
            <g
              className="note"
              stroke="#794523"
              strokeWidth="1.2"
              fill="#794523"
            >
              <path d="M111 39V31L115 33" fill="none" />
              <ellipse cx="109.5" cy="39" rx="1.6" ry="1" />
            </g>
          </>
        )}
        {index === 2 && (
          <g transform="translate(119 118)" stroke="#fff8d8">
            {[0, 1, 2].map((i) => (
              <ellipse
                key={i}
                className="wake"
                rx="27"
                ry="3.7"
                style={{ animationDelay: -i * 3.1 + "s" }}
              />
            ))}
          </g>
        )}
        {index === 3 && (
          <g
            stroke="#775636"
            strokeWidth="1"
            opacity=".7"
            strokeLinecap="round"
            transform="rotate(-5 69 100)"
          >
            <path
              className="inkline"
              d="M53 99q3-4 4 0t5-1t4 0l2-1q3-5 4-3t-2 4l11-1m-29 6q3 3 6-1l4 1 7-1m3 0q2 3 8-1"
            />
          </g>
        )}
        {index === 4 && (
          <g transform="translate(54 41)">
            <g className="balloon">
              <path d="M-3 6Q-12-5 0-7Q12-5 3 6Z" fill="#b8562f" />
              <path d="M0-7Q-4-4-1 6H1Q4-4 0-7" fill="#ffe4a3" />
              <path d="M-2.5 6l1 3h3l1-3" stroke="#784528" strokeWidth=".6" />
              <path d="M-2 9H2L1 12H-1Z" fill="#5b391e" />
            </g>
          </g>
        )}
        {index === 5 && (
          <g transform="translate(114 80)">
            <g className="featherfall">
              <path d="M0 0Q-4-3 0-13Q5-7 1-4L3-3L0 0" fill="#254555" />
              <path d="M0 3V-9" stroke="#fff0cf" strokeWidth=".7" />
            </g>
          </g>
        )}
        {index === 6 && (
          <g transform="translate(26 82)">
            <path
              className="ribbon"
              fill="#a93b27"
              stroke="#822c18"
              strokeWidth=".7"
              d="M0 0L7-1L8 24L4 21L1 25Z"
            />
            <path d="M-2 0l11-1" stroke="#683720" strokeWidth="1.3" />
          </g>
        )}
        {index === 7 && (
          <g transform="translate(86 91)">
            <path
              className="shineSeal"
              d="M-7 3Q-3 7 4 5M-5 -6Q1-10 6-5"
              stroke="#ffdda2"
              strokeWidth="1.15"
              strokeLinecap="round"
            />
            <path
              className="fourstar"
              fill="#fff7c9"
              d="M5-12Q5-6 11-6Q5-6 5 0Q5-6-1-6Q5-6 5-12"
            />
          </g>
        )}
        {index === 8 && (
          <g transform="translate(111 107)">
            <g className="bug">
              <ellipse
                rx="3.3"
                ry="2.5"
                fill="#c7311b"
                stroke="#6b3119"
                strokeWidth=".65"
              />
              <circle cx="3" cy="-.5" r="1.35" fill="#38251c" />
              <path
                d="M-3 0H2M0-1.5v1M-1 1v1"
                stroke="#331b15"
                strokeWidth=".75"
              />
            </g>
          </g>
        )}
        {index === 9 && (
          <>
            {rings(92, 49, 1.25)}
            {rings(51, 49, -1.25)}
            <g className="vocal">
              {[4, 10, 16, 9, 5].map((y, i) => (
                <rect
                  x={113 + i * 4}
                  y={49 - y / 2}
                  rx="1"
                  width="2"
                  height={y}
                  fill="#9a552c"
                  key={i}
                  style={{ animationDelay: -i * 0.26 + "s" }}
                />
              ))}
            </g>
          </>
        )}
        {index === 11 && (
          <g className="flyby">
            {[0, 1, 2].map((i) => (
              <path
                key={i}
                className="flywing"
                d={
                  "M" +
                  (70 + i * 11) +
                  " " +
                  (42 + (i % 2) * 6) +
                  "q3 0 4 3q1-3 4-3"
                }
                stroke="#39352b"
                strokeWidth=".95"
                style={{ animationDelay: -i * 0.53 + "s" }}
              />
            ))}
          </g>
        )}
      </g>
      {index === 10 && <Windmill />}
      {[0, 4, 8, 10, 11].includes(index) && breeze}
    </svg>
  );
}
function Picture({ index, large = false }: { index: number; large?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  function point(e: React.PointerEvent) {
    const el = panel.current;
    if (!el || el.closest(".fn-still")) return;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    el.style.setProperty("--px", x * 100 + "%");
    el.style.setProperty("--py", y * 100 + "%");
    el.style.setProperty("--ox", (x - 0.5) * 3 + "px");
    el.style.setProperty("--oy", (y - 0.5) * 2 + "px");
  }
  return (
    <div
      className={"motif pic" + index + (large ? " large" : "")}
      ref={panel}
      aria-hidden="true"
      onPointerEnter={point}
      onPointerMove={point}
      style={
        {
          "--xp": (index % 3) * 50 + "%",
          "--yp": (Math.floor(index / 3) * 100) / 3 + "%",
        } as React.CSSProperties
      }
    >
      {index === 10 && <div className="wall" />}
      <div className="sunbeam" />
      <i />
      <b />
      <span />
      <Flourish index={index} />
      <div className="pool" />
    </div>
  );
}
