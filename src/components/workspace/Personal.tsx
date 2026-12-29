import meetingI18n from "i18next";
import { useEffect, useState } from "react";
import { Botijo } from "botijo/react";
import { CalendarDays, ChevronDown, Plus, X, ArrowUpRight } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { api } from "./api";
import type { Filing } from "./FolderPicker";
import type { CalendarEvent } from "@/bindings";

export function Avatar({
  identity,
  speaking = false,
}: {
  identity: string;
  speaking?: boolean;
}) {
  return (
    <Botijo
      aria-hidden="true"
      name={identity}
      size={30}
      state={speaking ? "speaking" : "idle"}
      animate={
        speaking &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      }
    />
  );
}

export function day(seconds: number) {
  const date = new Date(seconds * 1000);
  const today = new Date();
  for (const [offset, label] of [
    [0, "Today"],
    [1, "Tomorrow"],
    [-1, "Yesterday"],
  ] as const) {
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    if (date.toDateString() === d.toDateString()) return label;
  }
  return date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}
export const clock = (seconds: number) =>
  new Date(seconds * 1000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

export function Agenda({
  events,
  onOpen,
  onConnect,
  connected,
}: {
  events: CalendarEvent[];
  onOpen: (e: CalendarEvent) => void;
  onConnect: () => void;
  connected: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const join = async (id: string) => {
    if (joining) return;
    setJoining(id);
    try {
      await invoke("calendar_prompt", { action: "join-home", id });
    } catch (error) {
      toast.error(String(error));
    } finally {
      setJoining(null);
    }
  };
  const soon = events.filter((e) => e.end > Date.now() / 1000);
  const days = [...new Set(soon.map((e) => day(e.start)))];
  return (
    <section
      className="personal-agenda"
      aria-label={meetingI18n.t("workspace.personal.comingUp")}
    >
      <header>
        <h1>{meetingI18n.t("workspace.personal.comingUp")}</h1>
        <button className="ws-text-button" onClick={onConnect}>
          <CalendarDays size={15} />
          {connected ? "Calendars" : "Add calendar"}
        </button>
      </header>
      {!days.length ? (
        <div className="agenda-empty">
          {connected
            ? "No upcoming meetings. Start a note whenever you like."
            : "Connect a calendar to prepare notes before a call."}
        </div>
      ) : (
        <div className="agenda-list">
          {days.slice(0, expanded ? undefined : 2).map((label) => (
            <section key={label}>
              <h3>{label}</h3>
              {soon
                .filter((e) => day(e.start) === label)
                .map((event) => (
                  <div className="agenda-row" key={event.id}>
                    <button
                      onClick={() => onOpen(event)}
                      title={meetingI18n.t(
                        "workspace.personal.openMeetingNote",
                      )}
                    >
                      <i
                        style={{ backgroundColor: event.color ?? undefined }}
                      />
                      <span>{event.title}</span>
                      {event.start <= Date.now() / 1000 && (
                        <small>{meetingI18n.t("workspace.personal.now")}</small>
                      )}
                      <time>
                        {event.all_day
                          ? "All day"
                          : clock(event.start) + " – " + clock(event.end)}
                      </time>
                    </button>
                    {event.join_url?.startsWith("https://") && (
                      <button
                        className="ws-text-button"
                        aria-label={"Join " + event.title}
                        disabled={joining !== null}
                        aria-busy={joining === event.id}
                        onClick={() => void join(event.id)}
                      >
                        {meetingI18n.t("workspace.personal.join")}{" "}
                        <ArrowUpRight size={13} />
                      </button>
                    )}
                  </div>
                ))}
            </section>
          ))}
          {days.length > 2 && (
            <button
              className="ws-text-button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <ChevronDown size={13} />
              {expanded ? "Show less" : "Later this month"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export const categories = {
  folder: "Folders",
  person: "People",
  company: "Companies",
};
export function Organizer({
  id,
  filing,
  onUpdated,
}: {
  id: string;
  filing: Filing;
  onUpdated: () => void;
}) {
  const [kind, setKind] = useState("folder");
  const [labels, setItems] = useState<string[]>([]);
  const items = kind === "folder" ? filing.memberships : labels;
  const filingBusy = kind === "folder" && filing.busy;
  const [value, setValue] = useState("");
  const [contacts, setContacts] = useState<string[]>([]);
  const [chosen, setChosen] = useState("");
  const [detail, setDetail] = useState("");
  const person = kind === "person";
  const identity =
    person && chosen
      ? chosen
      : [value.trim(), person ? detail.trim() : ""].filter(Boolean).join(" · ");
  const conflict = person && !chosen && contacts.includes(identity);
  const valid =
    !!(value.trim() || (person && chosen)) &&
    identity.length <= 80 &&
    !conflict &&
    !filingBusy &&
    !items.includes(identity);
  useEffect(() => {
    let disposed = false;
    setValue("");
    setItems([]);
    setContacts([]);
    setChosen("");
    setDetail("");
    if (kind === "folder") return;
    if (kind === "person")
      void api
        .labels(null, "person")
        .then((rows) => {
          if (!disposed) setContacts(rows);
        })
        .catch((e) => toast.error(String(e)));
    api
      .labels(id, kind)
      .then((rows) => {
        if (!disposed) setItems(rows);
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, [id, kind]);
  async function change(label: string, remove = false) {
    try {
      if (kind === "folder") await filing.label(label, remove);
      else setItems(await api.labels(id, kind, label, remove));
      setValue("");
      setDetail("");
      setChosen("");
      if (kind === "person") setContacts(await api.labels(null, "person"));
      if (kind !== "folder") onUpdated();
    } catch (e) {
      toast.error(String(e));
    }
  }
  return (
    <details className="personal-tags">
      <summary>{meetingI18n.t("workspace.personal.organize")}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void change(identity);
        }}
      >
        <select
          aria-label={meetingI18n.t("workspace.personal.category")}
          disabled={filingBusy}
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {Object.entries(categories).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {person && contacts.length > 0 && (
          <select
            aria-label={meetingI18n.t(
              "workspace.editor.contact",
              "Link a contact",
            )}
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
          >
            <option value="">
              {meetingI18n.t("workspace.editor.newPerson", "New contact")}
            </option>
            {contacts.map((contact) => (
              <option
                key={contact}
                value={contact}
                disabled={items.includes(contact)}
              >
                {contact}
              </option>
            ))}
          </select>
        )}
        {(!person || !chosen) && (
          <>
            <input
              aria-label={meetingI18n.t("workspace.personal.addName")}
              placeholder={meetingI18n.t("workspace.personal.enterName")}
              maxLength={80}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            {person && (
              <input
                aria-label={meetingI18n.t(
                  "workspace.editor.distinguish",
                  "Distinguishing detail",
                )}
                placeholder={meetingI18n.t(
                  "workspace.editor.detail",
                  "Company or email (optional)",
                )}
                maxLength={Math.max(0, 77 - value.trim().length)}
                value={detail}
                onChange={(event) => setDetail(event.target.value)}
              />
            )}
          </>
        )}
        <button className="ws-text-button" disabled={!valid}>
          <Plus size={14} />
          {meetingI18n.t("workspace.personal.add")}
        </button>
      </form>
      {person && (
        <p className="ws-meta">
          {conflict
            ? meetingI18n.t(
                "workspace.editor.match",
                "Choose this contact above to link meetings, or add a detail for someone else with the same name.",
              )
            : meetingI18n.t(
                "workspace.editor.privacy",
                "Contacts group your notes. They never identify speakers automatically.",
              )}
        </p>
      )}
      {items.map((item) => (
        <button
          key={item}
          aria-label={"Remove " + item}
          disabled={filingBusy}
          className="ws-text-button"
          onClick={() => void change(item, true)}
        >
          {item}
          <X size={14} />
        </button>
      ))}
    </details>
  );
}

export function Directory({
  kind,
  onChoose,
}: {
  kind: keyof typeof categories;
  onChoose: (filter: string) => void;
}) {
  const [rows, setRows] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let disposed = false;
    (kind === "folder" ? api.folders() : api.labels(null, kind))
      .then((list) => {
        if (!disposed) setRows(list);
      })
      .catch((e) => toast.error(String(e)));
    return () => {
      disposed = true;
    };
  }, [kind]);
  return (
    <section className="personal-directory">
      <h1>{categories[kind]}</h1>
      <input
        className="ws-search"
        type="search"
        aria-label={meetingI18n.t("workspace.personal.filterNames")}
        placeholder={meetingI18n.t("workspace.personal.filterNames")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {rows.length === 0 && (
        <p>
          {meetingI18n.t("workspace.personal.openANoteAndChooseOrganizeTo")}
        </p>
      )}
      {rows
        .filter((row) => row.toLowerCase().includes(query.toLowerCase()))
        .map((row) => (
          <button key={row} onClick={() => onChoose(kind + ":" + row)}>
            <Avatar identity={row} />
            {row}
            <ArrowUpRight size={16} />
          </button>
        ))}
    </section>
  );
}
