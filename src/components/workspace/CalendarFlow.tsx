import { NotificationAccess } from "./NotificationAccess";
import { Scenery } from "../field/Scenery";
import { Portrait } from "../field/Portrait";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  CalendarDays,
  ChevronRight,
  FileInput,
  Monitor,
  NotebookPen,
  Bell,
  ArrowRight,
  LoaderCircle,
} from "lucide-react";
import type { CalendarStatus, CalendarEvent } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import SilkScribeWordmark from "../icons/SilkScribeWordmark";
import { WsToggle } from "./controls";
import { api } from "./api";
import { AgendaWeek } from "./AgendaWeek";
import { WorkSteps } from "../../ui/rare/WorkSteps";
import "./CalendarFlow.css";

type Provider = "mac" | "google" | "microsoft" | "file" | "feed";
interface Choice {
  id: string;
  name: string;
  color: string;
  shared: boolean;
  primary: boolean;
  selected: boolean;
  muted: boolean;
}
interface Account {
  id: string;
  label: string;
  provider: Provider;
  calendars: Choice[];
  error: string | null;
  paused: boolean;
  last_sync: number;
  revoked: boolean;
}
interface Panel {
  accounts: Account[];
  access: CalendarStatus["access"];
  google: boolean;
  microsoft: boolean;
  feeds: boolean;
  preview: Account | null;
  stats: {
    count: number;
    skipped: number;
    duplicates: number;
    first: number | null;
    last: number | null;
  } | null;
  muted_series: string[];
  show_titles: boolean;
  include_solo: boolean;
  syncing: string[];
}
type Step =
  | "welcome"
  | "providers"
  | "import"
  | "connecting"
  | "choose"
  | "result"
  | "reminders"
  | "accounts";
type Request = {
  action: string;
  attempt?: string;
  id?: string;
  provider?: Provider;
  input?: string;
  selected?: string[];
  muted?: string[];
  enabled?: boolean;
};
type Upcoming = CalendarEvent & { series?: string; sources?: string[] | null };
const manage = (request: Request) =>
  invoke<Panel>("calendar_manage", { request });
const names: Record<Provider, string> = {
  google: "Google Calendar",
  microsoft: "Microsoft Outlook",
  mac: "Calendars on this Mac",
  file: "Calendar snapshot",
  feed: "Calendar subscription",
};
const flowKey = "ss-calendar-onboarding";
const format = (time: number) =>
  new Date(time * 1000).toLocaleString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
function service(event: Upcoming) {
  const host = event.join_url ? new URL(event.join_url).hostname : "";
  if (host === "meet.google.com") return "Google Meet";
  if (host.includes("teams.")) return "Microsoft Teams";
  if (host.includes("zoom.")) return "Zoom";
  return host;
}

function initialStep(onboarding: boolean): Step {
  if (!onboarding) return "accounts";
  const saved = localStorage.getItem(flowKey);
  if (saved === "reminders" || saved === "result" || saved === "providers")
    return saved;
  return "welcome";
}

