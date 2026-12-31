import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  Botijo,
  type State,
  type BotijoElement,
  type Gesture,
} from "botijo-site/react";
import { Pause, Play } from "lucide-react";
import { passages } from "./content";

const portraits = {
  Guide: { shape: "star", color: "#ffcd59" },
  Mira: { shape: "flower", color: "#ff9969" },
  Dev: { shape: "squircle", color: "#87b6ef" },
  Sam: { shape: "clover", color: "#a9ce7b" },
} as const;

export const Motion = createContext({
  paused: false,
  toggle: () => {},
  reduced: false,
});
export function useMotionSettings() {
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return { paused, toggle: () => setPaused((p) => !p), reduced };
}
export function MotionControl() {
  const { paused, toggle, reduced } = useContext(Motion);
  if (reduced) return null;
  const label = paused ? "Resume animations" : "Pause animations";
  return (
    <button
      type="button"
      className="motion-switch"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      {paused ? <Play size={15} /> : <Pause size={15} />}
    </button>
  );
}
export function Face({
  name,
  size = 36,
  state = "idle",
  gesture,
  watch,
}: {
  name: string;
  size?: number;
  state?: State;
  gesture?: Gesture;
  watch?: string;
}) {
  const { paused, reduced } = useContext(Motion);
  const ref = useRef<BotijoElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    let inside = false;
    const sync = () => setVisible(inside && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      inside = entry.isIntersecting;
      sync();
    });
    observer.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const moving = visible && !paused && !reduced;
  // After a listener acknowledges the speaker, return to pointer tracking.
  useEffect(() => {
    const face = ref.current!;
    if (!moving || !watch || watch === name) return;
    const target = face
      .closest(".cast-row, .translation")
      ?.querySelector('[data-person="' + watch + '"]');
    if (!target) return;
    face.lookAt(target);
    const reaction: Gesture =
      name === "Dev"
        ? "doubletake"
        : name === "Sam"
          ? "nod"
          : watch === "Sam"
            ? "cheer"
            : "nod";
    const respond = window.setTimeout(
      () => face.play(reaction),
      name === "Sam" ? 820 : 490,
    );
    const release = window.setTimeout(() => face.lookAt(null), 1850);
    return () => {
      clearTimeout(respond);
      clearTimeout(release);
      face.lookAt(null);
    };
  }, [watch, moving, name]);
  const finish = size >= 54 && name !== "Dev" ? "plush" : "gloss";
  useEffect(() => {
    const face = ref.current!;
    const trigger = face.closest("button");
    if (!moving || !gesture || !trigger) return;
    // A native click also covers keyboard activation, taps and the speaker label.
    const respond = () => face.play(gesture);
    trigger.addEventListener("click", respond);
    return () => trigger.removeEventListener("click", respond);
  }, [gesture, moving]);
  return (
    <Botijo
      ref={ref}
      className="face"
      data-person={name}
      data-pose={state}
      data-moving={moving}
      name={name}
      {...portraits[name as keyof typeof portraits]}
      size={size}
      state={state}
      finish={finish}
      data-finish={finish}
      follow={moving}
      interactive={moving && !!gesture}
      animate={moving}
      speed={size < 40 ? 0.74 : 1}
    />
  );
}
export function Cast({ size = 32 }: { size?: number }) {
  return (
    <span className="cast" aria-label="Mira, Dev and Sam" role="img">
      {passages.map((p) => (
        <Face key={p.who} name={p.who} size={size} />
      ))}
    </span>
  );
}
