import meetingI18n from "i18next";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { type Document, duration } from "./api";
import { drafts } from "./drafts";
import "./MeetingPrivacy.css";

type Status = {
  days: number;
  expires: number | null;
  pending: boolean;
  redacted: boolean;
};
const privacy = (action: string, fields: Record<string, unknown> = {}) =>
  invoke<Status>("workspace_privacy", { request: { action, ...fields } });

export function AudioRetention() {
  const [state, setState] = useState<Status>();
  const [confirm, setConfirm] = useState<number>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void privacy("status")
      .then((value) => {
        if (current) setState(value);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  const save = async (days: number) => {
    setBusy(true);
    try {
      setState(await privacy("policy", { days }));
      setConfirm(undefined);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ws-privacy">
      <label className="ws-privacy-line">
        <strong>
          {meetingI18n.t("workspace.personal.audioForNewMeetings")}
        </strong>
        <select
          value={state?.days ?? 0}
          disabled={!state || busy}
          onChange={(e) => {
            const days = Number(e.target.value);
            if (days === 0) void save(0);
            else setConfirm(days);
          }}
        >
          <option value="0">
            {meetingI18n.t("workspace.personal.keepUntilIDeleteIt")}
          </option>
          {[7, 30, 90].map((days) => (
            <option value={days} key={days}>
              {meetingI18n.t("workspace.personal.deleteAfter")} {days}{" "}
              {meetingI18n.t("workspace.personal.days")}
            </option>
          ))}
        </select>
      </label>
      <p className="ws-meta">
        {meetingI18n.t(
          "workspace.personal.existingRecordingsAndImportsStayUnchangedAfter",
        )}
      </p>
      <ConfirmDialog
        open={confirm !== undefined}
        title={meetingI18n.t(
          "workspace.personal.automaticallyDeleteNewRecordings",
        )}
        description={
          "After " +
          confirm +
          " days SilkScribe will delete audio from new meetings, including those in Trash. Transcripts and notes remain. You’ll lose playback and audio reprocessing. This can’t be undone."
        }
        destructive
        confirmLabel="Enable automatic deletion"
        cancelLabel="Cancel"
        confirmDisabled={busy}
        onConfirm={() => void save(confirm!)}
        onCancel={() => {
          if (!busy) setConfirm(undefined);
        }}
      />
    </div>
  );
}

type Props = {
  doc: Document;
  locked: boolean;
  flush: () => Promise<boolean>;
  onChanged: () => void;
};
export function MeetingPrivacy({ doc, locked, flush, onChanged }: Props) {
  const [state, setState] = useState<Status>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [first, setFirst] = useState(0);
  const [last, setLast] = useState(0);
  const id = doc.id;
  useEffect(() => {
    let current = true;
    setState(undefined);
    setFirst(0);
    setLast(0);
    setConfirm(false);
    setOpen(false);
    void privacy("status", { id })
      .then((data) => {
        if (current) setState(data);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [id, doc.audio_path]);
  if (
    !state ||
    doc.stage !== "complete" ||
    (!doc.segments.length && !doc.audio_path)
  )
    return null;
  const run = async (action: "keep" | "redact" | "resume") => {
    setBusy(true);
    try {
      if (!(await flush())) return;
      const result = await privacy(action, {
        id,
        revision: doc.revision,
        first,
        last,
      });
      setState(result);
      if (action === "keep") {
        toast.success("Audio will be kept until you delete it.");
        return;
      }
      drafts.remove(id);
      if (result.pending)
        toast.warning(
          "Text removed. Audio is blocked until cleanup completes. Reopen the meeting to retry.",
        );
      else
        toast.success(
          action === "redact"
            ? "Redaction saved. Review your own notes and title."
            : "Audio cleanup complete.",
        );
      onChanged();
    } catch (e) {
      toast.error(String(e));
    } finally {
      setConfirm(false);
      setBusy(false);
    }
  };
  const selection = open ? doc.segments.slice(first, last + 1) : [];
  const start = selection.reduce((t, s) => Math.min(t, s.start), Infinity);
  const end = selection.reduce((t, s) => Math.max(t, s.end), 0);
  const affected = open
    ? doc.segments.filter(
        (s, index) =>
          (index >= first && index <= last) || (s.start < end && s.end > start),
      )
    : [];
  const speakers = new Set(affected.map((s) => s.speaker));
  const turns = open
    ? doc.turns.filter((t) => t.start < end && t.end > start)
    : [];
  turns.forEach((t) => speakers.add(t.speaker));
  const names = doc.speakers
    .filter((s) => speakers.has(s.id))
    .map((s) => s.name);
  const label = (index: number) =>
    duration(doc.segments[index].start) +
    " · " +
    doc.segments[index].text.slice(0, 65);
  const description = selection.length
    ? [
        "Permanently remove " +
          affected.length +
          " transcript line" +
          (affected.length === 1 ? "" : "s") +
          " from " +
          duration(start) +
          " to " +
          duration(end) +
          ".",
        names.length
          ? "Affected speakers include " + names.join(", ") + "."
          : "",
        affected.length > selection.length
          ? "This includes " +
            (affected.length - selection.length) +
            " overlapping lines."
          : "",
        doc.audio_path
          ? "All voices in this interval will be silenced without moving later timestamps."
          : "There’s no managed audio to change.",
        "This clears generated notes, saved answers involving this meeting, screen evidence, drafts, live preview and all images pasted into this meeting’s private notes. Search results will update. Review any text you wrote separately.",
        "External originals, previous exports and system backups remain. This action cannot be undone.",
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  return (
    <div className="ws-privacy">
      <div className="ws-privacy-line">
        <button
          type="button"
          className="ws-text-button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ShieldCheck size={14} aria-hidden="true" />{" "}
          {meetingI18n.t("workspace.personal.privacy")}
        </button>
        {state.expires && doc.audio_path && (
          <>
            <span>
              {meetingI18n.t("workspace.personal.audioExpires")}{" "}
              {new Date(state.expires * 1000).toLocaleDateString()}
            </span>
            <button
              type="button"
              className="ws-text-button"
              disabled={busy || locked}
              onClick={() => void run("keep")}
            >
              {meetingI18n.t("workspace.personal.keepAudio")}
            </button>
          </>
        )}
        {state.pending ? (
          <>
            <span role="alert">
              {meetingI18n.t(
                "workspace.personal.playbackBlockedUntilCleanupFinishes",
              )}
            </span>
            <button
              type="button"
              disabled={busy || locked}
              onClick={() => void run("resume")}
            >
              {meetingI18n.t("workspace.personal.retryCleanup")}
            </button>
          </>
        ) : (
          !doc.audio_path && (
            <span>
              {meetingI18n.t(
                "workspace.personal.transcriptOnlyPlaybackAndAudioProcessingNeed",
              )}
            </span>
          )
        )}
        {state.redacted && (
          <span>
            {meetingI18n.t(
              "workspace.personal.redactionAppliedReviewYourTitleAndPersonal",
            )}
          </span>
        )}
      </div>
      {open && doc.segments.length > 0 && !state.pending && (
        <div className="ws-privacy-controls">
          <strong>
            {meetingI18n.t("workspace.personal.permanentlyRedactAPassage")}
          </strong>
          <p>
            {meetingI18n.t(
              "workspace.personal.toCorrectWordingUseEditTranscriptRedaction",
            )}
          </p>
          <label>
            {meetingI18n.t("workspace.personal.from")}
            <select
              value={first}
              disabled={locked || busy}
              onChange={(e) => {
                const n = Number(e.target.value);
                setFirst(n);
                setLast(Math.max(n, last));
              }}
            >
              {doc.segments.map((s, i) => (
                <option key={s.id} value={i}>
                  {label(i)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {meetingI18n.t("workspace.personal.through")}
            <select
              value={last}
              disabled={locked || busy}
              onChange={(e) => setLast(Number(e.target.value))}
            >
              {doc.segments.slice(first).map((s, i) => (
                <option key={s.id} value={i + first}>
                  {label(i + first)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="ws-secondary"
            disabled={
              locked ||
              busy ||
              !selection.length ||
              selection.every((s) => s.original_text === "[Redacted]")
            }
            onClick={async () => {
              if (await flush()) setConfirm(true);
            }}
          >
            {meetingI18n.t("workspace.personal.reviewRedaction")}
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        title={meetingI18n.t("workspace.personal.permanentlyRedactThisPassage")}
        description={description}
        confirmLabel={busy ? "Removing…" : "Redact permanently"}
        cancelLabel="Cancel"
        destructive
        confirmDisabled={busy || locked}
        onConfirm={() => void run("redact")}
        onCancel={() => {
          if (!busy) setConfirm(false);
        }}
      />
    </div>
  );
}
