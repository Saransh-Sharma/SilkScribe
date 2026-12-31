import meetingI18n from "i18next";
import { useTranslation } from "react-i18next";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSettings } from "@/hooks/useSettings";
import { useOsType } from "@/hooks/useOsType";
import { useModelStore } from "@/stores/modelStore";
import { formatKeyCombination } from "@/lib/utils/keyboard";
import { VoiceAccess } from "./voiceAccess";
import { Portrait } from "../field/Portrait";
import { Scenery } from "../field/Scenery";
import {
  AudioLines,
  Mic,
  Bell,
  BellOff,
  Building2,
  Search,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Plus,
  X,
  ArrowUpRight,
} from "lucide-react";
import { AgendaWeek } from "./AgendaWeek";
import "./graphiteAgenda.css";
import { agendaDays, dateKey } from "./agendaDays";
import { FolderStack } from "./FolderStack";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { api } from "./api";
import type { Filing } from "./FolderPicker";
import type { CalendarEvent } from "@/bindings";

export const Avatar = Portrait;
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

// Reuse regional time formatters for the entire agenda. The short range
// collapses repeated AM/PM labels, while overnight events retain both dates.
function agendaFormats(locale: string) {
  const clock = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return {
    number: new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }),
    month: new Intl.DateTimeFormat(locale, { month: "long" }),
    weekday: new Intl.DateTimeFormat(locale, { weekday: "short" }),
    range(start: number, end: number) {
      const from = start * 1000;
      const to = end * 1000;
      if (
        to > from &&
        "formatRange" in clock &&
        typeof clock.formatRange === "function"
      ) {
        return clock.formatRange(from, to);
      }
      return clock.format(from) + " – " + clock.format(to);
    },
  };
}

// Use the shared readiness state. Visiting Home must never request a grant,
// start a download or launch a second probe of the speech engine.
function VoiceShortcut({ onOpen }: { onOpen: () => void }) {
  const { settings } = useSettings();
  const os = useOsType();
  const access = useContext(VoiceAccess);
  const binding = settings?.bindings?.transcribe?.current_binding?.trim();
  const model =
    useModelStore((s) => s.currentModel) || settings?.selected_model;
  const installed = useModelStore(
    (s) => s.models.find((m) => m.id === model)?.is_downloaded,
  );
  const shortcut = binding ? formatKeyCombination(binding, os) : "";
  const available =
    shortcut &&
    installed &&
    (!access || (access.status === "ready" && !access.modelError));
  const instruction = meetingI18n.t(
    settings?.push_to_talk === false
      ? "workspace.pressToTalk"
      : settings?.tap_to_lock
        ? "workspace.holdOrTap"
        : "workspace.holdToTalk",
  );
  return (
    <button
      type="button"
      className="ws-secondary a1-voice"
      onClick={onOpen}
      title={available ? instruction + " · " + shortcut : undefined}
    >
      <AudioLines size={16} />
      {meetingI18n.t("a1Home.tryVoice", "Try voice typing")}
      {available && (
        <>
          <kbd>{shortcut}</kbd>
          <span className="sr-only">{instruction}</span>
        </>
      )}
    </button>
  );
}