type Props = {
  onFinish?: (openId?: string) => Promise<void>;
};
export function CalendarFlow({ onFinish }: Props) {
  const { t } = useTranslation();
  const { getSetting, updateSetting } = useSettings();
  const onboarding = !!onFinish;
  const [step, setStep] = useState<Step>(() => initialStep(onboarding));
  const [panel, setPanel] = useState<Panel>();
  const [source, setSource] = useState<Account>();
  const [provider, setProvider] = useState<Provider>("mac");
  const [reconnect, setReconnect] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feed, setFeed] = useState("");
  const [upcoming, setUpcoming] = useState<Upcoming[]>([]);
  const [remove, setRemove] = useState("");
  const [download, setDownload] = useState<number | null>(null);
  const attempt = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);
  const epoch = useRef(0);
  const alive = useRef(false);
  const direct = provider === "google" || provider === "microsoft";
  const active = source && panel?.accounts.find((a) => a.id === source.id);
  const root: Step = onboarding ? "providers" : "accounts";
  const blocked = panel?.access === "write_only" || panel?.access === "denied";
  const go = (next: Step) => {
    setStep(next);
    setError("");
    setRemove("");
    if (onboarding && next !== "welcome")
      localStorage.setItem(
        flowKey,
        ["result", "reminders"].includes(next) ? next : "providers",
      );
    else if (onboarding) localStorage.removeItem(flowKey);
  };
  const stop = () => {
    epoch.current++;
    if (attempt.current)
      void manage({ action: "cancel", attempt: attempt.current }).catch(
        () => {},
      );
    attempt.current = "";
    setBusy(false);
    setFeed("");
    setEditing(false);
    setSource(undefined);
    setReconnect("");
  };
  const cancel = (next: Step = root) => {
    stop();
    go(next);
  };
  const finish = async (id?: string) => {
    if (!onFinish) {
      await emit("calendar-open-note", id ?? "new").catch((e) =>
        setError(String(e)),
      );
      return;
    }
    stop();
    try {
      await onFinish(id);
      localStorage.removeItem(flowKey);
    } catch (e) {
      setError(String(e));
    }
  };
  const reload = async () => {
    const version = epoch.current;
    try {
      const [info, events] = await Promise.all([
        manage({ action: "list", attempt: attempt.current }),
        api.upcomingMeetings(),
      ]);
      if (!alive.current || version !== epoch.current) return;
      setPanel(info);
      setUpcoming(events);
    } catch (e) {
      if (alive.current && version === epoch.current) setError(String(e));
    }
  };
  useEffect(() => {
    alive.current = true;
    void reload();
    const refresh = () => {
      void reload();
    };
    const off = listen("calendar-updated", refresh).catch(() => null);
    const downloads = listen<{ downloaded: number; total: number }>(
      "workspace-download",
      ({ payload }) => {
        if (payload.total > 0)
          setDownload(
            payload.downloaded >= payload.total
              ? null
              : Math.round((100 * payload.downloaded) / payload.total),
          );
      },
    ).catch(() => null);
    window.addEventListener("focus", refresh);
    return () => {
      alive.current = false;
      epoch.current++;
      if (attempt.current)
        void manage({ action: "cancel", attempt: attempt.current }).catch(
          () => {},
        );
      window.removeEventListener("focus", refresh);
      void off.then((f) => f?.());
      void downloads.then((f) => f?.());
    };
  }, []);
  useEffect(() => {
    if (step !== "accounts" || onboarding) heading.current?.focus();
  }, [step]);
  useEffect(() => {
    if (step !== "import" || busy) return;
    let disposed = false;
    const off = getCurrentWebviewWindow()
      .onDragDropEvent(({ payload }) => {
        if (disposed || payload.type !== "drop") return;
        const file = payload.paths.find((p) =>
          p.toLowerCase().endsWith(".ics"),
        );
        if (file) void connect("file", file);
      })
      .catch(() => null);
    return () => {
      disposed = true;
      void off.then((f) => f?.());
    };
  }, [step, busy]);

  const run = async (request: Request, done?: (next: Panel) => void) => {
    const version = ++epoch.current;
    setBusy(true);
    setError("");
    try {
      const next = await manage(request);
      if (version !== epoch.current) return;
      setPanel(next);
      done?.(next);
      if (request.action !== "discover") void reload();
    } catch (error) {
      if (version === epoch.current) {
        setError(String(error));
        void reload();
        heading.current?.focus();
      }
    } finally {
      if (version === epoch.current) setBusy(false);
    }
  };
  const connect = async (kind: Provider, input = "", id = "") => {
    if (attempt.current)
      void manage({ action: "cancel", attempt: attempt.current }).catch(
        () => {},
      );
    attempt.current = crypto.randomUUID();
    setProvider(kind);
    setReconnect(id);
    setEditing(false);
    go("connecting");
    setFeed("");
    await run(
      {
        action: "discover",
        attempt: attempt.current,
        provider: kind,
        input,
        id,
      },
      (next) => {
        if (next.preview) {
          setSource(next.preview);
          go("choose");
        }
      },
    );
  };
  const pickFile = async () => {
    try {
      const file = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "Calendar", extensions: ["ics"] }],
      });
      if (typeof file === "string") void connect("file", file);
    } catch (e) {
      setError(String(e));
    }
  };
  const change = (account: Account) => {
    setSource(account);
    setProvider(account.provider);
    setEditing(true);
    go("choose");
  };
  const confirm = () => {
    if (!source) return;
    const ids = (field: "selected" | "muted") =>
      source.calendars.filter((c) => c[field]).map((c) => c.id);
    void run(
      {
        action: editing ? "select" : "confirm",
        id: source.id,
        attempt: attempt.current,
        selected: ids("selected"),
        muted: ids("muted"),
      },
      (next) => {
        attempt.current = "";
        setSource(next.accounts.find((a) => a.id === source.id));
        setEditing(false);
        go("result");
      },
    );
  };
  const toggle = (id: string, field: "selected" | "muted") => {
    if (source)
      setSource({
        ...source,
        calendars: source.calendars.map((c) =>
          c.id === id ? { ...c, [field]: !c[field] } : c,
        ),
      });
  };
  const steps: Record<Step, string> = {
    welcome: t("calendarFlow.welcome", "Take notes on this Mac"),
    providers: t("calendarFlow.add", "Add your calendar"),
    accounts: t("calendarFlow.calendars", "Calendars"),
    connecting: busy
      ? direct
        ? t("calendarFlow.finishBrowser", "Finish in your browser")
        : t("calendarFlow.checking", "Checking your calendar…")
      : t("calendarFlow.retry", "Try connecting again"),
    import: t("calendarFlow.import", "Import or subscribe"),
    choose:
      panel?.stats && !editing
        ? t("calendarFlow.preview", "Preview your calendar")
        : t("calendarFlow.choose", "Choose calendars"),
    result: t("calendarFlow.next", "Coming up"),
    reminders: t("calendarFlow.reminders", "Choose reminders"),
  };
  const counts = source?.calendars.filter((c) => c.selected).length ?? 0;
  const summary = panel?.stats;
  const buttons = (
    <div className="cal-stack">
      {(["mac", "google", "microsoft"] as const).map((kind) => {
        const supported =
          kind === "mac" ? panel?.access !== "unavailable" : panel?.[kind];
        const disabled = !panel || !supported || (kind === "mac" && blocked);
        return (
          <button
            className="cal-method"
            style={{ order: disabled ? 2 : 0 }}
            disabled={busy || disabled}
            key={kind}
            onClick={() => void connect(kind)}
          >
            {kind === "mac" ? (
              <Monitor size={20} />
            ) : (
              <CalendarDays size={20} />
            )}
            <span>
              {kind === "mac"
                ? t("calendarFlow.mac", "Use Calendars on this Mac")
                : t("calendarFlow.connect", "Connect {{provider}}", {
                    provider: names[kind],
                  })}
              <small>
                {panel && !supported
                  ? t(
                      "calendarFlow.unavailable",
                      "Unavailable in this build. Use a Mac calendar or import a file.",
                    )
                  : kind === "mac"
                    ? t(
                        "calendarFlow.macHelp",
                        "macOS requests Full Access. SilkScribe only reads the calendars you choose.",
                      )
                    : kind === "google"
                      ? t(
                          "calendarFlow.googleHelp",
                          "Read calendar names and events from Google or Workspace.",
                        )
                      : t(
                          "calendarFlow.msHelp",
                          "Read basic event details from Outlook or Microsoft 365. Links in descriptions may be missing.",
                        )}
              </small>
            </span>
            {!disabled && <ChevronRight size={16} />}
          </button>
        );
      })}
      <button
        className="cal-method"
        style={{ order: 1 }}
        disabled={busy}
        onClick={() => {
          setReconnect("");
          go("import");
        }}
      >
        <FileInput size={20} />
        <span>
          {steps.import}
          <small>
            {t(
              "calendarFlow.importHelp",
              "Choose an .ics file or use a private calendar address.",
            )}
          </small>
        </span>
        <ChevronRight size={16} />
      </button>
    </div>
  );
  const macAccess = blocked && (
    <div className="cal-box">
      <p>
        {t(
          "calendarFlow.fullAccess",
          "To read Mac calendars, allow Full Access in Privacy & Security → Calendars.",
        )}
      </p>
      <div className="cal-actions">
        <button
          onClick={() =>
            void api.openCalendarPrivacy().catch((e) => setError(String(e)))
          }
        >
          {t("workspace.calendar.openSettings")}
        </button>
        <button onClick={() => void reload()}>
          {t("calendarFlow.recheck", "Check again")}
        </button>
      </div>
    </div>
  );
  const reminders = (
    <div className="cal-stack cal-controls">
      <WsToggle
        checked={getSetting("calendar_reminders") ?? true}
        disabled={busy}
        label={t("workspace.calendar.reminders")}
        hint={t(
          "calendarFlow.reminderHint",
          "About a minute before the call, while SilkScribe is open.",
        )}
        onChange={(enabled) =>
          void updateSetting("calendar_reminders", enabled)
        }
      />
      {(getSetting("calendar_reminders") ?? true) && <NotificationAccess />}
      {onboarding && (
        <WsToggle
          checked={getSetting("suggest_meeting_notes") ?? true}
          label={t("workspace.suggestNotes.label")}
          hint={t("workspace.suggestNotes.hint")}
          onChange={(enabled) =>
            void updateSetting("suggest_meeting_notes", enabled)
          }
        />
      )}
      <WsToggle
        checked={panel?.show_titles ?? false}
        disabled={busy || !panel}
        label={t("calendarFlow.titles", "Show meeting titles in reminders")}
        hint={t(
          "calendarFlow.privacy",
          "Keep off to hide names and sensitive topics.",
        )}
        onChange={(enabled) => void run({ action: "titles", enabled })}
      />
      {!onboarding && (
        <WsToggle
          checked={panel?.include_solo ?? false}
          disabled={busy}
          label={t("calendarFlow.solo", "Include solo events")}
          hint={t(
            "calendarFlow.soloHelp",
            "Show timed events without guests or a meeting link.",
          )}
          onChange={(enabled) => void run({ action: "solo", enabled })}
        />
      )}
    </div>
  );
  const accountCard = (account: Account) => {
    const selected = account.calendars.filter((c) => c.selected);
    return (
      <div key={account.id} className="cal-box">
        <strong>{account.label}</strong>
        <p>
          {names[account.provider]} · {selected.map((c) => c.name).join(", ")}
        </p>
        <small>
          {account.paused
            ? t("calendarFlow.paused", "Paused")
            : panel?.syncing.includes(account.id)
              ? t("calendarFlow.refreshing", "Refreshing…")
              : account.last_sync
                ? t("calendarFlow.lastSync", "Last updated {{time}}", {
                    time: format(account.last_sync),
                  })
                : t("calendarFlow.never", "Waiting for first refresh")}
        </small>
        {account.error && <p role="alert">{account.error}</p>}
        {remove === account.id ? (
          <div className="cal-remove">
            <p>
              {t(
                "calendarFlow.removeHelp",
                "This removes the connection, saved credentials and its events from this Mac. Your notes and copies on other calendars stay. You can also revoke access in the provider’s account settings.",
              )}
            </p>
            <div className="cal-actions">
              <button disabled={busy} onClick={() => setRemove("")}>
                {t("common.cancel", "Cancel")}
              </button>
              <button
                disabled={busy}
                className="cal-danger"
                onClick={() =>
                  void run({ action: "disconnect", id: account.id }, () =>
                    cancel(),
                  )
                }
              >
                {t("workspace.calendar.disconnect")}
              </button>
            </div>
          </div>
        ) : (
          <div className="cal-actions">
            <button disabled={busy} onClick={() => change(account)}>
              {t("calendarFlow.change", "Change calendars")}
            </button>
            {account.provider !== "file" && (
              <button
                disabled={busy || account.paused}
                onClick={() => void run({ action: "refresh", id: account.id })}
              >
                {t("calendarFlow.refresh", "Refresh now")}
              </button>
            )}
            <button
              disabled={busy}
              onClick={() =>
                void run({
                  action: "pause",
                  id: account.id,
                  enabled: !account.paused,
                })
              }
            >
              {account.paused
                ? t("calendarFlow.resume", "Resume")
                : t("calendarFlow.pause", "Pause")}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                if (account.provider === "feed") {
                  setReconnect(account.id);
                  go("import");
                } else if (account.provider === "file") void pickFile();
                else void connect(account.provider, "", account.id);
              }}
            >
              {account.provider === "feed"
                ? t("calendarFlow.replace", "Replace address")
                : account.provider === "file"
                  ? t("calendarFlow.reimport", "Reimport")
                  : t("calendarFlow.reconnect", "Reconnect")}
            </button>
            <button disabled={busy} onClick={() => setRemove(account.id)}>
              {t("calendarFlow.disconnect", "Disconnect")}
            </button>
          </div>
        )}
      </div>
    );
  };
  // A skipped source must not be shown as a completed connection.
  const reminderOnly = step === "reminders" && !panel?.accounts.length;
  const progressSteps = reminderOnly
    ? [
        t("calendarFlow.startStep", "Welcome"),
        steps.reminders,
        t("workspace.home"),
      ]
    : [
        t("calendarFlow.sourceStep", "Choose a source"),
        step === "choose"
          ? steps.choose
          : t("calendarFlow.pickStep", "Select calendars"),
        steps.result,
        steps.reminders,
        t("workspace.home"),
      ];
  const progressIndex = reminderOnly
    ? 1
    : step === "reminders"
      ? 3
      : step === "result"
        ? 2
        : step === "choose"
          ? 1
          : 0;
  const page = (
    <section data-step={step} className="cal-flow" aria-label={steps[step]}>
      {onboarding && (
        <header className="cal-brand">
          <SilkScribeWordmark height={32} />
          {step === "welcome" && <Scenery scene={11} />}
          {step !== "welcome" && (
            <button className="cal-link" onClick={() => void finish("new")}>
              <NotebookPen size={15} />
              {t("calendarFlow.new", "New note")}
            </button>
          )}
        </header>
      )}
      {onboarding && step !== "welcome" && (
        <WorkSteps
          steps={progressSteps}
          current={progressIndex}
          label={t("calendarFlow.setupProgress", "Calendar setup progress")}
        />
      )}
      <h2 className="cal-title" tabIndex={-1} ref={heading}>
        {steps[step]}
      </h2>
      {error && (
        <div role="alert" className="cal-box">
          {error}
        </div>
      )}
      {busy && (
        <div className="cal-status" role="status">
          <LoaderCircle size={15} />
          {step === "connecting"
            ? names[provider]
            : t("calendarFlow.saving", "Updating calendars…")}
        </div>
      )}
      {download !== null && (
        <div className="cal-status">
          {t("calendarFlow.models", "Downloading model · {{progress}}%", {
            progress: download,
          })}
          <progress value={download} max={100} />
        </div>
      )}
      {step === "welcome" && (
        <>
          <p>
            {t(
              "calendarFlow.lead",
              "Prepare for calls, jot down the details that matter and turn conversations into English meeting notes.",
            )}
          </p>
          <div
            className="cal-stack cal-sample"
            aria-label={t("calendarFlow.sample", "Sample agenda")}
          >
            <small>{t("calendarFlow.example", "Example · Today")}</small>
            <AgendaWeek sample />
            <div className="cal-sample-event">
              <time>10:30</time>
              <span>
                {t("calendarFlow.sampleCall", "Design review")}
                <small>
                  {t("calendarFlow.guests", "3 guests · Google Meet")}
                </small>
              </span>
              <div className="fn-group">
                {[0, 1, 2].map((i) => (
                  <Portrait
                    key={i}
                    identity={"example" + i}
                    preview={i}
                    size={41}
                  />
                ))}
              </div>
            </div>
            <div className="cal-sample-event">
              <time>14:00</time>
              <span>
                {t("calendarFlow.sampleSync", "Product planning")}
                <small>{t("calendarFlow.guest", "1 guest · Zoom")}</small>
              </span>
            </div>
          </div>
          <p>
            {t(
              "calendarFlow.welcomeHint",
              "You can write immediately. Audio and screen permissions are separate, and meeting models may need a download.",
            )}
          </p>
          <div className="cal-actions">
            <button className="cal-primary" onClick={() => go("providers")}>
              {t("calendarFlow.started", "Get started")}
            </button>
            <button onClick={() => void finish("new")}>
              {t("setupFix.private", "Start a private note")}
            </button>
          </div>
          <button className="cal-link" onClick={() => void finish()}>
            {t("calendarFlow.home", "Open Home")}
            <ArrowRight size={16} />
          </button>
        </>
      )}
      {step === "providers" && (
        <>
          <p>
            {t(
              "calendarFlow.helper",
              "See upcoming calls and prepare notes in advance. This is optional and connects only to this Mac. No SilkScribe account needed.",
            )}
          </p>
          {buttons}
          {macAccess}
          <div className="cal-actions">
            <button onClick={() => cancel(onboarding ? "welcome" : "accounts")}>
              {t("calendarFlow.back", "Back")}
            </button>
            {onboarding && (
              <button onClick={() => cancel("reminders")}>
                {t("calendarFlow.skip", "Skip for now")}
              </button>
            )}
            {onboarding && !!panel?.accounts.length && (
              <button className="cal-primary" onClick={() => go("result")}>
                {t("calendarFlow.check", "See connected calendars")}
              </button>
            )}
          </div>
        </>
      )}
      {step === "connecting" && (
        <>
          <p>
            {direct
              ? t(
                  "calendarFlow.auth",
                  "Choose your account and allow read access. You’ll return here to choose calendars before events are synced.",
                )
              : t(
                  "calendarFlow.wait",
                  "You can continue without a calendar and come back later.",
                )}
          </p>
          {provider === "mac" && macAccess}
          <div className="cal-actions">
            <button onClick={() => cancel()}>
              {t("common.cancel", "Cancel")}
            </button>
            <button
              onClick={() =>
                provider === "file" || provider === "feed"
                  ? cancel("import")
                  : void connect(provider, "", reconnect)
              }
            >
              {t("calendarFlow.again", "Try again")}
            </button>
            <button onClick={() => cancel("providers")}>
              {t("calendarFlow.alternative", "Choose another method")}
            </button>
            {onboarding && (
              <button onClick={() => cancel("reminders")}>
                {t("calendarFlow.without", "Continue without calendar")}
              </button>
            )}
          </div>
        </>
      )}
      {step === "import" && (
        <>
          {!reconnect && (
            <div className="cal-box cal-drop">
              <FileInput size={25} />
              <strong>
                {t("calendarFlow.drop", "Drop an .ics file here")}
              </strong>
              <p>
                {t(
                  "calendarFlow.snapshotHint",
                  "A snapshot up to 4 MB. Reimport the same file to update it. Apple Calendar stays unchanged.",
                )}
              </p>
              <button onClick={() => void pickFile()}>
                {t("calendarFlow.pick", "Choose file")}
              </button>
            </div>
          )}
          {panel?.feeds && (
            <form
              className="cal-box"
              onSubmit={(e) => {
                e.preventDefault();
                void connect("feed", feed, reconnect);
              }}
            >
              <label htmlFor="cal-feed">
                {t("calendarFlow.feed", "Private subscription link")}
              </label>
              <p>
                {t(
                  "calendarFlow.secret",
                  "This address can act like a password. SilkScribe stores it in Keychain and checks for updates every 15 minutes.",
                )}
              </p>
              <input
                type="password"
                id="cal-feed"
                maxLength={8192}
                autoComplete="off"
                value={feed}
                placeholder="https:// · webcal://"
                onChange={(e) => setFeed(e.target.value)}
              />
              <button type="submit" disabled={!feed.trim()}>
                {t("calendarFlow.previewFeed", "Preview subscription")}
              </button>
            </form>
          )}
          <button onClick={() => cancel()}>
            {t("common.cancel", "Cancel")}
          </button>
        </>
      )}
      {step === "choose" && source && (
        <>
          <strong>{source.label}</strong>
          {summary && !editing ? (
            <div className="cal-box">
              <p>{names[source.provider]}</p>
              <p>
                {t(
                  "calendarFlow.stats",
                  "Events {{events}} · Skipped {{skip}} · Duplicates {{duplicates}}",
                  {
                    events: summary.count,
                    skip: summary.skipped,
                    duplicates: summary.duplicates,
                  },
                )}
              </p>
              {summary.first != null ? (
                <small>
                  {format(summary.first)}
                  {summary.last != null && summary.last !== summary.first
                    ? ` – ${format(summary.last)}`
                    : null}
                </small>
              ) : null}
              {active && (
                <p>
                  {t(
                    "calendarFlow.updates",
                    "This replaces the saved copy. Existing notes stay linked to matching occurrences.",
                  )}
                </p>
              )}
            </div>
          ) : (
            <>
              <p>
                {t(
                  "calendarFlow.chooseHelp",
                  "Provider access may cover more calendars. SilkScribe reads events only from those you select. Deselecting removes their cached events.",
                )}
              </p>
              <small aria-live="polite">
                {t("calendarFlow.count", "{{count}} selected", {
                  count: counts,
                })}
              </small>
              {[false, true].map((shared) => {
                const group = source.calendars.filter(
                  (c) => c.shared === shared,
                );
                return (
                  group.length > 0 && (
                    <fieldset key={String(shared)} className="cal-stack">
                      <legend>
                        {shared
                          ? t("calendarFlow.shared", "Shared and subscribed")
                          : t("calendarFlow.mine", "My calendars")}
                      </legend>
                      {group.map((c) => (
                        <div className="cal-choice" key={c.id}>
                          <label>
                            <input
                              type="checkbox"
                              checked={c.selected}
                              disabled={busy}
                              onChange={() => toggle(c.id, "selected")}
                            />
                            <span
                              aria-hidden="true"
                              className="cal-dot"
                              style={{ backgroundColor: c.color }}
                            />
                            {c.name}
                            {c.primary && (
                              <small>
                                {t("calendarFlow.primary", "Primary")}
                              </small>
                            )}
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={!c.muted && c.selected}
                              disabled={busy || !c.selected}
                              onChange={() => toggle(c.id, "muted")}
                            />
                            {t("calendarFlow.alerts", "Reminders")}
                          </label>
                        </div>
                      ))}
                    </fieldset>
                  )
                );
              })}
            </>
          )}
          <div className="cal-actions">
            <button
              className="cal-primary"
              disabled={!counts || busy}
              onClick={confirm}
            >
              {summary && !editing
                ? provider === "file"
                  ? t("calendarFlow.doImport", "Import")
                  : t("calendarFlow.subscribe", "Subscribe")
                : t("calendarFlow.sync", "Confirm calendars")}
            </button>
            <button onClick={() => cancel()}>
              {t("common.cancel", "Cancel")}
            </button>
          </div>
        </>
      )}
      {step === "result" && (
        <>
          {active ? accountCard(active) : panel?.accounts.map(accountCard)}
          {upcoming.length > 0 ? (
            <div className="cal-stack">
              {upcoming.slice(0, 2).map((event) => (
                <button
                  key={event.id}
                  className="cal-method"
                  onClick={() => void finish(event.id)}
                >
                  <CalendarDays size={20} />
                  <span>
                    {event.title}
                    <small>
                      {[
                        format(event.start),
                        event.sources?.[0] ?? event.calendar,
                        service(event),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  {t("calendarFlow.openNote", "Open note")}
                </button>
              ))}
            </div>
          ) : (
            <p>
              {busy
                ? t("calendarFlow.refreshing", "Refreshing…")
                : panel?.accounts.some((a) => a.error)
                  ? t(
                      "calendarFlow.failed",
                      "Couldn’t refresh. Check the connection above.",
                    )
                  : t(
                      "calendarFlow.empty",
                      "No upcoming calls in the next 30 days. You can still start a note.",
                    )}
            </p>
          )}
          <div className="cal-actions">
            <button
              className="cal-primary"
              onClick={() => cancel(onboarding ? "reminders" : "accounts")}
            >
              {t("calendarFlow.nextStep", "Continue")}
            </button>
            <button onClick={() => cancel("providers")}>
              {t("calendarFlow.more", "Add another account")}
            </button>
            {!onboarding && (
              <button onClick={() => void finish("new")}>
                {t("calendarFlow.new", "New note")}
              </button>
            )}
          </div>
        </>
      )}
      {step === "reminders" && (
        <>
          {reminderOnly && (
            <p>
              {t(
                "setupFix.reminders",
                "Calendar reminders start once you connect a calendar. You can do this later in Meetings & notes.",
              )}
            </p>
          )}
          <p>
            {t(
              "calendarFlow.noRecord",
              "A reminder never records or joins a call. You decide each time.",
            )}
          </p>
          <div className="cal-box">
            <Bell size={17} />
            <strong>
              {panel?.show_titles
                ? t("calendarFlow.sampleCall", "Design review")
                : t("calendarFlow.starting", "Your meeting is starting")}
            </strong>
            <p>
              {t(
                "calendarFlow.samplePrompt",
                "Open note · Join · Start recording · Snooze 5 min · Dismiss",
              )}
            </p>
          </div>
          {reminders}
          <div className="cal-actions">
            <button
              disabled={busy}
              className="cal-primary"
              onClick={() => void finish()}
            >
              {t("calendarFlow.home", "Open Home")}
            </button>
            <button
              onClick={() =>
                go(panel?.accounts.length ? "result" : "providers")
              }
            >
              {t("calendarFlow.back", "Back")}
            </button>
          </div>
        </>
      )}
      {step === "accounts" && (
        <>
          <p>
            {t(
              "calendarFlow.accountHelp",
              "Choose the calendars that appear in Coming up. No event is edited and no one is contacted.",
            )}
          </p>
          {panel?.accounts.map(accountCard)}
          {macAccess}
          <button className="cal-primary" onClick={() => cancel("providers")}>
            {t("workspace.calendar.connect")}
          </button>
          {reminders}
          {!!panel?.muted_series.length && (
            <div className="cal-box">
              <strong>{t("calendarFlow.muted", "Muted series")}</strong>
              {panel.muted_series.map((id, index) => (
                <button
                  key={id}
                  onClick={() =>
                    void run({ action: "mute_series", id, enabled: false })
                  }
                >
                  {t("calendarFlow.unmute", "Unmute {{name}}", {
                    name:
                      upcoming.find((e) => e.series === id)?.title ??
                      `#${index + 1}`,
                  })}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
  return onboarding ? <main className="cal-onboarding">{page}</main> : page;
}
