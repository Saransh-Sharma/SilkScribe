import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "@/bindings";
import { unwrap } from "./api";
import { chatModel } from "./setupStorage";
import type { Entry } from "./privateEditor";

export function selectedBullet(entry: Entry) {
  const { body, start, end } = entry;
  const first = body.slice(0, start).lastIndexOf("\n") + 1;
  const next = body.indexOf("\n", first);
  const last = next === -1 ? body.length : next;
  if (end > last + 1) return;
  const line = body.slice(0, first).split("\n").length - 1;
  const original = body.slice(first, last);
  const prefix = original.match(
    /^[ \t]*(?:[-*•]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/,
  )?.[0];
  if (!prefix || !original.slice(prefix.length).trim()) return;
  return { line, original, prefix, first, last, block: entry.blocks[line] };
}

export type Bullet = NonNullable<ReturnType<typeof selectedBullet>>;

// This composer is deliberately ephemeral. It never adds a thread, recipe
// entry, answer, analytics event, or a copy of the private passage to storage.
export function PrivateRewrite({
  documentId,
  target,
  save,
  onClose,
  onApply,
}: {
  documentId: string;
  target: Bullet;
  save: () => Promise<number>;
  onClose: () => void;
  onApply: (replacement: string, edited: boolean) => void;
}) {
  const { t } = useTranslation();
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState("");
  const [replacement, setReplacement] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<string>();
  const running = useRef(false);
  const instructionBox = useRef<HTMLInputElement>(null);
  const reviewBox = useRef<HTMLInputElement>(null);

  function stop() {
    const id = request.current;
    request.current = undefined;
    if (running.current && id)
      void commands.workspaceCancelAsk(id).catch(() => {});
    running.current = false;
  }
  useEffect(() => () => stop(), []);
  useEffect(() => {
    (proposal ? reviewBox : instructionBox).current?.focus();
  }, [proposal]);
  function cancel() {
    stop();
    onClose();
  }
  async function submit() {
    if (!instruction.trim() || request.current) return;
    const ticket = crypto.randomUUID();
    request.current = ticket;
    setBusy(true);
    setError("");
    try {
      const revision = await save();
      if (request.current !== ticket) return;
      running.current = true;
      const result = await unwrap(
        commands.workspaceRunRecipe(
          "rewrite_bullet",
          [documentId],
          JSON.stringify({
            request_id: ticket,
            line: target.line,
            original: target.original,
            revision,
            instruction: instruction.trim(),
          }),
          chatModel(),
        ),
      );
      if (request.current !== ticket) return;
      if (
        !result.answer.trim() ||
        result.truncated ||
        /[\r\n\u2028\u2029]/.test(result.answer)
      ) {
        setError(
          t(
            "workspace.editor.rewriteShorter",
            "Try a shorter instruction for this bullet.",
          ),
        );
        return;
      }
      setProposal(result.answer);
      setReplacement(result.answer);
    } catch (e) {
      if (request.current !== ticket) return;
      const reason = String(e).replace(/^Error:\s*/, "");
      const known: Record<string, string> = {
        "ask:no-engine": "workspace.ask.errors.noEngine",
        "ask:busy": "workspace.ask.errors.busy",
        "ask:timeout": "workspace.ask.errors.timeout",
      };
      setError(known[reason] ? t(known[reason]) : reason);
    } finally {
      if (request.current === ticket) {
        request.current = undefined;
        running.current = false;
        setBusy(false);
      }
    }
  }
  const valid =
    !!replacement.trim() &&
    !/[\r\n\u2028\u2029]/.test(replacement) &&
    target.prefix + replacement.trim() !== target.original;
  return (
    <div
      className="private-rewrite"
      role="group"
      aria-label={t(
        "workspace.editor.rewriteChat",
        "Private chat about this bullet",
      )}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
    >
      <strong>
        {t("workspace.editor.rewriteTitle", "Rewrite one bullet")}
      </strong>
      <div className="ws-meta">
        {t(
          "workspace.editor.rewriteLocal",
          "Only this bullet and your request go to the local model. This chat stays out of history.",
        )}
      </div>
      <p dir="auto">{target.original}</p>
      {proposal ? (
        <label>
          {t("workspace.editor.rewriteReview", "Suggested replacement")}
          <input
            ref={reviewBox}
            dir="auto"
            value={replacement}
            maxLength={2000}
            onChange={(e) => setReplacement(e.target.value)}
          />
        </label>
      ) : (
        <label>
          {t("workspace.editor.rewriteAsk", "Ask for a change")}
          <input
            ref={instructionBox}
            dir="auto"
            disabled={busy}
            value={instruction}
            maxLength={500}
            placeholder={t(
              "workspace.editor.rewriteExample",
              "Make this shorter and keep the deadline",
            )}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
          />
        </label>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="private-rewrite-actions">
        {busy ? (
          <span role="status">
            <progress
              aria-label={t(
                "workspace.editor.rewriteProgress",
                "Rewriting bullet",
              )}
            />{" "}
            {t(
              "workspace.editor.rewriteLoading",
              "Preparing a local suggestion…",
            )}
          </span>
        ) : proposal ? (
          <>
            <button
              type="button"
              className="ws-primary"
              disabled={!valid}
              onClick={() =>
                onApply(replacement.trim(), replacement !== proposal)
              }
            >
              {t("workspace.editor.rewriteApply", "Replace bullet")}
            </button>
            <button
              type="button"
              className="ws-text-button"
              onClick={() => setProposal("")}
            >
              {t("workspace.editor.rewriteRevise", "Revise request")}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="ws-primary"
            disabled={!instruction.trim()}
            onClick={() => void submit()}
          >
            {t("workspace.editor.rewriteSuggest", "Suggest rewrite")}
          </button>
        )}
        <button type="button" className="ws-text-button" onClick={cancel}>
          {busy
            ? t("workspace.editor.rewriteStop", "Stop rewrite")
            : proposal
              ? t("workspace.editor.rewriteDiscard", "Discard rewrite")
              : t("workspace.cancel")}
        </button>
      </div>
    </div>
  );
}