export function Agenda({
  primary,
  utilities,
  welcomeNote,
  onPractice,
  onRecord,
  events,
  onOpen,
  onFile,
  cursor,
  selection,
  onConnect,
  connected,
  reminders,
  loadedAt,
  calendarFailed,
}: {
  primary: ReactNode;
  utilities: ReactNode;
  welcomeNote?: ReactNode;
  onPractice: () => void;
  onRecord?: () => void;
  events: CalendarEvent[];
  onOpen: (e: CalendarEvent) => void;
  onFile?: (event: CalendarEvent) => void;
  selection: { current: { day: Date | null; event: string } };
  cursor?: { current: string | null };
  onConnect: () => void;
  connected: boolean;
  reminders: boolean;
  loadedAt: number;
  calendarFailed: boolean;
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage || i18n.language || "en";
  const formats = useMemo(() => agendaFormats(locale), [locale]);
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
  const [choice, choose] = useState<Date | null>(selection.current.day);
  const [featuredId, setFeaturedId] = useState(selection.current.event);
  const [compact, setCompact] = useState(true);
  function setChoice(d: Date | null) {
    selection.current.day = d;
    feature("");
    choose(d);
    if (!d) setCompact(false);
  }
  function feature(id: string) {
    selection.current.event = id;
    setFeaturedId(id);
  }
  // Store a date rather than an index. Calendar refreshes can insert earlier
  // events or remove the first visible day while the person is browsing.
  const [anchor, setAnchor] = useState<string | null>(
    () => cursor?.current ?? null,
  );
  const now = useMemo(() => new Date(loadedAt), [loadedAt]);
  // The native query covers now through 30 x 24 hours. Calendar dates
  // within that absolute range can be 23 or 25 hours long.
  const through = useMemo(() => new Date(loadedAt + 30 * 86400000), [loadedAt]);
  const groups = useMemo(() => agendaDays(events, now), [events, now]);
  const selected =
    choice &&
    dateKey(choice) >= dateKey(now) &&
    dateKey(choice) <= dateKey(through)
      ? choice
      : now;
  const showing = connected && !!choice;
  const dates = Array.from(groups.keys());
  const match = anchor ? dates.findIndex((key) => key >= anchor) : 0;
  const start = match === -1 ? Math.max(0, dates.length - 1) : match;
  function moveTo(index: number) {
    const key = index > 0 ? dates[index] : null;
    setAnchor(key);
    feature("");
    if (cursor) cursor.current = key;
    setExpanded(false);
  }
  function rememberEvent(key: string) {
    // Week view and expanded dates can expose meetings beyond the two-day
    // window. Keep the opened event reachable when Home mounts again.
    if (cursor && (showing || !dates.slice(start, start + 2).includes(key))) {
      cursor.current = dates[0] === key ? null : key;
    }
  }
  const days = showing
    ? groups.has(dateKey(selected))
      ? [dateKey(selected)]
      : []
    : dates.slice(start);
  const visible = days
    .slice(0, expanded ? undefined : 2)
    .flatMap((key) => groups.get(key) ?? []);
  const featured = visible.find((e) => e.id === featuredId) ?? visible[0];
  const featuredDate = featured
    ? new Date(Math.max(loadedAt, featured.start * 1000))
    : selected;
  return (
    <section
      className="personal-agenda"
      aria-label={t("workspace.personal.comingUp")}
    >
      <div className="fn-postcard a1-horizon">
        <Scenery />
        <div>
          <h1 className="sr-only">{t("desktop.meetings")}</h1>
          <p className="a1-greeting">
            {now.getHours() < 5 || now.getHours() >= 18
              ? t("a1Home.evening", "Good evening.")
              : now.getHours() < 12
                ? t("a1Home.morning", "Good morning.")
                : t("a1Home.afternoon", "Good afternoon.")}
          </p>
          <time dateTime={dateKey(now)}>
            {now.toLocaleDateString(locale, {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </time>
        </div>
      </div>
      <div className="a1-tools">
        {primary}
        <VoiceShortcut onOpen={onPractice} />
        {!connected && onRecord && (
          <button type="button" className="ws-secondary" onClick={onRecord}>
            <Mic size={16} />
            {t("a1Home.record", "Set up recording")}
          </button>
        )}
        <div className="a1-utilities">{utilities}</div>
      </div>
      {welcomeNote}
      {connected && (showing || compact) && !calendarFailed && (
        <AgendaWeek
          compact={!showing}
          groups={groups}
          now={now}
          selected={showing ? selected : featuredDate}
          through={through}
          onSelect={(date) => {
            setChoice(date);
            if (dateKey(date) === dateKey(now)) moveTo(0);
          }}
        />
      )}
      <header>
        <h2>{t("workspace.personal.comingUp")}</h2>
        <div className="ss-calendar-tools">
          {connected && !showing && dates.length > 0 && (
            <div className="ss-agenda-pagination">
              <button
                type="button"
                className="ws-text-button"
                disabled={start === 0}
                aria-label={t("calendarFlow.previousDay", "Previous day")}
                onClick={() => moveTo(start - 1)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ws-text-button"
                onClick={() => moveTo(0)}
                disabled={!anchor && !expanded}
              >
                {t("calendarFlow.today", "Today")}
              </button>
              <button
                type="button"
                className="ws-text-button"
                disabled={start + 1 >= dates.length}
                aria-label={t("calendarFlow.nextDay", "Next day")}
                onClick={() => moveTo(start + 1)}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          {connected && (
            <button
              className="ws-text-button"
              disabled={calendarFailed}
              aria-pressed={showing}
              onClick={() => {
                const first = groups.get(dates[start])?.[0];
                setChoice(
                  showing
                    ? null
                    : start && first
                      ? new Date(first.start * 1000)
                      : now,
                );
              }}
            >
              <CalendarDays size={15} />
              {t("calendarFlow.week", "Week")}
            </button>
          )}
          <button className="ws-text-button" onClick={onConnect}>
            {!connected && <CalendarDays size={15} />}
            {connected
              ? t("calendarFlow.calendars", "Calendars")
              : t("calendarFlow.addCalendar", "Add calendar")}
          </button>
          {connected && (
            <button
              className="ws-text-button ss-reminders"
              onClick={onConnect}
              aria-label={
                reminders
                  ? t(
                      "calendarFlow.bellOn",
                      "Calendar reminders on · Manage reminders",
                    )
                  : t(
                      "calendarFlow.bellOff",
                      "Calendar reminders off · Manage reminders",
                    )
              }
            >
              {reminders ? <Bell size={16} /> : <BellOff size={16} />}
            </button>
          )}
        </div>
      </header>
      {calendarFailed && (
        <p role="status">
          {t(
            "calendarFlow.refreshFailed",
            "Calendar refresh failed. Check your calendar connection.",
          )}
        </p>
      )}
      {calendarFailed ? null : !days.length ? (
        <div className="agenda-empty">
          {showing
            ? t("calendarFlow.emptyDay", "No upcoming meetings for this day.")
            : connected
              ? t(
                  "workspace.collection.noAgenda",
                  "No upcoming meetings. Start a note whenever you like.",
                )
              : t(
                  "workspace.collection.connectCalendar",
                  "Connect a calendar to prepare notes before a call.",
                )}
        </div>
      ) : (
        <div className="agenda-list ss-agenda-days">
          {days.slice(0, expanded ? undefined : 2).map((key) => {
            const meetings = groups.get(key)!;
            // Match agendaDays when an ongoing meeting started yesterday.
            const date = new Date(Math.max(loadedAt, meetings[0].start * 1000));
            const label = day(date.getTime() / 1000);
            return (
              <section className="ss-agenda-day" key={key}>
                <h3
                  className={key === dateKey(now) ? "sr-only" : undefined}
                  aria-label={label}
                  title={label}
                >
                  <time
                    dateTime={key}
                    aria-current={
                      !showing && key === dateKey(now) ? "date" : undefined
                    }
                    className="ss-agenda-date"
                  >
                    <b>{formats.number.format(date.getDate())}</b>
                    <span>
                      {formats.month.format(date)}
                      <small>{formats.weekday.format(date)}</small>
                    </span>
                  </time>
                </h3>
                <div className="ss-agenda-events">
                  {meetings.map((event) => (
                    <div
                      className="ss-agenda-event"
                      key={event.id}
                      data-featured={featured === event}
                    >
                      <button
                        className={
                          featured === event
                            ? "ss-open-event fn-title"
                            : "ss-open-event"
                        }
                        data-agenda-id={event.id}
                        style={{
                          borderInlineStartColor: event.color || undefined,
                        }}
                        onClick={() => {
                          feature(event.id);
                          rememberEvent(key);
                          onOpen(event);
                        }}
                        title={t("workspace.personal.openMeetingNote")}
                      >
                        <span dir="auto">{event.title}</span>
                        {event.start <= Date.now() / 1000 && (
                          <small>{t("workspace.personal.now")}</small>
                        )}
                        <time>
                          {event.all_day
                            ? t("a1Home.allDay", "All day")
                            : formats.range(event.start, event.end)}
                        </time>
                      </button>
                      {onFile && (
                        <button
                          type="button"
                          className="ss-file-event"
                          aria-label={t("workspace.libraryTools.add")}
                          aria-description={event.title}
                          title={t(
                            "calendarFlow.fileEvent",
                            "Add to folder · {{title}}",
                            { title: event.title },
                          )}
                          disabled={joining !== null}
                          onClick={() => {
                            rememberEvent(key);
                            onFile(event);
                          }}
                        >
                          <FolderPlus size={16} aria-hidden="true" />
                        </button>
                      )}
                      {event.join_url?.startsWith("https://") && (
                        <button
                          className="ss-join-event"
                          aria-label={
                            t("workspace.personal.join") + " " + event.title
                          }
                          disabled={joining !== null}
                          aria-busy={joining === event.id}
                          onClick={() => void join(event.id)}
                        >
                          {t("workspace.personal.join")}
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </button>
                      )}
                      {featured === event && !!event.attendees && (
                        <div className="fn-guests">
                          {Array.from(
                            { length: Math.min(3, event.attendees) },
                            (_, i) => (
                              <Portrait
                                key={i}
                                identity={event.id + "-guest-" + i}
                                size={42}
                                interactive
                                label={t("field.guest", {
                                  number: i + 1,
                                })}
                              />
                            ),
                          )}
                          {event.attendees > 3 && (
                            <small>+{event.attendees - 3}</small>
                          )}
                        </div>
                      )}
                      <button
                        className="fn-select"
                        aria-label={t("field.feature", {
                          title: event.title,
                        })}
                        aria-pressed={featured === event}
                        onClick={() => feature(event.id)}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
          {days.length > 2 && (
            <button
              className="ws-text-button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <ChevronDown size={13} />
              {expanded
                ? t("desktop.showLess")
                : t("desktop.moreDates", {
                    count: days.length - 2,
                  })}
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

// Limit the initial SVG work for large address books. Search always runs
// across the whole directory, including entries outside the current batch.
const directoryBatch = 48;

export function Directory({
  kind,
  onChoose,
}: {
  kind: keyof typeof categories;
  onChoose: (filter: string) => void;
}) {
  const [rows, setRows] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(directoryBatch);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const firstAdded = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (limit > directoryBatch) firstAdded.current?.focus();
  }, [limit]);
  useEffect(() => {
    let disposed = false;
    (kind === "folder" ? api.folders() : api.labels(null, kind))
      .then((list) => {
        if (disposed) return;
        setRows(list);
        setState("ready");
      })
      .catch(() => {
        if (!disposed) setState("error");
      });
    return () => {
      disposed = true;
    };
  }, [kind, attempt]);

  const results = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return term
      ? rows.filter((row) => row.toLocaleLowerCase().includes(term))
      : rows;
  }, [rows, query]);
  function filter(text: string) {
    setQuery(text);
    setLimit(directoryBatch);
  }
  function clear() {
    filter("");
    search.current?.focus();
  }
  return (
    <section className="personal-directory">
      <header>
        <h1>{categories[kind]}</h1>
        {state === "ready" && (
          <span className="ss-directory-total" role="status">
            {query.trim() ? results.length.toLocaleString() + " / " : ""}
            {rows.length.toLocaleString()}
          </span>
        )}
      </header>
      <label className="ws-search">
        <Search size={17} aria-hidden="true" />
        <input
          ref={search}
          type="search"
          aria-label={meetingI18n.t("workspace.personal.filterNames")}
          placeholder={meetingI18n.t("workspace.personal.filterNames")}
          value={query}
          onChange={(e) => filter(e.target.value)}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return;
            if (event.key === "Enter" && results.length === 1) {
              event.preventDefault();
              onChoose(kind + ":" + results[0]);
            }
            if (event.key === "Escape" && query) {
              event.preventDefault();
              event.stopPropagation();
              clear();
            }
          }}
        />
      </label>
      {state === "loading" ? (
        <p className="ws-loading" role="status">
          {meetingI18n.t("common.loading")}
        </p>
      ) : state === "error" ? (
        <div className="ss-directory-empty" role="alert">
          <p>
            {meetingI18n.t(
              "workspace.collection.directoryError",
              "Couldn’t load this list.",
            )}
          </p>
          <button
            className="ws-secondary"
            onClick={() => {
              setState("loading");
              setAttempt((value) => value + 1);
            }}
          >
            {meetingI18n.t("workspace.retry")}
          </button>
        </div>
      ) : !rows.length ? (
        <div className="ss-directory-empty">
          {kind === "folder" ? (
            <FolderStack empty size={42} />
          ) : kind === "person" ? (
            <Avatar identity="self" mine size={58} />
          ) : (
            <Building2 size={30} aria-hidden="true" />
          )}
          <p>
            {meetingI18n.t("workspace.personal.openANoteAndChooseOrganizeTo")}
          </p>
        </div>
      ) : !results.length ? (
        <div className="ss-directory-empty">
          <p>{meetingI18n.t("workspace.noResults")}</p>
          <button className="ws-secondary" type="button" onClick={clear}>
            {meetingI18n.t("workspace.clearSearch")}
          </button>
        </div>
      ) : (
        <div className="ss-directory-items">
          {results.slice(0, limit).map((row, index) => (
            <button
              key={row}
              ref={index === limit - directoryBatch ? firstAdded : undefined}
              onClick={() => onChoose(kind + ":" + row)}
            >
              {kind === "folder" ? (
                <FolderStack size={30} />
              ) : kind === "person" ? (
                <Avatar identity={row} size={44} />
              ) : (
                <Building2 size={23} aria-hidden="true" />
              )}
              <span dir="auto">{row}</span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      {results.length > limit && (
        <button
          type="button"
          className="ws-secondary ws-load-more"
          onClick={() => setLimit(limit + directoryBatch)}
        >
          {meetingI18n.t("workspace.loadMore")}
        </button>
      )}
    </section>
  );
}
