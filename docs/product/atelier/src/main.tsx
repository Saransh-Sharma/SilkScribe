import React, { useEffect, useState, useRef, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronDown,
  ChevronRight,
  Heart,
  ArrowUpRight,
  Columns2,
  Moon,
  Sun,
  RotateCcw,
  ArrowLeft,
  Play,
  Link2,
  Link2Off,
  Expand,
  Pause,
  Download,
  BookOpen,
  Ellipsis,
} from "lucide-react";
import {
  ids,
  concepts,
  start,
  read,
  save,
  stages,
  type ID,
  type Step,
  type State,
} from "./model";
import { Still } from "./Common";
import "./base.css";
import "./gallery.css";
import { Welcome } from "./Welcome";
import { Simulation } from "./Simulation";
import "./field-notes.css";
const label = (id: ID) => concepts[id][0];
type Mark = { id: ID; step: Step; note: string; decision?: string };
type Choice = ID | "Original" | "Previous";
const base: Record<Step, string> = {
  welcome: "welcome",
  prepared: "note",
  saved: "saved",
  call: "orb-recording",
  postcard: "postcard",
  home: "home",
  site: "site-desktop",
  setup: "setup",
  practice: "practice",
  dictate: "fn-inserted",
  recording: "record",
  repair: "silence",
  note: "note",
  review: "transcript",
  library: "library",
  sample: "demo",
  settings: "settings",
  import: "import",
};
function useLocation() {
  const [hash, set] = useState(location.hash);
  useEffect(() => {
    const f = () => {
      set(location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return hash.replace(/^#\/?/, "").split("/");
}
function Stored<T>(key: string, def: T) {
  const [v, set] = useState(() => read(key, def));
  return [
    v,
    (next: T) => {
      set(next);
      save(key, next);
    },
  ] as const;
}
const options = Object.entries(stages).map(([value, label]) => (
  <option key={value} value={value}>
    {label}
  </option>
));
function Pick({
  step,
  change,
  name = "Preview stage",
}: {
  step: Step;
  change: (s: Step) => void;
  name?: string;
}) {
  return (
    <label className="pick">
      <select
        aria-label={name}
        value={step}
        onChange={(e) => change(e.target.value as Step)}
      >
        {options}
      </select>
      <ChevronDown size={15} />
    </label>
  );
}
function Concept({
  value,
  change,
  original = false,
  other,
}: {
  value: Choice;
  change: (v: Choice) => void;
  original?: boolean;
  other?: Choice;
}) {
  return (
    <label className="pick pick-concept">
      <select
        aria-label="Design direction"
        value={value}
        onChange={(e) => change(e.target.value as Choice)}
      >
        {original && (
          <option value="Original" disabled={other === "Original"}>
            Current · 1.3.8
          </option>
        )}
        {original && (
          <option value="Previous" disabled={other === "Previous"}>
            A1 · First edition
          </option>
        )}
        {ids.map((id) => (
          <option key={id} value={id} disabled={id === other}>
            {id} · {id === "A1" && original ? "Refined" : label(id)}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </label>
  );
}
function Top({
  active,
  count,
  compare,
}: {
  active: string;
  count: number;
  compare: string;
}) {
  return (
    <header className="g-top">
      <a className="g-logo" href="#/">
        <img src="./art/silkscribe.svg" width="32" height="32" />
        SilkScribe <span> / &nbsp; Design review</span>
      </a>
      <nav>
        {[
          ["", "Gallery", "#/"],
          ["compare", "Compare", compare],
          [
            "favorites",
            "Shortlist" + (count ? " · " + count : ""),
            "#/favorites",
          ],
          ["audit", "Audit", "audit.html"],
          ["verdict", "Recommendation", "recommendation.html"],
        ].map(([key, word, url]) => (
          <a
            key={key}
            aria-current={active === key ? "page" : undefined}
            href={url}
          >
            {word}
            {url.endsWith("html") && <ArrowUpRight size={13} />}
          </a>
        ))}
      </nav>
    </header>
  );
}
function Stamp({
  selected,
  toggle,
}: {
  selected: boolean;
  toggle: () => void;
}) {
  return (
    <button
      className="g-heart"
      aria-label={selected ? "Remove from shortlist" : "Save to shortlist"}
      aria-pressed={selected}
      title={selected ? "Remove from shortlist" : "Save this moment"}
      onClick={toggle}
    >
      <Heart size={18} fill={selected ? "currentColor" : "none"} />
    </button>
  );
}
function Thumb({ id, step, dark }: { id: ID; step: Step; dark: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, size] = useState(382);
  useLayoutEffect(() => {
    let el = ref.current!;
    el.setAttribute("inert", "");
    let ro = new ResizeObserver(([x]) => size(x.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="g-framed" aria-hidden="true">
      {step === "welcome" ? (
        <div
          className="sim"
          data-dark={dark}
          data-quiet="true"
          data-id={id}
          style={{
            width: 1000,
            height: 665,
            transform: "scale(" + width / 1000 + ")",
          }}
        >
          <Still.Provider value={true}>
            <div className="stage">
              <Welcome
                ctx={{
                  s:
                    id === "A1"
                      ? { ...start("welcome"), personal: true, title: "" }
                      : start("welcome"),
                  id,
                  set: () => {},
                  go: () => {},
                }}
              />
            </div>
          </Still.Provider>
        </div>
      ) : (
        <img
          alt=""
          loading="lazy"
          src={"previews/" + id + "-" + step + ".webp"}
        />
      )}
    </div>
  );
}
function Root() {
  const [path, a, b, c] = useLocation();
  const [marks, mark] = Stored<Mark[]>("marks", []);
  const [stage, change] = Stored<Step>("stage", "welcome");
  const [filter, filterBy] = Stored("filter", "");
  const [pair, choose] = Stored<Choice[]>("compare", ["A1", "A2"]);
  const [quiet, motion] = Stored("still", false);
  const [dark, night] = Stored("dark", false);

  const [synced, sync] = useState(true);
  const [round, reset] = useState(0);
  const [fold, more] = useState(false);
  const [filterStep, tab] = useState("all");
  const stamp = marks.some((m) => m.step === filterStep) ? filterStep : "all";
  const [momentView, report] = useState<Step>("welcome");
  useEffect(() => {
    more(false);
  }, [path, a]);
  const match = (id: ID, step: Step) =>
    marks.find((m) => m.id === id && m.step === step);
  const saveMark = (id: ID, step: Step) => (
    <Stamp
      selected={!!match(id, step)}
      toggle={() =>
        mark(
          match(id, step)
            ? marks.filter((m) => m.id !== id || m.step !== step)
            : [...marks, { id, step, note: "" }],
        )
      }
    />
  );
  const isID = (x: string): x is ID => ids.includes(x as ID);
  const comp = (l: Choice, r: Choice, s: Step) =>
    "#/compare/" + l + "/" + r + "/" + s;
  const quick = comp(pair[0], pair[1], stage);
  const attrs = (s: Step) => ({ step: s, quiet, dark });
  const anim = (
    <button
      className="g-icon"
      title={quiet ? "Allow motion" : "Reduce motion"}
      aria-label={quiet ? "Allow motion" : "Reduce motion"}
      aria-pressed={quiet}
      onClick={() => motion(!quiet)}
    >
      {quiet ? <Play size={17} /> : <Pause size={17} />}
    </button>
  );
  const theme = (
    <button
      className="g-icon"
      title={dark ? "Light appearance" : "Dark appearance"}
      aria-label="Toggle appearance"
      onClick={() => night(!dark)}
    >
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
  if (isID(path)) {
    let id = path,
      step = (Object.hasOwn(stages, a) ? a : "welcome") as Step;
    const url = (i: Choice, s: Step) => {
      if (path === i && a === s) reset(round + 1);
      else location.hash = "/" + i + "/" + s;
    };
    const restart = () =>
      a === "resume" ? url(id, "welcome") : reset(round + 1);
    const saved = read<State | null>("session." + id, null);
    return (
      <div
        className="g-play"
        onKeyDown={(e) => {
          if (e.key === "Escape") more(false);
        }}
      >
        <div className="g-bar">
          <a href="#/" className="g-back">
            <ArrowLeft size={17} />
            <span>Gallery</span>
          </a>
          <Concept value={id} change={(i) => url(i, momentView)} />
          <Pick
            name="Jump to scenario"
            step={momentView}
            change={(s) => url(id, s)}
          />
          <span className="sim-status">Simulation</span>
          <div className="g-space" />
          <div id="conditions" />
          <div className="g-tools">
            {anim}
            {theme}
            <button
              className="g-icon"
              title="Restart this scenario"
              aria-label="Restart scenario"
              onClick={restart}
            >
              <RotateCcw size={16} />
            </button>
          </div>
          <a
            className="g-back"
            title="Compare this concept"
            href={
              id === "A1"
                ? comp("Previous", "A1", momentView)
                : comp(id, id === pair[1] ? pair[0] : pair[1], momentView)
            }
          >
            <Columns2 size={17} />
            <span>Compare</span>
          </a>
          {saveMark(id, momentView)}
          <button
            className="g-icon g-more"
            aria-label="Simulation options"
            onClick={() => more(!fold)}
          >
            <Ellipsis size={18} />
          </button>
          {fold && (
            <div className="g-pop">
              <span>Sample data · No audio captured</span>
              <button
                onClick={() => {
                  restart();
                  more(false);
                }}
              >
                Restart scenario
              </button>
              <button
                onClick={() => {
                  night(!dark);
                  more(false);
                }}
              >
                Switch appearance
              </button>
              <button
                onClick={() => {
                  motion(!quiet);
                  more(false);
                }}
              >
                Toggle motion
              </button>
              <a href="#/favorites">View shortlist</a>
              <a href={"guide.html#" + id}>Testing guide ↗</a>
            </div>
          )}
        </div>
        <div className="g-field">
          <Simulation
            key={id + step + round + String(a === "resume")}
            id={id}
            {...attrs(step)}
            persist
            report={report}
            resume={a === "resume" ? saved : null}
          />
        </div>
      </div>
    );
  }
  if (path === "compare") {
    const left: Choice =
        isID(a) || a === "Original" || a === "Previous" ? a : pair[0],
      right: Choice =
        isID(b) || b === "Original" || b === "Previous" ? b : pair[1];
    const moment = (Object.hasOwn(stages, c) ? c : stage) as Step;
    const goPair = (p: Choice[], step = moment) => {
      choose(p);
      location.hash = comp(p[0], p[1], step);
    };
    return (
      <div className="g-compare">
        <Top active="compare" count={marks.length} compare={location.hash} />
        <div className="sync-bar">
          <h1>Compare</h1>
          <button
            className="g-link"
            aria-pressed={synced}
            onClick={() => sync(!synced)}
          >
            {synced ? <Link2 size={16} /> : <Link2Off size={16} />}
            {synced ? "Linked stages" : "Independent"}
          </button>
          {synced && (
            <Pick step={moment} change={(s) => goPair([left, right], s)} />
          )}
          <div className="g-space" />
          {anim}
          {theme}
          <button
            className="g-icon"
            title="Reset both"
            onClick={() => reset(round + 1)}
          >
            <RotateCcw size={17} />
          </button>
        </div>
        <div className="g-duo">
          {[left, right].map((v, j) => (
            <PairPane
              key={j + v + moment + round + String(synced)}
              v={v}
              other={j ? left : right}
              synced={synced}
              attrs={attrs(moment)}
              change={(i) => goPair(j ? [left, i] : [i, right])}
              saveMark={saveMark}
            />
          ))}
        </div>
      </div>
    );
  }
  const fav = path === "favorites";
  const shown = fav
    ? marks.filter((m) => stamp === "all" || m.step === stamp)
    : ids
        .filter((id) => id.startsWith(filter))
        .map((id) => ({ id, step: stage, note: "" }));
  const visits = read<ID[]>("visits", []);
  const file = JSON.stringify(
    marks.map((m) => ({ ...m, title: label(m.id), workflow: stages[m.step] })),
    null,
    2,
  );
  return (
    <>
      <Top
        active={fav ? "favorites" : ""}
        compare={quick}
        count={marks.length}
      />
      <main className="g-main">
        <div className="g-intro">
          <div>
            <h1>{fav ? "Your shortlist" : "Design gallery"}</h1>
            <p>
              {fav
                ? "Save a whole design or one detail you’d borrow."
                : "Try voice typing and a meeting in nine versions of SilkScribe."}
            </p>
          </div>
          <div className="g-actions">
            {fav ? (
              <a
                className="g-link"
                download="SilkScribe-shortlist.json"
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(file)
                }
              >
                <Download size={16} />
                Export choices
              </a>
            ) : (
              <a className="g-link" href="guide.html">
                <BookOpen size={16} />
                Review guide
              </a>
            )}
            <a className="g-fill" href={quick}>
              <Columns2 size={16} />
              Compare {pair.join(" + ")}
            </a>
          </div>
        </div>
        <div className="g-filter">
          <div className="g-tabs">
            {fav
              ? ["all", ...new Set(marks.map((m) => m.step))].map((k) => (
                  <button
                    key={k}
                    aria-pressed={k === stamp}
                    onClick={() => tab(k)}
                  >
                    {stages[k as Step] || "All"}
                  </button>
                ))
              : [
                  "All nine",
                  "A · Three approaches",
                  "B · Field Notes",
                  "C · Reimagined",
                ].map((t, i) => (
                  <button
                    key={t}
                    aria-pressed={" ABC"[i].trim() === filter}
                    onClick={() => filterBy(" ABC"[i].trim())}
                  >
                    {t}
                  </button>
                ))}
          </div>
          {!fav && <Pick step={stage} change={change} />}
        </div>
        {fav && visits.length > 0 && (
          <div className="g-visits">
            <span>First opened</span>
            {visits.map((id) => (
              <a key={id} href={"#/" + id + "/resume"}>
                {id}
              </a>
            ))}
          </div>
        )}
        <div className="g-grid">
          {shown.map(
            ({
              id,
              step,
              note,
              decision,
            }: {
              id: ID;
              step: Step;
              note: string;
              decision?: string;
            }) => {
              let url = "#/" + id + "/" + step;
              const saved = read<State | null>("session." + id, null);
              return (
                <article className="g-tile" key={id + step}>
                  <div className="g-image">
                    <Thumb id={id} step={step} dark={false} />
                    <a
                      className="g-hit"
                      href={url}
                      aria-label={"Open " + id + " " + label(id)}
                    >
                      <span>
                        Open simulation <ArrowUpRight size={16} />
                      </span>
                    </a>
                  </div>
                  <div className="g-line">
                    <a href={url}>
                      <b>{id}</b> {label(id)}
                    </a>
                    <div className="g-space" />
                    <button
                      className="g-icon"
                      title="Compare this direction"
                      aria-label={"Compare " + id}
                      onClick={() => {
                        let other = pair.find((x) => x !== id) ?? "A2";
                        choose([id, other]);
                        location.hash = comp(id, other, step);
                      }}
                    >
                      <Columns2 size={17} />
                    </button>
                    {saveMark(id, step)}
                  </div>
                  <p>{fav ? stages[step] : concepts[id][1]}</p>
                  {id === "A1" && !fav && (
                    <a className="fn-link" href={comp("Previous", "A1", step)}>
                      Compare editions <ArrowUpRight size={13} />
                    </a>
                  )}
                  {saved && (
                    <a className="g-resume" href={"#/" + id + "/resume"}>
                      Resume · {stages[saved.route as Step] || saved.route}{" "}
                      <ChevronRight size={13} />
                    </a>
                  )}
                  {fav && (
                    <div className="g-verdict">
                      {["Keep", "Change", "Drop"].map((k) => (
                        <button
                          key={k}
                          aria-pressed={decision === k}
                          onClick={() =>
                            mark(
                              marks.map((m) =>
                                m.id === id && m.step === step
                                  ? {
                                      ...m,
                                      decision: decision === k ? undefined : k,
                                    }
                                  : m,
                              ),
                            )
                          }
                        >
                          {k}
                        </button>
                      ))}
                    </div>
                  )}
                  {fav && (
                    <textarea
                      value={note}
                      aria-label={"Notes for " + id}
                      placeholder="What stood out? What got in your way?"
                      onChange={(e) =>
                        mark(
                          marks.map((m) =>
                            m.id === id && m.step === step
                              ? { ...m, note: e.target.value }
                              : m,
                          ),
                        )
                      }
                    />
                  )}
                </article>
              );
            },
          )}
        </div>
        {!shown.length && (
          <div className="g-empty">
            <Heart size={32} />
            <h2>Keep your favorite moments here.</h2>
            <a href="#/">Back to the gallery</a>
          </div>
        )}
        <footer>
          <span>Local prototypes · Sample data · Microphone off</span>
          <span>
            Controls adapted from <a href="https://rareui.com">Rare UI</a> ·{" "}
            <a href="licenses/RareUI.txt">License</a>
          </span>
        </footer>
      </main>
    </>
  );
}
function FirstEdition({
  step,
  dark,
  quiet,
}: {
  step: Step;
  dark: boolean;
  quiet: boolean;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const theme = () =>
    ref.current?.contentWindow?.postMessage(
      { type: "silk:theme", dark, quiet },
      "*",
    );
  useEffect(() => {
    theme();
  }, [dark, quiet]);
  return (
    <iframe
      ref={ref}
      onLoad={theme}
      className="fn-previous"
      title="First edition of Field Notes"
      src={"a1-first.html?step=" + step}
    />
  );
}
function PairPane({
  v,
  other,
  synced,
  attrs,
  change,
  saveMark,
}: {
  v: Choice;
  other: Choice;
  synced: boolean;
  attrs: { step: Step; quiet: boolean; dark: boolean };
  change: (id: Choice) => void;
  saveMark: (id: ID, s: Step) => React.ReactNode;
}) {
  const [step, set] = useState(attrs.step);
  const [fresh, reset] = useState(0);
  const [actual, report] = useState(step);
  return (
    <div className="g-pair">
      <div className="g-pair-tools">
        <Concept original value={v} other={other} change={change} />
        {!synced && <Pick name="Panel stage" step={step} change={set} />}
        <div className="g-space" />
        {v !== "Original" && (
          <>
            {v !== "Previous" && saveMark(v, actual)}
            <button
              className="g-icon"
              aria-label="Reset panel"
              onClick={() => reset(fresh + 1)}
            >
              <RotateCcw size={16} />
            </button>
            <a
              href={
                v === "Previous"
                  ? "a1-first.html?step=" +
                    step +
                    (attrs.dark ? "&dark" : "") +
                    (attrs.quiet ? "&quiet" : "")
                  : "#/" + v + "/" + actual
              }
              title="Open full size"
              aria-label="Open full size"
            >
              <Expand size={16} />
            </a>
          </>
        )}
      </div>
      <div className="g-field">
        {v === "Previous" ? (
          <FirstEdition key={step + fresh} {...attrs} step={step} />
        ) : v === "Original" ? (
          <div className="g-original">
            <a href={"evidence/" + base[step] + ".jpg"}>
              <img
                src={"evidence/" + base[step] + ".jpg"}
                alt="1.3.8 reference frame"
              />
            </a>
            <p>
              1.3.8 · {step === "site" ? "Public site" : "Browser fixture"} ·{" "}
              {base[step]} · <a href="audit.html">Read the audit ↗</a>
            </p>
          </div>
        ) : (
          <Simulation
            key={v + step + fresh}
            id={v}
            {...attrs}
            step={step}
            report={report}
          />
        )}
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Root />);
