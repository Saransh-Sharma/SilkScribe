import { Botijo } from "botijo-site/react";
import { createContext, useContext, useEffect, useRef } from "react";
import { AudioLines } from "lucide-react";
export const Still = createContext(false);
const faces = {
  Mira: ["flower", "#ff9668"],
  Sam: ["clover", "#a7ce79"],
  Dev: ["squircle", "#83b8f3"],
  You: ["star", "#ffcd59"],
} as const;
export function Face({
  name = "You",
  size = 48,
  speaking = false,
}: {
  name?: string;
  size?: number;
  speaking?: boolean;
}) {
  const still = useContext(Still);
  const [shape, color] = faces[name as keyof typeof faces] || faces.You;
  const ref = useRef<any>(null);
  useEffect(() => {
    if (!still && speaking) ref.current?.play("nod");
  }, [speaking, still]);
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        flexShrink: 0,
      }}
      aria-hidden="true"
    >
      <Botijo
        ref={ref}
        name={name}
        size={size}
        shape={shape}
        color={color}
        finish={name === "Dev" ? "gloss" : "plush"}
        state={speaking ? "speaking" : "idle"}
        animate={!still}
        interactive={!still && size > 48}
        follow={!still && size > 48}
      />
    </span>
  );
}
export function Brand() {
  return (
    <span className="brand">
      <AudioLines size={19} strokeWidth={2.35} /> SilkScribe
    </span>
  );
}
export function Bars({
  count = 42,
  active = false,
}: {
  count?: number;
  active?: boolean;
}) {
  return (
    <span className={"bars" + (active ? " moving" : "")} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <i
          key={i}
          style={{
            height:
              Math.round(
                8 +
                  87 * Math.pow(Math.sin(i * 0.34) * Math.cos(i * 0.79), 2) +
                  5 * Math.sin(i * 7),
              ) + "%",
            animationDelay: -i * 0.077 + "s",
          }}
        />
      ))}
    </span>
  );
}
export const clock = (secs: number) =>
  [Math.floor(secs / 60), secs % 60]
    .map((t) => String(t).padStart(2, "0"))
    .join(":");
