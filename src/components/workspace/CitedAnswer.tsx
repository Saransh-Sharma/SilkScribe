import { DraftEnvelope } from "../../ui/rare/DraftEnvelope";
import meetingI18n from "i18next";
import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, Copy } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "sonner";
import type { Snapshot } from "./recipeLibrary";
import type { AskAnswer, AskSource } from "@/bindings";
import { toastError } from "@/lib/utils/toastError";
import { duration } from "./api";

/** The text without its [p1] citation markers, for copying elsewhere. */
export const withoutCitations = (text: string) =>
  text
    .replace(/\s*\[p\d+\]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();

/** Text from the Library (an Ask answer, a recipe), with each [p1] marker
 * as a numbered button that opens its source, the sources listed below, and
 * a reminder to check them. */
export function CitedAnswer({
  result,
  onOpen,
  copyable = false,
  checkDraft,
  draft,
  onDraft,
  saveTo,
  sample = false,
  email = false,
  animate = false,
  documents = [],
}: {
  result: AskAnswer;
  onOpen: (documentId: string, start: number | null) => void;
  /** Offer to copy the text, without its citation markers. */
  copyable?: boolean;
  checkDraft?: () => Promise<boolean>;
  draft?: string;
  onDraft?: (next: string | undefined) => void;
  saveTo?: string;
  sample?: boolean;
  email?: boolean;
  animate?: boolean;
  documents?: Snapshot[];
}) {
  const { t } = useTranslation();
  const original = withoutCitations(result.answer);
  const finalText = draft ?? original;
  const unresolved = finalText.includes("[Confirm owner]");
  // A generated "I" could be any attendee. Keep the evidence intact and
  // require the writer to review first-person claims before copying them.
  const needsReview =
    !!onDraft &&
    draft === undefined &&
    /\bI(?:['’](?:m|ll|ve|d)|\s+(?:am|will|shall|have|agree|commit|promise|can))\b/i.test(
      original,
    );
  const [edit, setEdit] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const reviewed = async () => {
    if (checkDraft && (await checkDraft().catch(() => false))) return true;
    toast.error("Could not verify the draft. Check the meeting and try again.");
    return false;
  };
  const sourceLabel = (source: AskSource) =>
    [
      source.title,
      new Date(source.created_at * 1000).toLocaleDateString(),
      source.start === null
        ? t("workspace.ask.yourNotes")
        : duration(source.start),
    ].join(" · ");

  const parts = result.answer.split(/(\[p\d+\])/).map((part, index) => {
    const id = /^\[(p\d+)\]$/.exec(part)?.[1];
    if (!id) return <Fragment key={index}>{part}</Fragment>;
    const position = result.sources.findIndex((source) => source.id === id);
    if (position < 0) return null;
    const source = result.sources[position];
    if (sample) return <sup key={index}>{position + 1}</sup>;
    return (
      <button
        key={index}
        className="ws-ask-cite"
        aria-label={t("workspace.ask.openSource", {
          source: sourceLabel(source),
        })}
        onClick={() => onOpen(source.document_id, source.start)}
      >
        {position + 1}
      </button>
    );
  });

  const content = (
    <p className="ws-ask-answer" dir="auto">
      {draft ?? parts}
    </p>
  );
  return (
    <>
      {email ? (
        <DraftEnvelope
          label={t("rare.draftReview", "Draft for review")}
          animate={animate}
        >
          {content}
        </DraftEnvelope>
      ) : (
        content
      )}
      {onDraft && edit !== null && (
        <div className="rc-stack rc-fill">
          <label>
            {meetingI18n.t("workspace.personal.reviewDraft")}
            <textarea
              rows={6}
              className="rc-fill"
              value={edit}
              onChange={(event) => setEdit(event.target.value)}
            />
          </label>
          <div className="rc-row">
            <button
              className="ws-primary"
              type="button"
              disabled={!edit.trim()}
              onClick={() => {
                setPrevious(finalText);
                onDraft(edit);
                setEdit(null);
              }}
            >
              {meetingI18n.t("workspace.personal.saveDraft")}
            </button>
            <button
              className="ws-secondary"
              type="button"
              onClick={() => setEdit(null)}
            >
              {meetingI18n.t("workspace.personal.cancel")}
            </button>
          </div>
        </div>
      )}
      {copyable && edit === null && unresolved && (
        <p role="status" className="ws-meta">
          {t(
            "workspace.recipes.confirmOwner",
            "Edit the draft and replace [Confirm owner] before copying.",
          )}
        </p>
      )}
      {copyable && edit === null && !unresolved && needsReview && (
        <p role="status" className="ws-meta">
          {t(
            "workspace.recipes.reviewClaims",
            "This draft speaks for you. Check who made each commitment, then edit and save the draft before copying.",
          )}
        </p>
      )}
      {copyable && edit === null && (
        <div className="rc-row">
          {onDraft && (
            <button
              className="ws-secondary"
              type="button"
              onClick={() => {
                setEdit(finalText);
                setReview(false);
              }}
            >
              {meetingI18n.t("workspace.personal.editDraft")}
            </button>
          )}
          {previous !== null && onDraft && (
            <button
              className="ws-text-button"
              type="button"
              onClick={() => {
                onDraft(previous === original ? undefined : previous);
                setPrevious(null);
              }}
            >
              {meetingI18n.t("workspace.personal.undoEdit")}
            </button>
          )}
          <button
            className="ws-secondary"
            type="button"
            disabled={unresolved || needsReview}
            onClick={async () => {
              if (!(await reviewed())) return;
              void writeText(finalText)
                .then(() => toast.success(t("workspace.recipes.copied")))
                .catch((error) =>
                  toastError(t("workspace.recipes.copyFailed"), error),
                );
            }}
          >
            <Copy size={14} aria-hidden="true" />
            {meetingI18n.t("workspace.personal.copyDraft")}
          </button>
          {saveTo && (
            <button
              className="ws-text-button"
              type="button"
              onClick={() => setReview(!review)}
            >
              {meetingI18n.t("workspace.personal.saveToNote")}
            </button>
          )}
        </div>
      )}
      {review && saveTo && (
        <div className="rc-card rc-stack rc-fill">
          <strong>
            {meetingI18n.t("workspace.personal.appendToYourPrivateNotes")}
          </strong>
          <p className="ws-ask-answer">{finalText}</p>
          <div className="rc-row">
            <button
              className="ws-primary"
              type="button"
              onClick={async () => {
                if (!(await reviewed())) return;
                const event = new CustomEvent("silkscribe:append-note", {
                  cancelable: true,
                  detail: {
                    documentId: saveTo,
                    text: finalText,
                    origin:
                      draft === undefined ? "assistant" : "edited_assistant",
                    sources: result.sources.flatMap(
                      ({ document_id, start }) => {
                        const source = documents.find(
                          (d) => d.id === document_id,
                        );
                        return source
                          ? [
                              {
                                document_id,
                                start,
                                revision: source.revision,
                                attempt_id: source.attempt_id,
                              },
                            ]
                          : [];
                      },
                    ),
                  },
                });
                if (document.dispatchEvent(event))
                  toast.error("Open your notes and try again.");
                else setReview(false);
              }}
            >
              {meetingI18n.t("workspace.personal.appendText")}
            </button>
            <button
              className="ws-secondary"
              type="button"
              onClick={() => setReview(false)}
            >
              {meetingI18n.t("workspace.personal.cancel")}
            </button>
          </div>
        </div>
      )}
      {!result.sources.length && (
        <p className="ws-meta">
          {meetingI18n.t(
            "workspace.personal.noSupportingPassagesWereCitedCheckThe",
          )}
        </p>
      )}
      {result.sources.length > 0 && (
        <ol className="ws-ask-sources">
          {result.sources.map((source) => (
            <li key={source.id}>
              <button
                disabled={sample}
                onClick={() => onOpen(source.document_id, source.start)}
              >
                <span className="ws-ask-source-title">
                  {sourceLabel(source)}
                </span>
                <span className="ws-ask-excerpt" dir="auto">
                  {source.text}
                </span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      )}
      {result.truncated && (
        <p className="ws-meta">{t("workspace.recipes.partial")}</p>
      )}
      <p className="ws-meta">{t("workspace.ask.checkSources")}</p>
    </>
  );
}
