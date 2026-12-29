import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import type { CalendarEvent } from "@/bindings";
import { api } from "./api";
import "./MeetingSeries.css";

type Earlier = {
  id: string;
  title: string;
  start: number;
  summary: string[];
  decisions: string[];
  actions: string[];
  notes: string | null;
};
type AgendaEvent = CalendarEvent & { sources?: string[] | null };
type Info = {
  linked_id: string | null;
  event: AgendaEvent | null;
  recurring: boolean;
  folder: string | null;
  earlier: Earlier[];
};
type Props = { id: string; onUpdated: () => void };
const when = (s: number) =>
  new Date(s * 1000).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function MeetingSeries(props: Props) {
  return isTauri() ? <SeriesEditor key={props.id} {...props} /> : null;
}

function SeriesEditor({ id, onUpdated }: Props) {
  const { t } = useTranslation();
  const [info, setInfo] = useState<Info>();
  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState("");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const version = useRef(0);

  async function run(action: string, input = "") {
    const ticket = ++version.current;
    setBusy(true);
    setError("");
    try {
      const next = await invoke<Info>("workspace_meeting_series", {
        id,
        action,
        input,
      });
      if (ticket !== version.current) return;
      setInfo(next);
      if (action !== "prepare") {
        setSelected(next.linked_id ?? "");
        setFolder(next.folder ?? "");
        setQuery("");
      }
      setPrepared(action === "prepare");
      if (action !== "inspect" && action !== "prepare") onUpdated();
    } catch (e) {
      if (ticket === version.current) setError(String(e));
    } finally {
      if (ticket === version.current) setBusy(false);
    }
  }
  useEffect(() => {
    let live = true;
    void run("inspect");
    if (!expanded)
      return () => {
        version.current++;
      };
    const refresh = () => {
      void Promise.all([
        invoke<AgendaEvent[]>("calendar_agenda", { includeHidden: true }),
        api.folders(),
      ])
        .then(([events, folders]) => {
          if (live) {
            setEvents(events);
            setFolders(folders);
          }
        })
        .catch((error) => {
          if (live) setError(String(error));
        });
    };
    refresh();
    const off = listen("calendar-updated", refresh).catch(() => null);
    return () => {
      live = false;
      version.current++;
      void off.then((f) => f?.());
    };
  }, [id, expanded]);
  const current = expanded
    ? (events.find((e) => e.id === info?.linked_id) ?? null)
    : info?.event;
  const matching = events.filter(
    (e) =>
      e.id === selected ||
      [e.title, e.calendar, when(e.start)]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <details
      className="personal-tags meeting-series"
      onToggle={(ev) => setExpanded(ev.currentTarget.open)}
    >
      <summary>
        {current
          ? `${current.title} · ${when(current.start)}`
          : info?.linked_id
            ? t(
                "meetingSeries.unavailable",
                "Linked meeting · not in current agenda",
              )
            : t("meetingSeries.link", "Link a calendar event")}
      </summary>
      {error && <p role="alert">{error}</p>}
      {current && <p>{current.sources?.join(" · ") ?? current.calendar}</p>}
      {expanded && events.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("link", selected);
          }}
        >
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("meetingSeries.filter", "Find an event")}
            aria-label={t("meetingSeries.filter", "Find an event")}
          />
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            aria-label={t("meetingSeries.event", "Calendar event")}
          >
            <option value="">
              {t("meetingSeries.choose", "Choose an event")}
            </option>
            {matching.map((e) => (
              <option key={e.id} value={e.id}>
                {when(e.start)} · {e.title} · {e.calendar}
              </option>
            ))}
          </select>
          <button
            className="ws-text-button"
            disabled={busy || !selected || selected === info?.linked_id}
          >
            {info?.linked_id
              ? t("meetingSeries.reassign", "Reassign")
              : t("meetingSeries.attach", "Link")}
          </button>
        </form>
      )}
      {!events.length && expanded && !busy && (
        <p>
          {t(
            "meetingSeries.empty",
            "No events available. Choose calendars in Settings.",
          )}
        </p>
      )}
      {info?.linked_id && (
        <button
          className="ws-text-button"
          disabled={busy}
          onClick={() => void run("unlink")}
        >
          {t("meetingSeries.unlink", "Unlink meeting")}
        </button>
      )}
      {info?.recurring && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run("folder", folder);
            }}
          >
            <label htmlFor="series-folder">
              {t("meetingSeries.file", "File this and future notes in")}
            </label>
            <input
              id="series-folder"
              maxLength={80}
              list="series-folder-options"
              placeholder={t("meetingSeries.folder", "Folder name")}
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            />
            <datalist id="series-folder-options">
              {folders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            <button
              className="ws-text-button"
              disabled={busy || !folder.trim() || folder.trim() === info.folder}
            >
              {t("meetingSeries.save", "Save rule")}
            </button>
            {info.folder && (
              <button
                className="ws-text-button"
                type="button"
                disabled={busy}
                onClick={() => void run("folder", "")}
              >
                {t("meetingSeries.stop", "Stop auto-filing")}
              </button>
            )}
          </form>
          <button
            className="ws-text-button"
            disabled={busy}
            onClick={() => void run("prepare")}
          >
            {t("meetingSeries.prepare", "Prepare from earlier meetings")}
          </button>
          {prepared && !info.earlier.length && (
            <p role="status">
              {t(
                "meetingSeries.noHistory",
                "No earlier notes in this series yet.",
              )}
            </p>
          )}
          {info.earlier.map((previous) => (
            <section key={previous.id}>
              <button
                className="ws-text-button"
                onClick={() =>
                  void emit("workspace-open-document", previous.id).catch((e) =>
                    setError(String(e)),
                  )
                }
              >
                {previous.title} · {when(previous.start)} ↗
              </button>
              {previous.notes && <p>{previous.notes}</p>}
              {[
                {
                  label: t("meetingSeries.summary", "Summary"),
                  rows: previous.summary,
                },
                {
                  label: t("meetingSeries.decisions", "Decisions"),
                  rows: previous.decisions,
                },
                {
                  label: t("meetingSeries.actions", "Open actions"),
                  rows: previous.actions,
                },
              ].map(
                ({ label, rows }) =>
                  rows.length > 0 && (
                    <div key={label}>
                      <strong>{label}</strong>
                      <ul>
                        {rows.map((text, i) => (
                          <li key={i}>{text}</li>
                        ))}
                      </ul>
                    </div>
                  ),
              )}
            </section>
          ))}
        </>
      )}
    </details>
  );
}
