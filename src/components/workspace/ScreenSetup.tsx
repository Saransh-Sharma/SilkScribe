import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  screen,
  screenOptions,
  type ScreenOptions,
  type Selection,
} from "./meetingScreen";

// A slow or denied screen check must never delay a working mic. Until we have
// a definite answer the start command overrides native defaults to audio only.
export function useScreenDefaults(scope: string | null) {
  const [defaults, setDefaults] = useState<ScreenOptions>();
  const [choice, setChoice] = useState<ScreenOptions>();
  const [issue, setIssue] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setChoice(undefined);
    setDefaults(undefined);
    setIssue(false);
  }, [scope]);
  useEffect(() => {
    if (!scope) return;
    let current = true;
    void screen({ action: "prefs" })
      .then((state) => {
        if (!current) return;
        const denied = state.enabled && state.authorized === false;
        setIssue(denied);
        setDefaults(
          screenOptions({ ...state, enabled: state.enabled && !denied }),
        );
      })
      .catch(() => {
        if (current) {
          setDefaults(undefined);
          setIssue(isTauri());
        }
      });
    return () => {
      current = false;
    };
  }, [scope, attempt]);
  return {
    options: choice ?? defaults ?? screenOptions(),
    setChoice,
    issue: !choice && issue,
    retry: () => setAttempt((n) => n + 1),
  };
}

export function ScreenChoices({
  value,
  onChange,
  disabled = false,
}: {
  value: ScreenOptions;
  onChange: (value: ScreenOptions) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="ws-screen-choices">
      {(["speakers", "presentations", "snapshots"] as const).map((key) => (
        <label key={key} className="ws-screen-line">
          <input
            type="checkbox"
            checked={value[key]}
            disabled={disabled || (key === "snapshots" && !value.presentations)}
            onChange={() =>
              onChange(screenOptions({ ...value, [key]: !value[key] }))
            }
          />
          {t("meetingScreen." + key)}
        </label>
      ))}
      <p className="ws-meta">
        {value.snapshots
          ? t("meetingScreen.snapshotHint")
          : t("meetingScreen.discard")}
      </p>
    </div>
  );
}

