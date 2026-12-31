import { useState } from "react";
import { Download, ArrowUpRight, ArrowRight, Settings2 } from "lucide-react";
import { type Context } from "./model";
import { Model } from "./Meeting";
import { Brand, Face } from "./Common";
export function Options({ ctx }: { ctx: Context }) {
  const { s, set, id, go } = ctx;
  const [denied, deny] = useState("");
  const choices = [
    [
      "preview",
      "Show dictated words",
      "Turn off to hide words while sharing your screen.",
    ],
    ["calendar", "Use sample calendar", "Show the launch review on Wednesday."],
    [
      "reminders",
      "Meeting reminders",
      "Open the right note without recording.",
    ],
    [
      "live",
      "Live text while recording",
      "Preview speech with the voice model.",
    ],
    [
      "autoNotes",
      "Generate a recap",
      "Draft notes with links to the transcript.",
    ],
    [
      "remote",
      "External AI cleanup",
      "Your provider receives the dictated text.",
    ],
    [
      "external",
      "External library access",
      "Connected tools can read your library, including private notes.",
    ],
  ] as const;
  const access = [
    ["mic", "Microphone"],
    ["access", "Accessibility"],
    ["system", "Computer audio"],
    ["screenReady", "Screen context"],
  ] as const;
  return (
    <section className="a-page prefs">
      <div className="a-kicker">
        <Settings2 size={15} /> Preferences
      </div>
      <h1 className="a-title">Settings</h1>
      <div className="pref-group">
        <Face size={56} />
        <div>
          <b>Alex</b>
          <p>
            {s.external ? "External tools can read your library. " : ""}
            {s.remote
              ? "Dictation cleanup uses a provider."
              : s.external
                ? "Voice processing stays local."
                : "Local processing on this Mac."}
          </p>
        </div>
      </div>
      <h2>Voice typing</h2>
      <div className="pref-line">
        <label htmlFor={"binding" + id}>Shortcut</label>
        <select
          id={"binding" + id}
          value={s.binding}
          onChange={(e) => set({ binding: e.target.value, conflict: false })}
        >
          {[...new Set([s.binding, "fn", "⌃ M", "⌥ Space", "F8"])].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </div>
      <div className="pref-line">
        <label htmlFor={"mode" + id}>Shortcut mode</label>
        <select
          id={"mode" + id}
          value={s.handsFree ? "tap" : "hold"}
          onChange={(e) => set({ handsFree: e.target.value === "tap" })}
        >
          <option value="hold">Hold to talk</option>
          <option value="tap">Tap to lock</option>
        </select>
      </div>
      <div className="a-actions">
        <button className="btn2" onClick={() => go("setup")}>
          Practice {s.binding}
        </button>
        <button
          className="a-link"
          onClick={() => {
            set({ conflict: true });
            go("setup");
          }}
        >
          Test a busy shortcut
        </button>
      </div>
      <h2>Permissions</h2>
      {access.map(([k, label]) => (
        <div className="pref-line" key={k}>
          <span>{label}</span>
          <button
            disabled={s.capture !== "idle" && k !== "access"}
            className="btn2"
            onClick={() => {
              set({
                [k]: !s[k],
                ...(k === "screenReady" && s[k] ? { screen: false } : {}),
              });
              deny(s[k] ? label : "");
            }}
          >
            {s[k] ? "Revoke" : "Allow"} {label.toLowerCase()}
          </button>
        </div>
      ))}
      {denied && (
        <p role="status">{denied} is off. Allow access here to restore it.</p>
      )}
      <h2>Local models</h2>
      <div className="pref-line">
        Network
        <button className="btn2" onClick={() => set({ online: !s.online })}>
          {s.online ? "Go offline" : "Reconnect"}
        </button>
      </div>
      <div className="pref-line">
        Voice typing · {s.voiceModel ? "Installed" : "Missing"}
        <button
          className="btn2"
          onClick={() =>
            s.voiceModel
              ? set({ voiceModel: false, voiceProgress: 0 })
              : go("setup")
          }
        >
          {s.voiceModel ? "Remove" : "Set up"}
        </button>
      </div>
      {s.meetingModel ? (
        <div className="pref-line">
          Meeting transcription · Installed
          <button
            className="btn2"
            disabled={s.job === "running" || s.capture !== "idle"}
            onClick={() => set({ meetingModel: false, downloaded: 0 })}
          >
            Remove
          </button>
        </div>
      ) : (
        <Model ctx={ctx} />
      )}
      <div className="pref-line">
        Recording language
        <select
          aria-label="Recording language"
          value={s.language}
          onChange={(e) => set({ language: e.target.value })}
        >
          <option>English</option>
          <option>Hindi + English</option>
        </select>
      </div>
      <p>Choose a language for each import separately.</p>
      <h2>Meetings & privacy</h2>
      {choices.map(([k, t, b]) => (
        <div className="pref-line" key={k}>
          <div>
            <b>{t}</b>
            <p>{b}</p>
          </div>
          <button
            className="a-switch"
            data-pref={k}
            aria-pressed={!!s[k]}
            aria-label={t}
            onClick={() => set({ [k]: !s[k] })}
          >
            <i />
          </button>
        </div>
      ))}
      <div className="a-actions">
        <button className="btn2" onClick={() => go("welcome")}>
          Revisit Welcome
        </button>
        <button className="a-link" onClick={() => go("site")}>
          Install & support <ArrowUpRight size={15} />
        </button>
      </div>
    </section>
  );
}
export function Site({ ctx }: { ctx: Context }) {
  const { id, s, set, go } = ctx;
  const [tab, change] = useState("Overview");
  return (
    <div className="mock-site">
      <header className="a-mast">
        <Brand />
        <div className="a-actions">
          {["Overview", "Privacy", "Help"].map((t) => (
            <button
              key={t}
              className="a-link"
              aria-pressed={tab === t}
              onClick={() => change(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </header>
      {tab === "Overview" ? (
        <section>
          <div className="a-kicker">Mac · Sample installation</div>
          <h1 className="a-title">
            {
              {
                A1: "Your meeting notebook for Mac.",
                A2: "Hold a key to dictate.",
                A3: "Try a sentence with Pip.",
                B1: "What did we decide on Wednesday?",
                B2: "What did Sam promise?",
                B3: "Write while you record.",
                C1: "Speak where you type.",
                C2: "Jump to the line you heard.",
                C3: "Who’s sending the plan?",
              }[id]
            }
          </h1>
          <p className="a-body">
            Dictate a reply. Record a call. Click a note to see who said it.
          </p>
          <div className="a-actions">
            <button
              data-site="install"
              className="act"
              onClick={() => {
                if (s.phase === "installed") go("welcome");
                else if (s.phase === "drag") set({ phase: "installed" });
                else set({ phase: "drag" });
              }}
            >
              {s.phase === "new" ? (
                <>
                  <Download size={17} /> Simulate download
                </>
              ) : s.phase === "drag" ? (
                "Move to Applications"
              ) : (
                "Open SilkScribe"
              )}
            </button>
            <button className="a-link" onClick={() => go("sample")}>
              Try the meeting <ArrowRight size={16} />
            </button>
          </div>
          <p role="status">
            {s.phase === "new"
              ? "Apple silicon · macOS 15 or later · 30.79 MB"
              : s.phase === "drag"
                ? "Open the DMG. Move SilkScribe to Applications."
                : "Sample install complete. No files changed."}
          </p>
          <p>Write right away. Voice and meeting models download separately.</p>
        </section>
      ) : (
        <section>
          <h1 className="a-title">
            {tab === "Privacy" ? "Your choices" : "Before a first call"}
          </h1>
          {(tab === "Privacy"
            ? [
                [
                  "Local by default",
                  "Installed models run on your Mac. Optional cleanup sends text to your provider.",
                ],
                ["Recording", "Choose your inputs before you press Record."],
                [
                  "Sharing",
                  "Drafts skip private notes by default. Tools with library access can read them.",
                ],
              ]
            : [
                [
                  "Check your Mac",
                  "In About This Mac, look for Apple silicon and macOS 15 or later.",
                ],
                [
                  "Prepare once",
                  "Download the models you need before going offline. A calendar is optional.",
                ],
                ["Running late?", "Take notes now. Import audio later."],
              ]
          ).map(([a, b]) => (
            <div key={a}>
              <h2>{a}</h2>
              <p>{b}</p>
            </div>
          ))}
          <button className="act" onClick={() => change("Overview")}>
            Back to download
          </button>
        </section>
      )}
    </div>
  );
}
