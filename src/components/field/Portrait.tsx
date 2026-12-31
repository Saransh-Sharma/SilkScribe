import {
  Botijo,
  type BotijoElement,
  type BotijoProps,
  type State,
  type Gesture,
} from "botijo-site/react";
import { useRef, useEffect, memo } from "react";
import { useTranslation } from "react-i18next";
import { useSettingsStore } from "@/stores/settingsStore";
import type { FieldProfile } from "@/bindings";
import { RotateCcw } from "lucide-react";
import { useMovement } from "./movement";

const shapes = [
  "star",
  "bear",
  "cloud",
  "bunny",
  "heart",
  "pebble",
  "cat",
  "ghost",
] as const;
const colors = [
  "#ffcd59",
  "#baa0ff",
  "#fa93aa",
  "#58c6ae",
  "#efa459",
  "#8acded",
  "#d1dc72",
  "#f37564",
];
const names = [
  "Butter",
  "Lilac",
  "Rose",
  "Jade",
  "Honey",
  "Sky",
  "Pear",
  "Coral",
];
const initial: FieldProfile = {
  version: 1,
  shape: "star",
  color: colors[0],
  finish: "plush",
  paused: false,
};
const guests = [
  "flower",
  "squircle",
  "clover",
  "drop",
  "cloud",
  "cat",
  "heart",
  "egg",
] as const;
const tones = [
  "#ff9668",
  "#83b8f3",
  "#a7ce79",
  "#d2a6f3",
  "#ef8baa",
  "#68c3bc",
  "#fab458",
  "#9ba5ef",
];
function guest(id: string) {
  let n = 17;
  for (const c of id) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  return {
    shape: guests[n % 8],
    color: tones[(n + (n >>> 5)) % 8],
    finish: n % 2 ? "gloss" : "plush",
  } as const;
}

interface Props {
  identity: string;
  mine?: boolean;
  size?: number;
  speaking?: boolean;
  pose?: State;
  reaction?: { gesture: Gesture; dance?: boolean };
  interactive?: boolean;
  label?: string;
  onClick?: () => void;
  preview?: number;
}
export const Portrait = memo(function Portrait({
  identity,
  mine = false,
  size = 30,
  speaking = false,
  pose = "idle",
  reaction,
  interactive = false,
  label,
  onClick,
  preview,
}: Props) {
  const profile =
    useSettingsStore((s) => (mine ? s.settings?.field_profile : undefined)) ??
    initial;
  const current = mine
    ? profile
    : preview === undefined
      ? guest(identity)
      : {
          shape: guests[preview % 8],
          color: tones[preview % 8],
          finish: preview % 2 ? "gloss" : "plush",
        };
  const host = useRef<HTMLSpanElement>(null);
  const face = useRef<BotijoElement>(null);
  const moving = useMovement(host, size >= 40 || speaking);
  const large = moving && size >= 42;
  const lastReaction = useRef<Props["reaction"]>();
  useEffect(() => {
    if (!moving || !reaction || reaction === lastReaction.current) return;
    lastReaction.current = reaction;
    face.current?.play(reaction.gesture);
    if (!reaction.dance) return;
    const sequence: Gesture[] = ["wiggle", "spin", "hop", "bow"];
    const timers = sequence.map((step, index) =>
      window.setTimeout(
        () => face.current?.play(step),
        [830, 1560, 2380, 3050][index],
      ),
    );
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [reaction, moving]);
  const content = (
    <span
      className="fn-face"
      aria-hidden="true"
      data-self={mine || undefined}
      data-look={[current.shape, current.color, current.finish].join("/")}
      ref={host}
      style={{ width: size, height: size }}
    >
      <Botijo
        ref={face}
        name={mine ? "self" : identity}
        size={size}
        shape={current.shape as BotijoProps["shape"]}
        color={current.color as BotijoProps["color"]}
        finish={current.finish as BotijoProps["finish"]}
        state={speaking ? "speaking" : pose}
        animate={moving}
        follow={large}
        interactive={large}
      />
    </span>
  );
  return interactive ? (
    <button
      className="fn-react"
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        if (moving)
          face.current?.play(
            current.finish === "gloss" ? "spin" : mine ? "wink" : "nod",
          );
        onClick?.();
      }}
    >
      {content}
    </button>
  ) : (
    content
  );
});

export function ProfileEditor() {
  const { t } = useTranslation();
  const profile = useSettingsStore((s) => s.settings?.field_profile) ?? initial;
  const change = useSettingsStore((s) => s.updateSetting);
  const edit = (patch: Partial<FieldProfile>) =>
    void change("field_profile", { ...profile, ...patch });
  return (
    <section className="fn-editor" aria-label={t("field.avatar")}>
      <div className="fn-preview">
        <Portrait
          identity="self"
          mine
          interactive
          size={100}
          label={t("field.avatar")}
        />
        <button
          type="button"
          className="ws-text-button"
          onClick={() => edit({ ...initial, paused: profile.paused })}
        >
          <RotateCcw size={13} />
          {t("field.reset")}
        </button>
      </div>
      <div className="fn-options">
        <h3>{t("field.avatar")}</h3>
        <div>
          {shapes.map((shape) => (
            <button
              key={shape}
              type="button"
              aria-pressed={profile.shape === shape}
              title={t("field." + shape)}
              aria-label={t("field." + shape)}
              onClick={() => edit({ shape })}
            >
              <Botijo
                name="self"
                shape={shape}
                color={profile.color as BotijoProps["color"]}
                finish={profile.finish === "gloss" ? "gloss" : "plush"}
                size={30}
                animate={false}
              />
            </button>
          ))}
        </div>
        <div>
          {colors.map((color, i) => (
            <button
              key={color}
              type="button"
              aria-label={t("field." + names[i])}
              title={t("field." + names[i])}
              aria-pressed={profile.color === color}
              onClick={() => edit({ color })}
            >
              <span style={{ background: color }} />
            </button>
          ))}
        </div>
        <div>
          {["plush", "gloss"].map((finish) => (
            <button
              className="fn-finish"
              type="button"
              key={finish}
              aria-pressed={profile.finish === finish}
              onClick={() => edit({ finish })}
            >
              {t("field." + finish)}
            </button>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={profile.paused}
            onChange={(e) => edit({ paused: e.target.checked })}
          />
          {t("field.pause")}
        </label>
      </div>
    </section>
  );
}