export function ScreenSetup({
  session,
  bundle,
  computerAudio,
  speakerSeparation,
  disabled = false,
}: {
  session?: ReturnType<typeof useScreenDefaults>;
  bundle?: string;
  computerAudio?: boolean;
  speakerSeparation?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [defaults, setDefaults] = useState<ScreenOptions>();
  const value = session?.options ?? defaults ?? screenOptions();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [windows, setWindows] = useState<Selection[]>();
  const [label, setLabel] = useState("");
  const ticket = useRef(0);
  const inMeeting = !!session;
  const source = useRef(bundle);
  useEffect(() => {
    if (source.current === bundle) return;
    source.current = bundle;
    ticket.current++;
    setBusy(false);
    setWindows(undefined);
    setLabel("");
    if (session?.options.token) {
      session.setChoice({
        ...session.options,
        enabled: false,
        token: undefined,
      });
      setIssue(t("meetingScreen.sourceChanged"));
    }
  }, [bundle, session, t]);
  useEffect(() => {
    const request = ++ticket.current;
    if (!inMeeting)
      void screen({ action: "prefs" })
        .then((s) => {
          if (ticket.current === request) setDefaults(screenOptions(s));
        })
        .catch(() => {
          if (ticket.current === request && isTauri())
            setIssue(t("meetingScreen.unavailable"));
        });
    return () => {
      ticket.current++;
    };
  }, [inMeeting, t]);
  const update = async (next: ScreenOptions) => {
    const request = ++ticket.current;
    setBusy(true);
    setIssue("");
    setWindows(undefined);
    try {
      if (session) {
        if (next.enabled && !value.enabled) {
          const result = await screen({ action: "request" });
          if (result.authorized === false)
            throw new Error(t("meetingScreen.denied"));
        }
        if (ticket.current === request) session.setChoice(next);
      } else {
        const saved = await screen({ action: "enable", ...next });
        if (ticket.current === request) setDefaults(screenOptions(saved));
      }
      if (!next.enabled) setLabel("");
    } catch (error) {
      if (ticket.current === request) setIssue(String(error));
    } finally {
      if (ticket.current === request) setBusy(false);
    }
  };
  const choose = async () => {
    if (windows) {
      setWindows(undefined);
      return;
    }
    const request = ++ticket.current;
    setBusy(true);
    setIssue("");
    try {
      const result = await screen({
        action: "windows",
        share: false,
        bundle: bundle || undefined,
      });
      if (ticket.current === request) {
        if (result.issue) setIssue(result.issue);
        else setWindows(result.windows ?? []);
      }
    } catch (error) {
      if (ticket.current === request) setIssue(String(error));
    } finally {
      if (ticket.current === request) setBusy(false);
    }
  };
  return (
    <div className="ws-screen ws-screen-setup">
      <label className="ws-screen-line">
        <input
          type="checkbox"
          checked={value.enabled}
          disabled={busy || disabled}
          onChange={() =>
            void update(
              value.enabled
                ? screenOptions({ ...value, enabled: false })
                : screenOptions({
                    ...value,
                    enabled: true,
                    speakers: value.speakers || !value.presentations,
                  }),
            )
          }
        />
        <strong>
          {session
            ? t("meetingScreen.thisMeeting")
            : t("workspace.personal.useScreenContextInMeetings")}
        </strong>
      </label>
      <p className="ws-meta">
        {session
          ? t("meetingScreen.sessionHint")
          : t("meetingScreen.defaultHint")}
      </p>
      {value.enabled && (
        <>
          <ScreenChoices
            value={value}
            onChange={(next) => void update(next)}
            disabled={busy || disabled}
          />
          {session && (
            <>
              {value.speakers && (
                <p className="ws-meta">
                  {t(
                    !computerAudio
                      ? "meetingScreen.micOnly"
                      : !speakerSeparation
                        ? "meetingScreen.separate"
                        : bundle
                          ? "meetingScreen.isolated"
                          : "meetingScreen.allAudio",
                  )}
                </p>
              )}
              <div className="ws-screen-line">
                <button
                  className="ws-text-button"
                  type="button"
                  disabled={busy || disabled}
                  aria-expanded={!!windows}
                  onClick={() => void choose()}
                >
                  {t("workspace.personal.callWindow")}
                </button>
                <span>
                  {label ||
                    t("workspace.personal.automaticWhenOneCallIsVisible")}
                </span>
              </div>
              {windows && (
                <div
                  role="group"
                  className="ws-screen-panel"
                  aria-label={t("workspace.personal.callWindow")}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.stopPropagation();
                      setWindows(undefined);
                    }
                  }}
                >
                  {!windows.length && (
                    <p>{t("workspace.personal.noEligibleWindowVisible")}</p>
                  )}
                  {[
                    {
                      token: "",
                      label: t(
                        "workspace.personal.automaticWhenOneCallIsVisible",
                      ),
                    },
                    ...windows,
                  ].map((w) => (
                    <button
                      key={w.token}
                      type="button"
                      className="ws-text-button"
                      disabled={disabled}
                      onClick={() => {
                        setLabel(w.label);
                        void update(
                          screenOptions({ ...value, token: w.token }),
                        );
                      }}
                    >
                      {w.label}
                    </button>
                  ))}
                  <button
                    className="ws-text-button"
                    type="button"
                    onClick={() => setWindows(undefined)}
                  >
                    {t("workspace.personal.cancel")}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {session?.issue && (
        <div className="ws-screen-line" role="status">
          {t("meetingScreen.audioReady")}
          <button
            className="ws-text-button"
            type="button"
            onClick={session.retry}
          >
            {t("workspace.retry")}
          </button>
        </div>
      )}
      {issue && <div role="alert">{issue}</div>}
    </div>
  );
}
