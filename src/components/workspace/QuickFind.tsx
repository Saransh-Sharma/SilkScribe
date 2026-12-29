import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Building2,
  CalendarDays,
  FileText,
  Folder,
  Home,
  Library,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { CalendarEvent } from "@/bindings";
import { api, type DocumentSummary } from "./api";
import { day, clock } from "./Personal";
import "./quickFind.css";

type Action = {
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
};
type Props = {
  folders: string[];
  upcoming: CalendarEvent[];
  close: () => void;
  note: (event?: CalendarEvent) => void;
  read: (meeting: DocumentSummary) => void;
  go: (page: string, filter?: string) => void;
};

export function QuickFind({ folders, upcoming, close, note, read, go }: Props) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [results, setResults] = useState<{
    term: string;
    rows: DocumentSummary[];
    failed?: boolean;
  }>();
  const [people, setPeople] = useState<string[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const term = query.trim();
  const needle = term.toLocaleLowerCase();
  const matches = (value: string) => value.toLocaleLowerCase().includes(needle);
  useLayoutEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    input.current?.focus();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let current = true;
    for (const kind of ["person", "company"] as const) {
      void api
        .labels(null, kind)
        .then((rows) => {
          if (current) (kind === "person" ? setPeople : setCompanies)(rows);
        })
        .catch(() => {
          /* Directory search is optional when local labels are unavailable. */
        });
    }
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(
      () => {
        void api
          .library(term, "all", 0, null, null)
          .then((rows) => {
            if (current) setResults({ term, rows: rows.slice(0, 6) });
          })
          .catch(() => {
            if (current) setResults({ term, rows: [], failed: true });
          });
      },
      term ? 150 : 0,
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [term]);

  const actions: Action[] = [];
  const pending = results?.term !== term;
  if (results?.term === term)
    for (const row of results.rows)
      actions.push({
        group: term ? t("desktop.meetings") : t("workspace.recent"),
        label: row.title,
        hint: row.match_excerpt || day(row.meeting_date ?? row.created_at),
        icon: FileText,
        run: () => read(row),
      });
  for (const event of upcoming.filter((e) => matches(e.title)).slice(0, 3)) {
    actions.push({
      group: t("workspace.personal.comingUp"),
      label: event.title,
      hint: day(event.start) + " · " + clock(event.start),
      icon: CalendarDays,
      run: () => note(event),
    });
  }
  if (term)
    for (const [kind, group, icon, names] of [
      ["folder", t("desktop.folders"), Folder, folders],
      ["person", t("desktop.people"), Users, people],
      ["company", t("desktop.companies"), Building2, companies],
    ] as const) {
      for (const name of names.filter(matches).slice(0, 4))
        actions.push({
          group,
          label: name,
          icon,
          run: () => go("library", kind + ":" + name),
        });
    }
  const group = t("desktop.navigation");
  if (matches(t("workspace.personal.newNote")))
    actions.push({
      group,
      label: t("workspace.personal.newNote"),
      icon: Plus,
      run: () => note(),
    });
  for (const [page, label, icon] of [
    ["home", t("workspace.home"), Home],
    ["library", t("workspace.library"), Library],
    ["chat", t("workspace.personal.chat"), MessageSquare],
    ["recipes", t("workspace.personal.recipes"), BookOpen],
    ["voice", t("workspace.personal.voiceTyping"), AudioLines],
    ["folder", t("desktop.folders"), Folder],
    ["person", t("desktop.people"), Users],
    ["company", t("desktop.companies"), Building2],
    ["settings", t("workspace.settings"), Settings],
  ] as const)
    if (matches(label))
      actions.push({ group, label, icon, run: () => go(page) });
  const index = Math.min(cursor, actions.length - 1);
  const choose = (item: Action) => {
    panel.current?.close();
    close();
    item.run();
  };
  useLayoutEffect(() => {
    panel.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [index, term, pending]);
  return (
    <dialog
      className="ss-find"
      ref={panel}
      aria-label={t("desktop.find")}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div>
        <div className="ss-find-query">
          <Search size={19} />
          <input
            ref={input}
            type="text"
            role="combobox"
            autoComplete="off"
            aria-label={t("desktop.find")}
            placeholder={t("desktop.findHint")}
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="ss-find-options"
            aria-activedescendant={index >= 0 ? "ss-hit-" + index : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                if (!pending && actions[index]) choose(actions[index]);
              } else if (
                actions.length &&
                (e.key === "ArrowDown" || e.key === "ArrowUp")
              ) {
                e.preventDefault();
                setCursor(
                  (index + (e.key === "ArrowDown" ? 1 : -1) + actions.length) %
                    actions.length,
                );
              }
            }}
          />
          <button
            type="button"
            onClick={close}
            aria-label={t("desktop.closeFind")}
          >
            {t("desktop.escapeKey")}
          </button>
        </div>
        <div
          className="ss-find-list"
          id="ss-find-options"
          role="listbox"
          aria-label={t("desktop.find")}
          aria-busy={pending}
        >
          {actions.map(({ label, hint, icon: Icon, group }, i) => (
            <div key={i} role="presentation">
              {actions[i - 1]?.group !== group && (
                <div className="ss-find-group" aria-hidden>
                  {group}
                </div>
              )}
              <div
                role="option"
                id={"ss-hit-" + i}
                aria-selected={index === i}
                aria-label={group + " · " + label}
                onMouseDown={(e) => e.preventDefault()}
                onPointerMove={(e) => {
                  if (e.pointerType === "mouse") setCursor(i);
                }}
                onClick={() => choose(actions[i])}
              >
                <Icon size={16} />
                <span dir="auto">{label}</span>
                {hint && <small dir="auto">{hint}</small>}
                <ArrowUpRight size={15} />
              </div>
            </div>
          ))}
        </div>
        <footer role="status">
          {pending
            ? t("desktop.findPending")
            : results.failed
              ? t("desktop.findFailure")
              : actions.length
                ? t("desktop.findHelp")
                : t("workspace.noResults")}
        </footer>
      </div>
    </dialog>
  );
}
