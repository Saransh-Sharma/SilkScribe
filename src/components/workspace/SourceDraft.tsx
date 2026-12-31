import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, NotebookPen } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "sonner";
import type { NoteEvidence, Segment } from "@/bindings";
import { toastError } from "@/lib/utils/toastError";
import { DraftEnvelope } from "../../ui/rare/DraftEnvelope";
import { api, type Document } from "./api";
import { spokenSource } from "./NoteCitations";

// A retained citation can still be inspected after a correction. Only quote
// a matching, resolved passage from the active transcript in a new draft.
export function canQuote(
  doc: Document,
  source: NoteEvidence,
  segment?: Segment,
) {
  return (
    doc.stage === "complete" &&
    doc.source !== "dictation" &&
    !!segment &&
    segment.id === source.segment_id &&
    !!segment.text.trim() &&
    segment.text === source.text &&
    segment.original_text !== "[Redacted]" &&
    (source.start === null || source.start === segment.start) &&
    (source.end === null || source.end === segment.end) &&
    !doc.review_sources?.includes(segment.id) &&
    !/\[(?:redacted|translation unclear|confirm owner)/i.test(segment.text)
  );
}

export function nextAction(
  doc: Document,
  segments: Map<string, Segment>,
  mine?: string,
) {
  const { notes } = doc;
  if (
    !notes ||
    notes.transcript_revision !== doc.revision ||
    doc.notes_candidate
  )
    return;
  const open = notes.actions.filter(
    (item) =>
      !item.done &&
      item.origin !== "user" &&
      item.text.trim() &&
      item.sources.length &&
      !item.text.includes("[Confirm owner]"),
  );
  // Prefer an explicitly linked owner. A speaker isn't necessarily the owner.
  const ordered = mine
    ? [
        ...open.filter((a) => a.owner === mine),
        ...open.filter((a) => a.owner !== mine),
      ]
    : open;
  for (const action of ordered) {
    const sources = action.sources.map((id) =>
      spokenSource(
        id,
        segments.get(id),
        doc.history_id === null,
        doc.revision,
        action.evidence,
      ),
    );
    if (
      !sources.every((s) => s && canQuote(doc, s, segments.get(s.segment_id)))
    )
      continue;
    const source = sources[0];
    if (source) return { action, source };
  }
}

export type DraftText = { quote: string; message: string };

/** No generation, recipient or dispatch. The only input to this editable
 * question is the one cited turn. The full-meeting recipes remain separate. */
export function SourceDraft({
  doc,
  source,
  drafts,
  flush,
  onAdded,
}: {
  doc: Document;
  source: NoteEvidence;
  drafts: Map<string, DraftText>;
  flush: () => Promise<boolean>;
  onAdded?: () => void;
}) {
  const { t } = useTranslation();
  const key = source.segment_id;
  const previous = drafts.get(key);
  const initial = t(
    "a1Review.message",
    "Hi,\n\nI wanted to follow up on this part of our meeting.\n\n“{{quote}}”\n\nCould you confirm the next step and timing?",
    { quote: source.text },
  );
  const [message, setMessage] = useState(
    previous?.quote === source.text ? previous.message : initial,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    field.current?.focus({ preventScroll: true });
    return () => {
      active.current = false;
    };
  }, []);

  async function keep(copy: boolean) {
    setBusy(true);
    setError("");
    const stale = t(
      "a1Review.stale",
      "The source changed. Reopen the transcript to check it.",
    );
    try {
      if (!(await flush()) || !active.current) return;
      const current = await api.get(doc.id);
      if (!active.current) return;
      if (
        !current ||
        doc.attempt_id !== current.attempt_id ||
        !canQuote(
          current,
          source,
          current.segments.find((s) => s.id === key),
        )
      ) {
        setError(stale);
        return;
      }
      if (copy) {
        await writeText(message);
        toast.success(t("workspace.recipes.copied"));
        return;
      }
      if (!onAdded) return;
      const append = new CustomEvent("silkscribe:append-note", {
        cancelable: true,
        detail: {
          documentId: doc.id,
          text: message,
          origin: message === initial ? "assistant" : "edited_assistant",
          sources: [
            {
              document_id: doc.id,
              start: source.start,
              attempt_id: current.attempt_id ?? "",
              revision: current.revision,
            },
          ],
        },
      });
      if (document.dispatchEvent(append)) {
        setError(
          t(
            "a1Review.retry",
            "Your notes aren’t ready. Try again in a moment.",
          ),
        );
      } else {
        drafts.delete(key);
        onAdded();
      }
    } catch (error) {
      if (active.current)
        toastError(
          copy
            ? t("workspace.recipes.copyFailed")
            : t("workspace.errors.saveNotes"),
          error,
        );
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return (
    <section className="a1-source-draft">
      <DraftEnvelope
        label={t("a1Review.unsent", "Follow-up draft · Not sent")}
        animate={false}
      >
        <textarea
          ref={field}
          dir="auto"
          aria-label={t("a1Review.draft", "Follow-up draft")}
          value={message}
          rows={7}
          readOnly={busy}
          onChange={(e) => {
            const value = e.currentTarget.value;
            drafts.set(key, { quote: source.text, message: value });
            setMessage(value);
          }}
        />
      </DraftEnvelope>
      {error && <p role="alert">{error}</p>}
      <div className="ws-actions">
        {onAdded && (
          <button
            className="ws-primary"
            disabled={busy || !message.trim()}
            onClick={() => void keep(false)}
          >
            <NotebookPen size={15} aria-hidden />
            {t("a1Review.keep", "Keep in my notes")}
          </button>
        )}
        <button
          className="ws-secondary"
          disabled={
            busy || !message.trim() || message.includes("[Confirm owner]")
          }
          onClick={() => void keep(true)}
        >
          <Copy size={14} aria-hidden />
          {t("workspace.personal.copyDraft")}
        </button>
      </div>
    </section>
  );
}
