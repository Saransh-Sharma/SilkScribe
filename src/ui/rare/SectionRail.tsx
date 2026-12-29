/* Adapted for SilkScribe from Rare UI · Copyright (c) 2026 Swami Malode. See LICENSE. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import "./SectionRail.css";
type Props = {
  items: { id: string; title: string }[];
  label: string;
  scrollParent?: string;
  children?: ReactNode;
  offset?: number;
};
export function SectionRail({
  items,
  label,
  scrollParent,
  children,
  offset = 64,
}: Props) {
  const nav = useRef<HTMLElement>(null);
  const [active, setActive] = useState("");
  // Stable even if a parent supplies fresh heading objects on every keystroke.
  const ids = JSON.stringify(items.map((item) => item.id));
  useEffect(() => {
    const root = nav.current;
    if (!root) return;
    const targets = (JSON.parse(ids) as string[])
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => !!el);
    const container = scrollParent
      ? root.closest<HTMLElement>(scrollParent)
      : null;
    const scroller = container ?? window;
    let frame = 0,
      last = "",
      progress = -1;
    const update = () => {
      frame = 0;
      const el = container ?? document.documentElement;
      const top = container?.getBoundingClientRect().top ?? 0;
      const range = el.scrollHeight - el.clientHeight;
      const value =
        range <= 0 ? 0 : Math.max(0, Math.min(1, el.scrollTop / range));
      if (progress !== value) {
        root.style.setProperty("--ss-read-progress", String(value));
        progress = value;
      }
      let id = targets[0]?.id ?? "";
      for (const target of targets) {
        if (target.getBoundingClientRect().top > top + offset && value < 0.999)
          break;
        id = target.id;
      }
      if (id !== last) {
        last = id;
        setActive(id);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(container ?? document.body);
    targets.forEach((node) => observer.observe(node));
    scroller.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    update();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [ids, scrollParent, offset]);
  return (
    <nav className="ss-section-rail" ref={nav} aria-label={label}>
      {items.map((item) => (
        <a
          href={"#" + item.id}
          key={item.id}
          aria-current={item.id === active ? "location" : undefined}
          onClick={
            scrollParent
              ? (e) => {
                  const target = document.getElementById(item.id);
                  if (!target) return;
                  e.preventDefault();
                  target.scrollIntoView({ block: "start" });
                  target.focus({ preventScroll: true });
                  setActive(item.id);
                }
              : undefined
          }
        >
          {item.title}
        </a>
      ))}
      {children}
    </nav>
  );
}
