import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Monitor, ScanEye } from "lucide-react";
import type { Speaker } from "@/bindings";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { duration } from "./api";
import {
  screen,
  screenLabel,
  screenOptions,
  useScreenStatus,
  type ScreenEvidence,
  type Selection,
} from "./meetingScreen";
import { ScreenChoices } from "./ScreenSetup";
import { ScreenReview, SavedSlides } from "./ScreenReview";
import type { ReviewControls } from "./TranscriptVersions";
import "./ScreenContext.css";

export type { ScreenEvidence } from "./meetingScreen";
export type ScreenSnapshot = {
  id: string;
  revision?: number;
  evidence: ScreenEvidence[];
};
type Props = {
  onSources?: (sources: ScreenSnapshot) => void;
  documentId: string;
  live: boolean;
  paused?: boolean;
  revision?: number;
  onSeek?: (seconds: number) => void;
  onRename?: (id: string, name: string) => void;
  onReview?: ReviewControls["run"];
  speakers?: Speaker[];
  locked?: boolean;
};

export function ScreenContext(props: Props) {
  // Window tokens, image previews and pending approvals belong to one meeting.
  return (
    <MeetingScreen key={props.documentId + String(props.live)} {...props} />
  );
}

function MeetingScreen({
  documentId: id,
  live,
  paused,
  revision,
  onSeek,
  onRename,
  onSources,
  onReview,
  speakers = [],
  locked = false,
}: Props) {
  const { t } = useTranslation();
  const { state, offline, update, reload } = useScreenStatus(
    id,
    live,
    live ? undefined : revision,
  );
  const [selection, setSelection] = useState<{
    share: boolean;
    windows: Selection[];
  }>();
  const [failure, setFailure] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(false);
  const [saved, setSaved] = useState<string>();
  const [rename, setRename] = useState<{
    speaker: string;
    previous: string;
    next: string;
  }>();
  const pickerId = useId();
  const picker = useRef<HTMLDivElement>(null);
  const callTrigger = useRef<HTMLButtonElement>(null);
  const shareTrigger = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const action = useRef(0);
  const isPaused = !!(paused || state?.paused);
  useEffect(() => {
    if (!live && state)
      onSources?.({ id, revision, evidence: state.evidence ?? [] });
  }, [live, state, id, onSources, revision]);
  useEffect(() => {
    if (!state?.enabled || isPaused || offline) setSelection(undefined);
  }, [state?.enabled, isPaused, offline]);
  useEffect(() => {
    if (selection) picker.current?.querySelector("button")?.focus();
  }, [selection]);
  useEffect(
    () => () => {
      action.current++;
    },
    [],
  );
  const dismissPicker = () => {
    if (selection) {
      (selection.share ? shareTrigger : callTrigger).current?.focus();
      setSelection(undefined);
    }
  };
  const act = async (request: Parameters<typeof screen>[0]) => {
    // Stopping is always available, including during a stalled window query.
    if (pending.current && request.action !== "stop") return;
    setFailure("");
    dismissPicker();
    const ticket = ++action.current;
    pending.current = true;
    setBusy(true);
    try {
      if (request.action === "config" && !state?.enabled) {
        const permission = await screen({ action: "request" });
        if (ticket !== action.current) return;
        if (!permission.authorized) throw new Error(t("meetingScreen.denied"));
      }
      const result = await screen(request);
      if (ticket !== action.current) return;
      if (request.action === "windows") {
        if (result.issue) setFailure(result.issue);
        else
          setSelection({
            share: !!request.share,
            windows: result.windows ?? [],
          });
      } else {
        update(result);
        setSelection(undefined);
        if (request.action === "saveSlide") {
          setSaved(request.slideToken);
          setExpanded(true);
        } else if (request.action === "deleteSlide") setSaved(undefined);
      }
    } catch (error) {
      if (ticket === action.current) {
        setFailure(String(error));
        reload();
      }
    } finally {
      if (ticket === action.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  };
  const review = (
    decision?: "accept" | "dismiss" | "restore",
    speaker?: string,
  ) => {
    if (!onReview || locked) return;
    void onReview(async (nextRevision) => {
      if (nextRevision !== revision)
        throw new Error(t("meetingScreen.changed"));
      const next = await screen(
        decision && speaker
          ? { action: "speaker", id, revision: nextRevision, speaker, decision }
          : { action: "clear", id, revision: nextRevision },
      );
      update(next);
      setRemove(false);
    });
  };
  if (!state) {
    if (!offline || !live) return null;
    return (
      <div className="ws-screen ws-screen-line">
        <span role="status">{t("meetingScreen.unavailable")}</span>
        <button
          className="ws-text-button"
          type="button"
          onClick={() => void act({ action: "stop", id })}
        >
          {t("workspace.personal.stopScreen")}
        </button>
        <button type="button" className="ws-text-button" onClick={reload}>
          {t("workspace.retry")}
        </button>
        {failure && <span role="alert">{failure}</span>}
      </div>
    );
  }
  const options = screenOptions(state);
  const reading =
    live &&
    state.enabled &&
    !isPaused &&
    !offline &&
    !state.issue &&
    !!state.platform;
  const rows = state.evidence ?? [];
  const slides = state.slides ?? [];
  const names = Object.keys({
    ...state.matches,
    ...state.automaticNames,
    ...state.confirmed,
    ...state.dismissed,
  });
  if (!live && !rows.length && !slides.length && !names.length) return null;
  const status = offline
    ? t("meetingScreen.unavailable")
    : screenLabel({ ...state, paused: isPaused }, t);
  const token = state.slideToken;
  return (
    <div className="ws-screen">
      <div className="ws-screen-line">
        <span
          aria-hidden
          className="ss-source-signal"
          data-state={
            offline || state.issue
              ? "issue"
              : isPaused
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
          className="ws-text-button ws-screen-status"
          title={reading ? state.target : undefined}
          aria-expanded={expanded}
          aria-live={live ? "polite" : undefined}
          onClick={() => setExpanded(!expanded)}
        >
          {live ? status : t("meetingScreen.evidence", { total: rows.length })}
        </button>
        {live && state.enabled && (
          <>
            <button
              type="button"
              className="ws-text-button"
              title={t("meetingScreen.audioContinues")}
              onClick={() => void act({ action: "stop", id })}
            >
              {t("workspace.personal.stopScreen")}
            </button>
            <button
              type="button"
              className="ws-text-button"
              ref={callTrigger}
              aria-expanded={!!selection && !selection.share}
              aria-controls={
                selection && !selection.share ? pickerId : undefined
              }
              disabled={busy || isPaused || offline}
              onClick={() =>
                selection && !selection.share
                  ? dismissPicker()
                  : void act({ action: "windows", id, share: false })
              }
            >
              {t("workspace.personal.callWindow")}
            </button>
            {(state.share || options.presentations) && (
              <button
                type="button"
                className="ws-text-button"
                ref={shareTrigger}
                aria-expanded={state.share ? undefined : !!selection?.share}
                aria-controls={selection?.share ? pickerId : undefined}
                disabled={busy || offline || (!state.share && !reading)}
                onClick={() =>
                  selection?.share
                    ? dismissPicker()
                    : void act(
                        state.share
                          ? { action: "switch", id, share: true }
                          : { action: "windows", id, share: true },
                      )
                }
              >
                {state.share
                  ? t("meetingScreen.stopShared")
                  : t("meetingScreen.sharedWindow")}
              </button>
            )}
            {options.snapshots && (
              <button
                type="button"
                className="ws-text-button"
                disabled={
                  !reading || busy || !token || !!selection || saved === token
                }
                title={t("meetingScreen.saveHint")}
                onClick={() =>
                  token &&
                  void act({ action: "saveSlide", id, slideToken: token })
                }
              >
                {token && saved === token
                  ? t("meetingScreen.saved")
                  : t("meetingScreen.saveSlide")}
              </button>
            )}
          </>
        )}
        {live && !state.enabled && state.consent && (
          <button
            type="button"
            disabled={busy || isPaused || offline}
            className="ws-text-button"
            onClick={() => void act({ action: "resume", id })}
          >
            {t("workspace.personal.resumeScreen")}
          </button>
        )}
        {!live && names.length > 0 && (
          <button
            type="button"
            className="ws-text-button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {t("meetingScreen.reviewNames")}
          </button>
        )}
        {!!slides.length && (
          <button
            type="button"
            className="ws-text-button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {t("meetingScreen.savedCount", { total: slides.length })}
          </button>
        )}
      </div>
      {state.shareNotice && <div role="status">{state.shareNotice}</div>}
      {reading && state.vision && (
        <div className="ws-screen-line ws-meta">
          {state.vision.endsWith("…") && <progress aria-label={state.vision} />}
          <span role="status">{state.vision}</span>
          {state.visionSeconds !== undefined && state.visionSeconds > 0 && (
            <span aria-live="off">{duration(state.visionSeconds)}</span>
          )}
        </div>
      )}
      {failure && <span role="alert">{failure}</span>}
      {selection && state.enabled && !isPaused && (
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
              ? t("meetingScreen.chooseShared")
              : t("meetingScreen.chooseCall")}
          </p>
          {!selection.share && (
            <button
              type="button"
              className="ws-text-button"
              onClick={() => void act({ action: "switch", id, share: false })}
            >
              {t("workspace.personal.automaticWhenOneCallIsVisible")}
            </button>
          )}
          {selection.windows.map((w) => (
            <button
              type="button"
              key={w.token}
              className="ws-text-button"
              onClick={() =>
                void act({
                  action: "switch",
                  id,
                  share: selection.share,
                  token: w.token,
                })
              }
            >
              {w.label}
            </button>
          ))}
          {!selection.windows.length && (
            <p className="ws-meta">
              {t("workspace.personal.noEligibleWindowVisible")}
            </p>
          )}
          <button
            type="button"
            className="ws-text-button"
            onClick={dismissPicker}
          >
            {t("workspace.personal.cancel")}
          </button>
        </div>
      )}
      {expanded && (
        <div className="ws-screen-panel">
          {reading && state.target && <p className="ws-meta">{state.target}</p>}
          {live && state.enabled && (
            <ScreenChoices
              value={options}
              disabled={busy || isPaused || offline}
              onChange={(next) =>
                void act(
                  next.enabled
                    ? { action: "config", id, ...next }
                    : { action: "stop", id },
                )
              }
            />
          )}
          {live && !state.enabled && (
            <>
              <p className="ws-meta">{t("meetingScreen.sessionHint")}</p>
              <button
                type="button"
                className="ws-text-button"
                disabled={busy || isPaused || offline}
                onClick={() =>
                  void act({
                    action: "config",
                    id,
                    ...screenOptions({
                      ...options,
                      enabled: true,
                      speakers: options.speakers || !options.presentations,
                    }),
                  })
                }
              >
                {t("meetingScreen.startScreen")}
              </button>
            </>
          )}
          {slides.length > 0 && (
            <SavedSlides
              key={id}
              id={id}
              slides={slides}
              onSeek={live ? undefined : onSeek}
              disabled={busy || (!live && locked)}
              onDelete={
                live || onReview
                  ? (slideId) => act({ action: "deleteSlide", id, slideId })
                  : undefined
              }
            />
          )}
          {!rows.length && reading && (
            <p className="ws-meta">
              {t("workspace.personal.waitingForClearSpeakerOrPresentationCues")}
            </p>
          )}
          {(!live || reading) && (
            <ScreenReview
              state={state}
              speakers={speakers}
              onRename={
                live || !onRename
                  ? undefined
                  : (speaker, next) => {
                      const previous = speakers.find(
                        (item) => item.id === speaker,
                      )?.name;
                      if (previous) setRename({ speaker, previous, next });
                      onRename(speaker, next);
                    }
              }
              onSeek={live ? undefined : onSeek}
              disabled={locked || busy}
              onDecision={(speaker, decision) => review(decision, speaker)}
            />
          )}
          {rename &&
            onRename &&
            speakers.some(
              (s) => s.id === rename.speaker && s.name === rename.next,
            ) && (
              <button
                type="button"
                className="ws-text-button"
                disabled={locked || busy}
                onClick={() => {
                  onRename(rename.speaker, rename.previous);
                  setRename(undefined);
                }}
              >
                {t("meetingScreen.undoRename")}
              </button>
            )}
          {!live && onReview && (
            <button
              className="ws-text-button"
              type="button"
              disabled={locked || busy}
              onClick={() => setRemove(true)}
            >
              {t("meetingScreen.remove")}
            </button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={remove}
        title={t("meetingScreen.remove")}
        description={t("meetingScreen.removeHint")}
        confirmLabel={t("meetingScreen.removePermanently")}
        cancelLabel={t("workspace.personal.cancel")}
        destructive
        confirmDisabled={locked || busy}
        onCancel={() => setRemove(false)}
        onConfirm={() => review()}
      />
    </div>
  );
}
