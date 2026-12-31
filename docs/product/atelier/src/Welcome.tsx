import { useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Mic,
  Search,
  ArrowUpRight,
  Play,
  FileAudio,
  ChevronRight,
  PenLine,
  ChevronDown,
  BookOpen,
} from "lucide-react";
import { Face, Brand, Bars } from "./Common";
import { type Context } from "./model";
import { FirstPage } from "./FieldNotes";
export const choices = [
  ["setup", "Try voice typing", Mic],
  ["sample", "Explore a meeting", Play],
  ["note", "Open a note", PenLine],
  ["import", "Import audio", FileAudio],
  ["home", "Open Home", BookOpen],
] as const;
export function Welcome({ ctx }: { ctx: Context }) {
  const { id, go, s } = ctx;
  const [query, find] = useState("");
  const [picked, pick] = useState(0);
  const [expanded, expand] = useState(false);
  const actions = (a: number[], first = true) => (
    <div className="a-actions">
      {a.map((i, j) => {
        const [r, title, Icon] = choices[i];
        return (
          <button
            key={r}
            className={first && !j ? "act" : "a-link"}
            onClick={() => go(r)}
          >
            <Icon size={16} />
            {title}
          </button>
        );
      })}
    </div>
  );
  const top = (
    <header className="a-mast">
      <Brand />
      <button className="a-link" onClick={() => go("home")}>
        Open Home <ArrowUpRight size={16} />
      </button>
    </header>
  );
  const bottom = (
    <footer className="a-mast">
      {actions([2, 3], false)}
      <button className="a-link" onClick={() => go("site")}>
        Install guide <ArrowUpRight size={15} />
      </button>
    </footer>
  );
  const commands = choices.filter(([, name]) =>
    name.toLowerCase().includes(query.toLowerCase()),
  );
  const shots = [
    ["Mira", "Let’s move the launch from Friday to Monday."],
    ["Dev", "The budget is still pending."],
    ["Sam", "I’ll send the plan by Thursday."],
  ];
  const list = (a: number[], titles: string[]) => (
    <div className="a-rows">
      {a.map((n, i) => (
        <button key={i} onClick={() => go(choices[n][0])}>
          <small aria-hidden="true">0{i + 1}</small>
          {titles[i]}
          <ArrowUpRight />
        </button>
      ))}
    </div>
  );
  return (
    <div className={"welcome w" + id}>
      {id === "A1" && <FirstPage ctx={ctx} />}
      {id === "A2" && (
        <>
          <div className="mac-window">
            <div className="lamps">
              <i />
              <i />
              <i />
            </div>
            <div className="keydrop">
              <kbd>{s.binding}</kbd>
              <ArrowRight />
              <span>
                <AudioLines />
              </span>
            </div>
            <h1>Start with a shortcut</h1>
            <p>Type to filter. Press Return to choose.</p>
            <label className="a-search">
              <Search size={18} />
              <input
                aria-label="Find a command"
                placeholder="What would you like to do?"
                value={query}
                onChange={(e) => find(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && commands[0]) go(commands[0][0]);
                }}
              />
            </label>
            <div className="c-list">
              {commands.map(([r, t, I], i) => (
                <button key={r} onClick={() => go(r)}>
                  <I size={18} />
                  {t}
                  {!i ? <kbd>↵</kbd> : <ChevronRight size={16} />}
                </button>
              ))}
              {!commands.length && (
                <button onClick={() => find("")}>Clear search</button>
              )}
            </div>
          </div>
        </>
      )}
      {id === "A3" && (
        <>
          {top}
          <div className="wren">
            <div
              className="wren-image"
              role="img"
              aria-label="A felt wren carrying a folded note"
            />
            <section>
              <em className="a-kicker">A note from Pip</em>
              <h1>
                What shall <br />
                we write?
              </h1>
              <p>Try one sentence with me, or peek at Sam’s meeting.</p>
              {actions([0, 1])}
            </section>
          </div>
          {bottom}
        </>
      )}
      {id === "B1" && (
        <>
          {top}
          <div className="day-sheet">
            <span className="a-kicker">Wednesday &nbsp; / &nbsp; April 14</span>
            <h1>Your Wednesday.</h1>
            {list(
              [2, 0, 1, 3],
              [
                "Write a first entry",
                "Dictate a thought",
                "Read a sample meeting",
                "Bring in audio",
              ],
            )}
          </div>
          <div className="day-art" />
        </>
      )}
      {id === "B2" && (
        <>
          {top}
          <div className="people-wel">
            <section>
              <span className="a-kicker">Meet the notebook</span>
              <h1>
                Who’s <br />
                speaking?
              </h1>
              <p>
                Pick the star to dictate, or choose a speaker from the sample
                call.
              </p>
              {actions([0, 1])}
            </section>
            <div className="people-map">
              {["You", "Mira", "Sam", "Dev"].map((name, i) => (
                <button
                  key={i}
                  onClick={() =>
                    i
                      ? (ctx.set({ focusPerson: name }), go("sample"))
                      : go("setup")
                  }
                >
                  <Face name={name} size={i ? 70 : 120} />
                  {name}
                </button>
              ))}
            </div>
          </div>
          {bottom}
        </>
      )}
      {id === "B3" && (
        <>
          <div className="desk-sheet">
            <Brand />
            <section>
              <em className="a-kicker">The first page</em>
              <h1>A place to think.</h1>
              <textarea
                aria-label="Start a private note"
                placeholder="Start writing here…"
                value={s.note}
                onChange={(e) => ctx.set({ note: e.target.value })}
              />
              <button className="act" onClick={() => go("note")}>
                {s.note ? "Keep writing" : "Start a private note"}{" "}
                <ArrowRight size={16} />
              </button>
              {actions([0, 1, 3, 4], false)}
            </section>
          </div>
          <div className="desk-wall" />
        </>
      )}
      {id === "C1" && (
        <>
          <div className="float-wel">
            <div className="idle-dot">
              <AudioLines />
            </div>
            <h1>Try it in a draft.</h1>
            <p>Dictate a reply to Mira or start a meeting note.</p>
            <div className="bubblebar">
              <button onClick={() => go("setup")}>
                <Mic size={18} /> Voice <kbd>{s.binding}</kbd>
              </button>
              <button onClick={() => go("note")}>Meeting</button>
              <button
                aria-label="More ways to start"
                onClick={() => expand(!expanded)}
                aria-expanded={expanded}
              >
                <ChevronDown size={16} />
              </button>
            </div>
            {expanded ? actions([3, 4], false) : actions([1], false)}
          </div>
        </>
      )}
      {id === "C2" && (
        <>
          {top}
          <div className="tape-wel">
            <div className="tape-label">
              <i />
              SAMPLE &nbsp; / &nbsp; LAUNCH REVIEW <span>3 voices</span>
            </div>
            <h1>When did the date change?</h1>
            <div className="reel">
              {shots.map(([name], i) => (
                <button
                  key={name}
                  aria-pressed={picked === i}
                  onClick={() => pick(i)}
                >
                  <Bars count={45} active={picked === i} />
                  <span>
                    {["04:18", "06:42", "09:05"][i]} · {name}
                  </span>
                </button>
              ))}
            </div>
            <p>“{shots[picked][1]}”</p>
            <div className="a-actions">
              <button
                className="act"
                onClick={() => {
                  ctx.set({ focusPerson: shots[picked][0] });
                  go("sample");
                }}
              >
                Open this moment <ArrowRight size={16} />
              </button>
              {actions([0], false)}
            </div>
          </div>
          {bottom}
        </>
      )}
      {id === "C3" && (
        <>
          {top}
          <div className="swiss">
            <div className="sunburst">
              {Array.from({ length: 22 }, (_, i) => (
                <i
                  key={i}
                  style={{ transform: "rotate(" + (i * 360) / 22 + "deg)" }}
                />
              ))}
            </div>
            <h1>
              Where do <br />
              we begin?
            </h1>
            {list(
              [1, 0, 2, 3],
              [
                "Check the launch date",
                "Say a sentence",
                "Prepare for a call",
                "Import a recording",
              ],
            )}
          </div>
        </>
      )}
    </div>
  );
}
