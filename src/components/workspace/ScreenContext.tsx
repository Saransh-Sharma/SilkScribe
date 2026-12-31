import meetingI18n from "i18next";
import { useEffect, useId, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Monitor, ScanEye } from "lucide-react";
import { duration } from "./api";
import "./ScreenContext.css";

export type ScreenEvidence = {
  start: number;
  end: number;
  kind: "active" | "visible" | "slide" | "visual";
  platform: string;
  text: string;
};
type Selection = { token: string; label: string };
type State = {
  enabled: boolean;
  paused?: boolean;
  consent?: boolean;
  share?: boolean;
  shareNotice?: string;
  visionSeconds?: number;
  platform?: string;
  target?: string;
  issue?: string;
  vision?: string;
  evidence?: ScreenEvidence[];
  matches?: Record<string, string>;
  defaults?: Record<string, string>;
  windows?: Selection[];
};
async function screen(
  action: string,
  fields: Record<string, unknown> = {},
): Promise<State> {
  return JSON.parse(
    await invoke<string>("workspace_screen", {
      request: JSON.stringify({ action, ...fields }),
    }),
  );
}

export const screenPreference = async () => (await screen("prefs")).enabled;

export function ScreenSetup({
  onEnabled,
}: { onEnabled?: (enabled: boolean) => void } = {}) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  useEffect(() => {
    let mounted = true;
    void screen("prefs")
      .then((s) => {
        if (mounted) {
          setEnabled(s.enabled);
          onEnabled?.(s.enabled);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [onEnabled]);
  const update = async () => {
    setBusy(true);
    setIssue("");
    try {
      const next = (await screen("enable", { enabled: !enabled })).enabled;
      setEnabled(next);
      onEnabled?.(next);
    } catch (e) {
      setIssue(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ws-screen">
      <label className="ws-screen-line">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={() => void update()}
        />
        <strong>
          {meetingI18n.t("workspace.personal.useScreenContextInMeetings")}
        </strong>
      </label>
      <p className="ws-meta">
        {meetingI18n.t(
          "workspace.personal.whileRecordingSilkScribeSamplesOneZoomMeet",
        )}
      </p>
      <p className="ws-meta">
        {meetingI18n.t(
          "workspace.personal.letParticipantsKnowFirstYouCanChange",
        )}
      </p>
      {issue && <span role="alert">{issue}</span>}
    </div>
  );
}

const labels = {
  active: "Speaking cue",
  visible: "Visible names",
  slide: "Shared text",
  visual: "Possible visual",
};
export type ScreenSnapshot = {
  id: string;
  revision?: number;
  evidence: ScreenEvidence[];
};
type Props = {
  onSources?: (sources: ScreenSnapshot) => void;
  documentId: string;
  live: boolean;
  revision?: number;
  onSeek?: (seconds: number) => void;
  onRename?: (id: string, name: string) => void;
};
export function ScreenContext({
  documentId: id,
  live,
  revision,
  onSeek,
  onRename,
  onSources,
}: Props) {
  const [state, setState] = useState<State>();
  const [selection, setSelection] = useState<{
    share: boolean;
    windows: Selection[];
  }>();
  const [failure, setFailure] = useState("");
  const [expanded, setExpanded] = useState(false);
  const pickerId = useId();
  const picker = useRef<HTMLDivElement>(null);
  const callTrigger = useRef<HTMLButtonElement>(null);
  const shareTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selection) picker.current?.querySelector("button")?.focus();
  }, [selection]);
  const dismissPicker = () => {
    if (selection) {
      (selection.share ? shareTrigger : callTrigger).current?.focus();
      setSelection(undefined);
    }
  };
  const sequence = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    let mounted = true;
    setState(undefined);
    setFailure("");
    setSelection(undefined);
    setExpanded(false);
    let polling = false;
    const poll = async () => {
      if (pending.current || polling || (live && document.hidden)) return;
      polling = true;
      const ticket = ++sequence.current;
      try {
        const data = await screen("status", { id });
        if (mounted && ticket === sequence.current) {
          setState(data);
          if (!live)
            onSources?.({ id, revision, evidence: data.evidence ?? [] });
          if (!data.enabled || data.paused) setSelection(undefined);
        }
      } catch {
        // Don't leave a stale "Reading" signal when the call window vanished.
        if (mounted && ticket === sequence.current && live) {
          setState(
            (previous) =>
              previous && {
                ...previous,
                issue: meetingI18n.t(
                  "workspace.contextUnavailable",
                  "Screen analysis unavailable",
                ),
              },
          );
          setSelection(undefined);
        }
      } finally {
        polling = false;
      }
    };
    let timer: number | undefined;
    const sync = () => {
      window.clearInterval(timer);
      if (!live || !document.hidden) void poll();
      if (live && !document.hidden)
        timer = window.setInterval(() => void poll(), 1250);
    };
    sync();
    if (live) document.addEventListener("visibilitychange", sync);
    return () => {
      mounted = false;
      sequence.current++;
      pending.current = false;
      document.removeEventListener("visibilitychange", sync);
      window.clearInterval(timer);
    };
  }, [id, live, revision, onSources]);
  const act = async (action: string, share = false, token?: string) => {
    setFailure("");
    dismissPicker();
    const ticket = ++sequence.current;
    pending.current = true;
    try {
      const response = await screen(action, { id, share, token });
      if (ticket !== sequence.current) return;
      if (action === "windows") {
        if (response.issue) {
          setFailure(response.issue);
          return;
        }
        setSelection({ share, windows: response.windows ?? [] });
      } else {
        setState(response);
        setSelection(undefined);
      }
    } catch (e) {
      if (ticket === sequence.current) setFailure(String(e));
    } finally {
      if (ticket === sequence.current) pending.current = false;
    }
  };
  if (!state || (!live && !state.evidence?.length) || (live && !state.consent))
    return null;
  const reading =
    live && state.enabled && !state.paused && !state.issue && !!state.platform;
  const rows = live && !reading ? [] : (state.evidence ?? []);
  const status = !state.enabled
    ? state.issue || "Screen context off"
    : state.paused
      ? "Screen context paused"
      : state.issue ||
        (selection
          ? meetingI18n.t("workspace.choosingWindow", "Choosing a window…")
          : "");
  return (
    <div className="ws-screen">
      <div className="ws-screen-line">
        <span
          aria-hidden="true"
          className="ss-source-signal"
          data-state={
            state.issue
              ? "issue"
              : state.paused
                ? "paused"
                : selection
                  ? "choosing"
                  : reading
                    ? "reading"
                    : "idle"
          }
        >
          {reading && !selection ? (
            <ScanEye size={15} />
          ) : (
            <Monitor size={15} />
          )}
        </span>
        <button
          type="button"
          className="ws-text-button"
          title={state.target}
          aria-expanded={expanded}
          aria-live={live ? "polite" : undefined}
          onClick={() => setExpanded(!expanded)}
        >
          {live
            ? status ||
              (state.share
                ? "Reading call + your shared window"
                : state.platform
                  ? "Reading " + state.platform
                  : "Finding call window…")
            : "Screen evidence (" + rows.length + ")"}
        </button>
        {live && state.enabled && (
          <>
            <button
              type="button"
              className="ws-text-button"
              ref={callTrigger}
              aria-expanded={!!selection && !selection.share}
              aria-controls={
                selection && !selection.share ? pickerId : undefined
              }
              disabled={state.paused}
              onClick={() =>
                selection && !selection.share
                  ? dismissPicker()
                  : void act("windows")
              }
            >
              {meetingI18n.t("workspace.personal.callWindow")}
            </button>
            <button
              type="button"
              className="ws-text-button"
              ref={shareTrigger}
              aria-expanded={state.share ? undefined : !!selection?.share}
              aria-controls={selection?.share ? pickerId : undefined}
              disabled={!state.share && (state.paused || !state.platform)}
              onClick={() =>
                selection?.share
                  ? dismissPicker()
                  : void act(state.share ? "switch" : "windows", true)
              }
            >
              {state.share ? "Stop shared window" : "My shared window"}
            </button>
            <button
              type="button"
              className="ws-text-button"
              onClick={() => void act("stop")}
            >
              {meetingI18n.t("workspace.personal.stopScreen")}
            </button>
          </>
        )}
        {live && !state.enabled && (
          <button
            type="button"
            className="ws-text-button"
            onClick={() => void act("resume")}
          >
            {meetingI18n.t("workspace.personal.resumeScreen")}
          </button>
        )}
      </div>
      {state.shareNotice && <div role="status">{state.shareNotice}</div>}
      {reading && state.vision && (
        <div className="ws-screen-line ws-meta">
          {state.vision.endsWith("…") && <progress aria-label={state.vision} />}
          <span role="status">{state.vision}</span>
          {typeof state.visionSeconds === "number" &&
            state.visionSeconds > 0 && (
              <span aria-live="off">{duration(state.visionSeconds)}</span>
            )}
        </div>
      )}
      {failure && <span role="alert">{failure}</span>}
      {selection && state.enabled && !state.paused && (
        <div
          ref={picker}
          id={pickerId}
          className="ws-screen-panel"
          role="group"
          aria-labelledby={pickerId + "-prompt"}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              dismissPicker();
            }
          }}
        >
          <p id={pickerId + "-prompt"}>
            {selection.share
              ? "Only select the window you’re presenting. The call window stays active for speaker clues. Stop shared window analysis when you finish."
              : "Choose your current meeting window."}
          </p>
          {!selection.share && (
            <button
              type="button"
              className="ws-text-button"
              onClick={() => void act("switch")}
            >
              {meetingI18n.t(
                "workspace.personal.automaticWhenOneCallIsVisible",
              )}
            </button>
          )}
          {selection.windows.map((w) => (
            <button
              type="button"
              key={w.token}
              className="ws-text-button"
              onClick={() => void act("switch", selection.share, w.token)}
            >
              {w.label}
            </button>
          ))}
          {!selection.windows.length && (
            <p className="ws-meta">
              {meetingI18n.t("workspace.personal.noEligibleWindowVisible")}
            </p>
          )}
          <button
            type="button"
            className="ws-text-button"
            onClick={dismissPicker}
          >
            {meetingI18n.t("workspace.personal.cancel")}
          </button>
        </div>
      )}
      {expanded && (
        <div className="ws-screen-panel">
          {reading && state.target && <p className="ws-meta">{state.target}</p>}
          {reading && (
            <p className="ws-meta">
              {meetingI18n.t(
                "workspace.contextDetail",
                "Text is read on this Mac. SmolVLM can interpret shared slides and diagrams when installed.",
              )}
            </p>
          )}
          {!rows.length && (!live || reading) && (
            <p className="ws-meta">
              {meetingI18n.t(
                "workspace.personal.waitingForClearSpeakerOrPresentationCues",
              )}
            </p>
          )}
          {!live &&
            onRename &&
            Object.entries(state.matches ?? {}).map(([speaker, name]) => (
              <div key={speaker} className="ws-screen-line">
                <span>
                  {meetingI18n.t("workspace.personal.repeatedCuesFor")} {name}
                </span>
                <button
                  type="button"
                  className="ws-text-button"
                  aria-label={
                    meetingI18n.t("workspace.personal.useName") + " " + name
                  }
                  onClick={() => onRename(speaker, name)}
                >
                  {meetingI18n.t("workspace.personal.useName")}
                </button>
                {state.defaults?.[speaker] && (
                  <button
                    type="button"
                    className="ws-text-button"
                    onClick={() => onRename(speaker, state.defaults![speaker])}
                  >
                    {meetingI18n.t("workspace.personal.restore")}{" "}
                    {state.defaults[speaker]}
                  </button>
                )}
              </div>
            ))}
          {rows.map((row, index) => (
            <div key={index}>
              {onSeek && !live ? (
                <button
                  className="ws-text-button"
                  type="button"
                  onClick={() => onSeek(row.start)}
                >
                  {duration(row.start)}
                </button>
              ) : (
                duration(row.start)
              )}
              <span className="ws-meta">
                {" "}
                · {row.platform} · {labels[row.kind]} ·{" "}
              </span>
              {row.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
