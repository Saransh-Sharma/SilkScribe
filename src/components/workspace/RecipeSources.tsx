import meetingI18n from "i18next";
import { useTranslation } from "react-i18next";
import { useState, useEffect, useMemo } from "react";
import { listen } from "@tauri-apps/api/event";
import { X, Library } from "lucide-react";
import { api, type DocumentSummary } from "./api";
import type { CalendarEvent } from "@/bindings";
import {
  emptySelection,
  filterSources,
  useChats,
  type Selection,
} from "./recipeLibrary";

export async function loadMeetings(filter = "all") {
  const rows: DocumentSummary[] = [];
  const seen = new Set<string>();
  for (;;) {
    const page = await api.list("", filter, rows.length);
    if (!page.length) break;
    // Never prune history from a partial page set while the library changes.
    for (const row of page) {
      if (seen.has(row.id)) throw new Error("Meeting list changed. Try again.");
      seen.add(row.id);
    }
    rows.push(...page);
    if (page.length < 100) break;
  }
  return rows.filter((d) => d.source !== "dictation");
}

// A quit between the SQLite commit and the redaction event must not leave
// derived content in the local chat store. Run even when Chat stays closed.
export function useChatRecovery() {
  useEffect(() => {
    const before = useChats.getState().threads;
    if (!before.length) return;
    let current = true;
    void loadMeetings()
      .then((docs) => {
        const chats = useChats.getState();
        if (current && before === chats.threads) chats.reconcile(docs);
      })
      .catch(() => {
        // No destructive cleanup on failed reads. Ask checks again before display.
      });
    return () => {
      current = false;
    };
  }, []);
}

