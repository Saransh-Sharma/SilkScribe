import { useState, useRef, useLayoutEffect, useEffect } from "react";
import {
  Square,
  House,
  Mic,
  Feather,
  Library,
  PanelLeft,
  Settings2,
  AudioLines,
  BookOpen,
  FileAudio,
  CalendarDays,
  Users,
  SquarePen,
  ClipboardCheck,
  Clock3,
  ChevronRight,
  PanelLeftClose,
} from "lucide-react";
import {
  type Context,
  type ID,
  type Step,
  type State,
  type Route,
  read,
  save,
  start,
} from "./model";
import { Still, clock } from "./Common";
import { Welcome } from "./Welcome";
import { Voice } from "./Voice";
import { Review } from "./Review";
import {
  Conditions,
  currentMoment,
  Interruptions,
  useCapture,
} from "./Meeting";
import { Panes } from "./Panes";
import "./frame.css";
const homes = {
  A1: "Home",
  A2: "Commands",
  A3: "With Pip",
  B1: "Daybook",
  B2: "People",
  B3: "Desk",
  C1: "Assistant",
  C2: "Timeline",
  C3: "Inbox",
};
function Navigation({ ctx }: { ctx: Context }) {
  const { s, id, go, set } = ctx;
  const nav = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(false);
  useLayoutEffect(() => {
    if (id !== "A1" || !nav.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setRoom(entry.contentRect.width >= 1100),
    );
    observer.observe(nav.current.parentElement!);
    return () => observer.disconnect();
  }, [id]);
  const fixed = id === "A1" && room;
  const pinned = fixed && (s.navPinned ?? !!s.returning);
  const expanded = pinned || s.sidebar;
  const links: [Route, string, typeof Mic][] = [
    [
      "home",
      homes[id],
      {
        B1: CalendarDays,
        B2: Users,
        B3: SquarePen,
        C2: Clock3,
        C3: ClipboardCheck,
      }[id as "B1"] || House,
    ],
    ["note", s.capture === "idle" ? "Meeting" : "Recording", Mic],
    ["setup", "Voice typing", AudioLines],
    ["dictate", "Dictate", Feather],
    ["library", "Library", Library],
    ["import", "Import", FileAudio],
    ["sample", "Sample", BookOpen],
    ["settings", "Settings", Settings2],
  ];
  const order: Partial<Record<ID, number[]>> = {
    B1: [0, 1, 4, 5, 3, 2, 6, 7],
    B2: [0, 4, 1, 5, 2, 3, 6, 7],
    B3: [0, 1, 3, 4, 5, 2, 6, 7],
    C1: [0, 3, 1, 4, 2, 5, 6, 7],
    C2: [0, 3, 1, 5, 4, 2, 6, 7],
    C3: [0, 4, 1, 3, 5, 2, 6, 7],
  };
  return (
    <nav
      className="proto-nav"
      aria-label="Notebook"
      ref={nav}
      data-pinned={pinned}
      onKeyDown={(e) => {
        if (pinned && e.key === "Escape") set({ navPinned: false });
      }}
    >
      <button
        className="nav-button"
        aria-label={expanded ? "Collapse navigation" : "Expand navigation"}
        aria-expanded={expanded}
        onClick={() =>
          fixed
            ? set({ navPinned: !expanded, sidebar: false })
            : set({ sidebar: !s.sidebar })
        }
      >
        {expanded ? <PanelLeftClose size={18} /> : <PanelLeft size={18} />}
        <span>SilkScribe</span>
      </button>
      {(order[id]?.map((i) => links[i]) || links).map(([route, name, Icon]) => (
        <button
          key={route}
          aria-label={name}
          title={name}
          className="nav-button"
          onClick={() => {
            go(route);
            set({ sidebar: false });
          }}
          aria-current={
            s.route === route ||
            (id === "A1" &&
              ((route === "library" && s.route === "review") ||
                (route === "note" && s.route === "call")))
              ? "page"
              : undefined
          }
        >
          <Icon size={18} />
          <span>{name}</span>
        </button>
      ))}
    </nav>
  );
}
function initialFor(id: ID, step: Step): State {
  const initial = start(step);
  if (id !== "A1") return initial;
  if (
    [
      "welcome",
      "site",
      "note",
      "setup",
      "sample",
      "practice",
      "postcard",
      "import",
    ].includes(step)
  ) {
    return {
      ...initial,
      personal: true,
      calendar: false,
      system: false,
      meetingDone: false,
      source: "mic",
      title: "",
      note: "",
    };
  }
  return { ...initial, returning: true };
}
export function Simulation({
  id,
  step,
  quiet,
  dark,
  resume,
  persist,
  report,
}: {
  id: ID;
  step: Step;
  quiet: boolean;
  dark: boolean;
  resume?: State | null;
  persist?: boolean;
  report?: (m: Step) => void;
}) {
  const [snap, put] = useState<State>(() =>
    resume
      ? {
          ...start(step),
          ...resume,
          gated: false,
          ...(resume.capture !== "idle"
            ? {
                capture: "idle" as const,
                job: resume.time > 0 ? ("pending" as const) : ("none" as const),
                reason: resume.time > 0 ? "Interrupted session" : "",
                audio: resume.time > 0,
                route: "note" as const,
                fault: "none" as const,
              }
            : {}),
        }
      : initialFor(id, step),
  );
  const viewport = useRef<HTMLDivElement>(null);
  const [hidden, hide] = useState(document.hidden);
  const [os, reduce] = useState(
    matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const s: State = { ...snap, dark, quiet: os || quiet || hidden };
  const set = (patch: Partial<State>) => put((prev) => ({ ...prev, ...patch }));
  const go = (route: Route) =>
    put((prev) => ({
      ...prev,
      notice: "",
      route,
      from: prev.route,
      sidebar: false,
      ...(id === "A1" && route === "note" && prev.savedVoice?.note
        ? { inlineVoice: true }
        : {}),
      ...(route !== "dictate" && route !== "setup" ? { gated: false } : {}),
    }));
  const ctx = { id, s, set, go };
  useCapture(ctx);
  const moment = currentMoment(s);
  useLayoutEffect(() => report?.(moment), [moment, report]);
  useEffect(() => {
    let q = matchMedia("(prefers-reduced-motion: reduce)"),
      a = () => reduce(q.matches),
      b = () => hide(document.hidden);
    q.addEventListener("change", a);
    document.addEventListener("visibilitychange", b);
    return () => {
      q.removeEventListener("change", a);
      document.removeEventListener("visibilitychange", b);
    };
  }, []);
  useEffect(() => {
    if (!persist) return;
    const visits = read<ID[]>("visits", []);
    if (!visits.includes(id)) save("visits", [...visits, id]);
  }, [id, persist]);
  useEffect(() => {
    if (persist) save("session." + id, snap);
  }, [snap, id, persist]);
  const prev = useRef(s.route);
  useLayoutEffect(() => {
    if (prev.current !== s.route) {
      viewport.current?.scrollTo(0, 0);
      viewport.current?.focus({ preventScroll: true });
      if (
        id === "A1" &&
        s.route === "note" &&
        (prev.current === "welcome" ||
          prev.current === "sample" ||
          prev.current === "home") &&
        !s.showSetup &&
        !s.audio &&
        s.capture === "idle"
      ) {
        const note = viewport.current?.querySelector<HTMLTextAreaElement>(
          'textarea[aria-label="Private meeting note"]',
        );
        if (note) {
          const pos = s.noteCaret ?? note.value.length;
          note.focus({ preventScroll: true });
          note.setSelectionRange(pos, s.noteEnd ?? pos);
        }
      }
      prev.current = s.route;
    }
  }, [s.route]);
  const tracking =
    s.capture !== "idle" && s.route !== "note" && s.route !== "call";
  const bare = ["welcome", "site", "sample"].includes(s.route);
  const rail = ["A1", "B2", "B3", "C3"].includes(id);
  return (
    <Still.Provider value={s.quiet}>
      <div
        className={
          "sim " +
          (bare ? "bare" : rail ? "rail" : "strip") +
          (s.sidebar ? " opened" : "")
        }
        data-tracking={tracking}
        data-id={id}
        data-dark={s.dark}
        data-quiet={s.quiet}
        data-route={s.route}
        onKeyDown={(e) => {
          if (e.key === "Escape" && s.sidebar) set({ sidebar: false });
          if (
            id === "A2" &&
            (e.ctrlKey || e.metaKey) &&
            e.key.toLowerCase() === "k"
          ) {
            e.preventDefault();
            go("home");
            requestAnimationFrame(() =>
              viewport.current
                ?.querySelector<HTMLInputElement>(".command-box input")
                ?.focus(),
            );
          }
        }}
      >
        {persist && <Conditions ctx={ctx} />}
        {!bare && <Navigation ctx={ctx} />}
        <div tabIndex={-1} ref={viewport} className="stage">
          <Interruptions ctx={ctx} />
          {s.route === "welcome" ? (
            <Welcome ctx={ctx} />
          ) : ["setup", "dictate"].includes(s.route) ? (
            <Voice ctx={ctx} />
          ) : ["review", "library", "import"].includes(s.route) ? (
            <Review ctx={ctx} />
          ) : (
            <Panes ctx={ctx} />
          )}
        </div>
        {tracking && (
          <div className="track-dock">
            <button
              className="tracking"
              aria-label="Return to meeting"
              onClick={() => go("note")}
            >
              <i />
              {s.gated
                ? "Meeting mic excluded"
                : s.capture === "paused"
                  ? "Paused"
                  : s.capture === "recording"
                    ? "Recording"
                    : s.capture === "error"
                      ? "Check audio"
                      : s.capture === "saving"
                        ? "Saving"
                        : "Waiting"}{" "}
              · {clock(s.time)} <ChevronRight size={15} />
            </button>
            <small>
              {s.source === "both"
                ? s.gated
                  ? "Computer audio only"
                  : "Mic + computer"
                : s.gated
                  ? "Mic excluded"
                  : "Mic only"}
            </small>
            {["recording", "paused"].includes(s.capture) && (
              <button
                className="track-end"
                onClick={() => {
                  set({ capture: "saving", finish: "transcribe" });
                  go("note");
                }}
              >
                <Square size={11} fill="currentColor" /> Stop
              </button>
            )}
          </div>
        )}
      </div>
    </Still.Provider>
  );
}