export function useSources(
  documentId?: string,
  includePrivate = false,
  live = false,
) {
  const [selection, setSelection] = useState<Selection>(() =>
    documentId
      ? { ...emptySelection, kind: "selected", ids: [documentId] }
      : emptySelection,
  );
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [membership, setMembership] = useState<{
    filter: string;
    docs: DocumentSummary[];
  } | null>(null);
  const [error, setError] = useState("");
  const [version, bump] = useState(0);
  const [loading, setLoading] = useState(true);
  const filter =
    ["folder", "person", "company"].includes(selection.kind) && selection.label
      ? selection.kind + ":" + selection.label
      : "";
  useEffect(() => {
    if (live) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const off = listen("workspace-updated", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!disposed) bump((v) => v + 1);
      }, 250);
    }).catch(() => null);
    return () => {
      disposed = true;
      clearTimeout(timer);
      void off.then((fn) => fn?.());
    };
  }, [live]);
  useEffect(() => {
    if (live) return;
    let current = true;
    setLoading(true);
    setError("");
    void Promise.all([
      loadMeetings(),
      filter ? loadMeetings(filter) : Promise.resolve([]),
    ])
      .then(([all, subset]) => {
        if (!current) return;
        useChats.getState().reconcile(all);
        setDocs(all);
        setMembership({ filter, docs: subset });
      })
      .catch(() => {
        if (current) {
          setDocs([]);
          setMembership(null);
          setError("Could not read your meetings. Reopen this view to retry.");
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [filter, version, live]);
  const chosen = useMemo(
    () =>
      filterSources(
        filter ? (membership?.filter === filter ? membership.docs : []) : docs,
        selection,
        Date.now(),
        includePrivate,
      ),
    [docs, membership, filter, selection, includePrivate],
  );
  return {
    selection,
    setSelection,
    docs,
    setDocs,
    chosen,
    error,
    loading,
    includePrivate,
  };
}

export function RecipeSources({
  sources,
  single = false,
  disabled = false,
  open = false,
}: {
  sources: ReturnType<typeof useSources>;
  single?: boolean;
  disabled?: boolean;
  open?: boolean;
}) {
  const { t } = useTranslation();
  const { selection, setSelection, docs, chosen, error } = sources;
  const [expanded, setExpanded] = useState(open);
  const [labels, setLabels] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const { kind, ids } = selection;
  const eligible = docs.filter(
    (d) => sources.includePrivate || d.segment_count > 0,
  );
  useEffect(() => {
    if (!["folder", "person", "company"].includes(kind)) return;
    let current = true;
    setLabels([]);
    void Promise.all([
      api.labels(null, kind).catch(() => []),
      kind === "folder" ? api.folders() : Promise.resolve([]),
    ])
      .then((parts) => {
        if (current) setLabels([...new Set<string>(parts.flat())].sort());
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [kind]);
  function select(next: string[]) {
    setSelection({ ...emptySelection, kind: "selected", ids: next });
  }
  const [page, setPage] = useState(0);
  const rows =
    kind === "selected"
      ? eligible.filter((d) =>
          d.title.toLowerCase().includes(query.toLowerCase()),
        )
      : chosen;
  const pageSize = 50;
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const selected = new Set(ids);
  useEffect(
    () => setPage(0),
    [kind, query, selection.label, selection.from, selection.until],
  );
  const selector =
    kind === "selected"
      ? "Selected meetings"
      : kind === "all"
        ? "All meetings"
        : kind === "date"
          ? "Date range"
          : kind === "week"
            ? "Past 7 days"
            : selection.label || "Choose " + kind;
  return (
    <fieldset disabled={disabled} className="rc-sources">
      <div className="rc-row">
        <button
          type="button"
          className="rc-chip"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <Library size={14} />
          {selector} · {chosen.length}
        </button>
        {chosen.length <= 4 &&
          kind !== "all" &&
          chosen.map((d) => (
            <button
              type="button"
              className="rc-chip"
              key={d.id}
              aria-label={"Remove " + d.title}
              onClick={() =>
                select(chosen.filter((x) => x.id !== d.id).map((x) => x.id))
              }
            >
              <span>{d.title}</span>
              <X size={13} />
            </button>
          ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {expanded && (
        <div className="rc-card rc-stack">
          <div className="rc-row">
            <select
              aria-label={meetingI18n.t("workspace.personal.meetingScope")}
              value={kind}
              onChange={(e) =>
                setSelection({ ...emptySelection, kind: e.target.value })
              }
            >
              <option value="selected">
                {meetingI18n.t("workspace.personal.selectedMeetings")}
              </option>
              <option value="all">
                {meetingI18n.t("workspace.personal.allMeetings")}
              </option>
              <option value="week">
                {meetingI18n.t("workspace.personal.past7Days")}
              </option>
              <option value="date">
                {meetingI18n.t("workspace.personal.dateRange")}
              </option>
              <option value="folder">
                {meetingI18n.t("workspace.personal.folder")}
              </option>
              <option value="person">
                {meetingI18n.t("workspace.personal.person")}
              </option>
              <option value="company">
                {meetingI18n.t("workspace.personal.company")}
              </option>
            </select>
            {kind === "date" && (
              <>
                <input
                  aria-label={meetingI18n.t("workspace.personal.fromDate")}
                  type="date"
                  value={selection.from}
                  onChange={(e) =>
                    setSelection({ ...selection, from: e.target.value })
                  }
                />
                <input
                  aria-label={meetingI18n.t("workspace.personal.throughDate")}
                  type="date"
                  value={selection.until}
                  onChange={(e) =>
                    setSelection({ ...selection, until: e.target.value })
                  }
                />
              </>
            )}
            {["folder", "person", "company"].includes(kind) && (
              <select
                aria-label={"Choose " + kind}
                value={selection.label}
                onChange={(e) =>
                  setSelection({ ...selection, label: e.target.value })
                }
              >
                <option value="">
                  {labels.length
                    ? "Choose " + kind
                    : "Add a " + kind + " in a meeting first"}
                </option>
                {labels.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            )}
            {kind === "selected" && (
              <input
                type="search"
                aria-label={meetingI18n.t("workspace.personal.findAMeeting")}
                placeholder={meetingI18n.t("workspace.personal.findAMeeting")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
          </div>
          <div className="rc-source-list">
            {rows
              .slice(currentPage * pageSize, (currentPage + 1) * pageSize)
              .map((d) => (
                <label key={d.id}>
                  <input
                    type={single ? "radio" : "checkbox"}
                    checked={kind !== "selected" || selected.has(d.id)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? single
                            ? [d.id]
                            : [...ids, d.id]
                          : chosen
                              .filter((x) => x.id !== d.id)
                              .map((x) => x.id),
                      )
                    }
                  />
                  <span>{d.title}</span>
                  <small>
                    {new Date(d.created_at * 1000).toLocaleDateString()}
                  </small>
                </label>
              ))}
          </div>
          {lastPage > 0 && (
            <div className="rc-row">
              <button
                type="button"
                className="ws-text-button"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                {t("workspace.recipes.previousSources", {
                  defaultValue: "Previous meetings",
                })}
              </button>
              <span>
                {currentPage + 1} / {lastPage + 1}
              </span>
              <button
                type="button"
                className="ws-text-button"
                disabled={currentPage === lastPage}
                onClick={() => setPage(currentPage + 1)}
              >
                {t("workspace.recipes.nextSources", {
                  defaultValue: "Next meetings",
                })}
              </button>
            </div>
          )}
          <p className="ws-meta">
            {chosen.length} {meetingI18n.t("workspace.personal.included")}{" "}
            {docs.length - chosen.length}{" "}
            {meetingI18n.t("workspace.personal.excluded")}{" "}
            {sources.includePrivate
              ? "Includes your private notes. Dictations stay out."
              : "Speech only. Dictations and private notes stay out."}
          </p>
        </div>
      )}
    </fieldset>
  );
}

export function CalendarSources({
  multiple,
  onChange,
}: {
  multiple: boolean;
  onChange: (text: string) => void;
}) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => {
    void api
      .upcomingMeetings()
      .then((rows) =>
        setEvents(
          rows.filter(
            (e) =>
              !e.all_day &&
              e.end > Date.now() / 1000 &&
              !("cancelled" in e && e.cancelled),
          ),
        ),
      )
      .catch(() => {});
  }, []);
  const label = (e: CalendarEvent) =>
    e.title +
    " · " +
    new Date(e.start * 1000).toLocaleString() +
    " – " +
    new Date(e.end * 1000).toLocaleTimeString();
  return (
    <div className="rc-card rc-stack">
      <h3>{meetingI18n.t("workspace.personal.includeUpcomingEvents")}</h3>
      {events.length === 0 && (
        <p>
          {meetingI18n.t(
            "workspace.personal.connectAReadOnlyCalendarInSettings",
          )}
        </p>
      )}
      {events.map((e) => (
        <label key={e.id} className="rc-row">
          <input
            type={multiple ? "checkbox" : "radio"}
            checked={selected.includes(e.id)}
            onChange={(event) => {
              const ids = event.target.checked
                ? multiple
                  ? [...selected, e.id]
                  : [e.id]
                : selected.filter((id) => id !== e.id);
              setSelected(ids);
              onChange(
                events
                  .filter((item) => ids.includes(item.id))
                  .map(label)
                  .join("\n"),
              );
            }}
          />
          {label(e)}
        </label>
      ))}
    </div>
  );
}
