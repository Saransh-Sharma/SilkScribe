import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import {
  LockKeyhole,
  Heading2,
  List,
  ListTodo,
  IndentIncrease,
  IndentDecrease,
  Undo2,
  Redo2,
  Eye,
  Pencil,
  MessageSquareText,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { commands, type PrivateReference } from "@/bindings";
import { api, duration, unwrap } from "./api";
import { toast } from "sonner";
import { useChats } from "./recipeLibrary";
import { SaveQueue } from "./saveQueue";
import { toastError } from "@/lib/utils/toastError";
import {
  initialEntry,
  replaceText,
  PrivateHistory,
  formatLines,
  moveLine,
  toggleTask,
  type Entry,
  type Format,
} from "./privateEditor";
import { usePrivateImages } from "./PrivateImages";
import { PrivateRewrite, selectedBullet, type Bullet } from "./PrivateRewrite";
import "./privateEditor.css";

const SAVE_DELAY_MS = 500;
const LIST_ITEM = /^(\s*)([-*•]|\d+[.)])\s+(?:\[[ xX]\] )?/;

export function continueList(
  text: string,
  caret: number,
  selectionEnd = caret,
): { text: string; caret: number } | null {
  const lineStart = text.slice(0, caret).lastIndexOf("\n") + 1;
  const line = text.slice(lineStart, caret);
  const match = line.match(LIST_ITEM);
  if (!match) return null;
  if (line.trim() === match[0].trim())
    return {
      text: text.slice(0, lineStart) + text.slice(selectionEnd),
      caret: lineStart,
    };
  const marker = /^\d/.test(match[2])
    ? `${parseInt(match[2], 10) + 1}${match[2].slice(-1)}`
    : match[2];
  const insert = `\n${match[1]}${marker} ${match[0].includes("[") ? "[ ] " : ""}`;
  return {
    text: text.slice(0, caret) + insert + text.slice(selectionEnd),
    caret: caret + insert.length,
  };
}

// One drain per document, including the time between a live editor unmounting
// and a review editor mounting. Never replace an in-flight save on remount.
function createSession(id: string) {
  const history = new PrivateHistory(initialEntry({ body: "", blocks: [] }));
  let revision = 0;
  const native = isTauri();
  const queue = new SaveQueue<Entry>(async ({ body, blocks }) => {
    if (!native) {
      await api.saveUserNotes(id, body);
      return;
    }
    const saved = await unwrap(
      commands.workspaceNoteBlocks(id, { body, blocks, revision }),
    );
    revision = saved.revision;
  });
  return {
    history,
    queue,
    savedRevision: () => revision,
    focused: false,
    loaded: false,
    active: 0,
    preview: false,
    failed: false,
    async load() {
      if (this.loaded) return;
      const note = native
        ? await unwrap(commands.workspaceNoteBlocks(id, null))
        : { body: await api.userNotes(id), revision: 0, blocks: [] };
      if (this.loaded) return;
      history.current = initialEntry(note);
      revision = note.revision;
      this.loaded = true;
    },
  };
}
const sessions = new Map<string, ReturnType<typeof createSession>>();
function sessionFor(id: string) {
  const session = sessions.get(id) ?? createSession(id);
  sessions.delete(id);
  sessions.set(id, session);
  for (const [key, inactive] of sessions) {
    if (sessions.size <= 6) break;
    if (!inactive.active && !inactive.queue.dirty && key !== id)
      sessions.delete(key);
  }
  return session;
}
export async function flushPrivateNotes(ids: string[]) {
  await Promise.all(ids.map((id) => sessions.get(id)?.queue.flush()));
}
function selection(el: HTMLTextAreaElement) {
  return {
    start: el.selectionStart,
    end: el.selectionEnd,
    scroll: el.scrollTop,
  };
}

type Props = {
  documentId: string;
  autoFocus?: boolean;
  onContentChange?: (hasContent: boolean) => void;
};
export function UserNotes(props: Props) {
  return <Editor key={props.documentId} {...props} />;
}

function Editor({ documentId, autoFocus = false, onContentChange }: Props) {
  const { t } = useTranslation();
  const [session] = useState(() => sessionFor(documentId));
  const { history, queue } = session;
  const [entry, setEntry] = useState(history.current);
  const [preview, setPreview] = useState(session.preview);
  const [rewrite, setRewrite] = useState<Bullet>();
  const [loaded, setLoaded] = useState(session.loaded);
  const [failed, setFailed] = useState(session.failed);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const restore = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const { body, blocks } = entry;
  const images = usePrivateImages(documentId);

  async function flush() {
    clearTimeout(timer.current);
    try {
      await queue.flush();
      session.failed = false;
      setFailed(false);
      return session.savedRevision();
    } catch (error) {
      session.failed = true;
      setFailed(true);
      throw error;
    }
  }

  async function save() {
    try {
      await flush();
    } catch (error) {
      toastError(t("workspace.errors.saveNotes"), error);
    }
  }

  useEffect(() => {
    let current = true;
    session.active++;
    void session
      .load()
      .then(() => {
        if (!current) return;
        setEntry(history.current);
        setLoaded(true);
      })
      .catch((error) => {
        if (current) toastError(t("workspace.errors.loadNotes"), error);
      });
    return () => {
      current = false;
      session.active--;
      if (queue.dirty) void save();
    };
  }, [session]);

  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el || !loaded || !restore.current) return;
    restore.current = false;
    if (autoFocus && !session.focused) {
      session.focused = true;
      el.focus();
    }
    const { start, end, scroll } = history.current;
    el.setSelectionRange(start, end);
    el.scrollTop = scroll;
  });
  const hasContent = body.trim() !== "";
  useEffect(() => onContentChange?.(hasContent), [hasContent, onContentChange]);

  function changed(reposition = true) {
    setRewrite(undefined);
    document.dispatchEvent(
      new CustomEvent("silkscribe:private-edited", { detail: documentId }),
    );
    const chat = useChats.getState();
    if (
      chat.threads.some((thread) =>
        thread.answers.some(
          (a) =>
            a.job.privateNotes && a.documents.some((d) => d.id === documentId),
        ),
      )
    )
      chat.redact(documentId, true);
    restore.current = reposition;
    setEntry(history.current);
    queue.enqueue(history.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_DELAY_MS);
  }
  function update(next: Entry, input?: string) {
    if (!loaded || next === history.current) return;
    history.replace(next, input);
    changed(input === undefined);
  }
  function format(kind: Format) {
    textarea.current?.focus();
    update(formatLines(history.current, kind));
  }
  function travel(redo = false) {
    textarea.current?.focus();
    if (history.travel(redo)) changed();
  }
  useEffect(() => {
    if (!loaded) return;
    function append(event: Event) {
      const { detail } = event as CustomEvent<{
        documentId: string;
        text: string;
        origin: "assistant" | "edited_assistant";
        sources: PrivateReference[];
      }>;
      if (
        detail.documentId !== documentId ||
        !detail.text.trim() ||
        event.defaultPrevented
      )
        return;
      event.preventDefault();
      const before = history.current;
      const after = before.body + (before.body ? "\n\n" : "") + detail.text;
      update(
        replaceText(
          before,
          after,
          { start: after.length, end: after.length, scroll: before.scroll },
          { origin: detail.origin, sources: detail.sources },
        ),
      );
      toast.success(t("workspace.editor.added", "Added to your notes"), {
        action: {
          label: t("workspace.editor.undo", "Undo"),
          onClick: () => {
            const current = history.current;
            if (!current.body.startsWith(after) || !session.active) {
              toast.error(
                t(
                  "workspace.editor.recheck",
                  "The note changed. Review the insertion in your notes.",
                ),
              );
              return;
            }
            const next = before.body + current.body.slice(after.length);
            update(
              replaceText(current, next, {
                start: before.start,
                end: before.end,
                scroll: before.scroll,
              }),
            );
          },
        },
      });
    }
    document.addEventListener("silkscribe:append-note", append);
    return () => document.removeEventListener("silkscribe:append-note", append);
  });

  function keydown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    const el = event.currentTarget;
    const current = history.current;
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && ["z", "y"].includes(key)) {
      event.preventDefault();
      travel(event.shiftKey || key === "y");
    } else if (event.altKey && (key === "arrowup" || key === "arrowdown")) {
      event.preventDefault();
      update(moveLine(current, key === "arrowup" ? -1 : 1));
    } else if (
      key === "tab" &&
      body.slice(0, el.selectionEnd).split("\n").pop()?.match(LIST_ITEM)
    ) {
      event.preventDefault();
      format(event.shiftKey ? "outdent" : "indent");
    } else if (key === "enter" && !event.shiftKey) {
      const next = continueList(body, el.selectionStart, el.selectionEnd);
      if (next) {
        event.preventDefault();
        update(
          replaceText(current, next.text, {
            start: next.caret,
            end: next.caret,
            scroll: el.scrollTop,
          }),
        );
      }
    }
  }

  function askForRewrite() {
    if (textarea.current) history.select(selection(textarea.current));
    const target = selectedBullet(history.current);
    if (!target) {
      toast.error(
        t(
          "workspace.editor.rewritePick",
          "Place the cursor in one bullet or select it first.",
        ),
      );
      textarea.current?.focus();
      return;
    }
    if (target.original.length > 2000) {
      toast.error(
        t(
          "workspace.editor.rewriteLimit",
          "Choose a bullet under 2,000 characters.",
        ),
      );
      return;
    }
    setRewrite(target);
  }
  function replaceBullet(target: Bullet, replacement: string, edited: boolean) {
    const current = history.current;
    if (
      current.blocks[target.line] !== target.block ||
      current.body.slice(target.first, target.last) !== target.original
    ) {
      setRewrite(undefined);
      toast.error(
        t(
          "workspace.editor.rewriteChanged",
          "Your note changed. Select the bullet again.",
        ),
      );
      return;
    }
    const start = target.first + target.prefix.length;
    const body =
      current.body.slice(0, start) +
      replacement +
      current.body.slice(target.last);
    const next = replaceText(current, body, {
      start,
      end: start + replacement.length,
      scroll: current.scroll,
    });
    next.blocks[target.line] = {
      ...next.blocks[target.line],
      origin: edited ? "edited_assistant" : "assistant",
    };
    update(next);
    textarea.current?.focus();
  }
  const actions = [
    [
      Heading2,
      t("workspace.editor.heading", "Section heading"),
      () => format("heading"),
      false,
    ],
    [
      List,
      t("workspace.editor.list", "Bullet list"),
      () => format("bullet"),
      false,
    ],
    [
      ListTodo,
      t("workspace.editor.task", "Checklist"),
      () => format("task"),
      false,
    ],
    [
      IndentDecrease,
      t("workspace.editor.outdent", "Outdent"),
      () => format("outdent"),
      false,
    ],
    [
      IndentIncrease,
      t("workspace.editor.indent", "Indent"),
      () => format("indent"),
      false,
    ],
    [
      MessageSquareText,
      t("workspace.editor.rewriteBullet", "Ask chat to rewrite this bullet"),
      askForRewrite,
      !!rewrite,
    ],
    [
      Undo2,
      t("workspace.editor.undoTyping", "Undo typing"),
      () => travel(),
      !history.canUndo,
    ],
    [
      Redo2,
      t("workspace.editor.redo", "Redo"),
      () => travel(true),
      !history.canRedo,
    ],
  ] as const;
  const mode = preview
    ? t("workspace.editor.edit", "Edit your notes")
    : t("workspace.editor.preview", "Preview your notes");
  const ModeIcon = preview ? Pencil : Eye;
  return (
    <section className="ws-user-notes" aria-labelledby={`notes-${documentId}`}>
      <div className="private-heading">
        <h2 id={`notes-${documentId}`}>{t("workspace.yourNotes")}</h2>
        <span className="ws-private-label">
          <LockKeyhole size={12} aria-hidden />
          {t("workspace.personal.privateOnThisDevice")}
        </span>
        <div
          role="group"
          aria-label={t("workspace.editor.format", "Format private notes")}
        >
          {!preview &&
            actions.map(([Icon, label, run, disabled]) => (
              <button
                key={label}
                type="button"
                title={label}
                aria-label={label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={run}
                disabled={!loaded || disabled}
              >
                <Icon size={15} />
              </button>
            ))}
          <button
            type="button"
            title={mode}
            aria-label={mode}
            onClick={() => {
              restore.current = true;
              setRewrite(undefined);
              session.preview = !preview;
              setPreview(!preview);
            }}
            disabled={!loaded}
          >
            <ModeIcon size={15} />
          </button>
        </div>
      </div>
      {rewrite && (
        <PrivateRewrite
          documentId={documentId}
          target={rewrite}
          save={flush}
          onClose={() => {
            setRewrite(undefined);
            textarea.current?.focus();
          }}
          onApply={(replacement, edited) =>
            replaceBullet(rewrite, replacement, edited)
          }
        />
      )}
      {failed && (
        <div role="alert">
          {t(
            "workspace.editor.unsaved",
            "Changes are still on this device and have not been saved.",
          )}{" "}
          <button
            type="button"
            className="ws-text-button"
            onClick={() => void save()}
          >
            {t("workspace.editor.retry", "Retry save")}
          </button>
        </div>
      )}
      {preview ? (
        <div className="private-preview">
          {body.split("\n").map((line, i) => {
            const block = blocks[i];
            const task = line.match(/^\s*[-*•] \[([ xX])\] (.*)$/);
            const title = line.match(/^\s*#{1,6} (.*)$/);
            return (
              <div
                key={block.id}
                style={{ paddingInlineStart: Math.min(block.depth, 10) * 18 }}
              >
                {task ? (
                  <label>
                    <input
                      type="checkbox"
                      checked={task[1] !== " "}
                      onChange={() => update(toggleTask(history.current, i))}
                    />
                    {task[2]}
                  </label>
                ) : title ? (
                  <strong>{title[1]}</strong>
                ) : (
                  line.trimStart() || "\u00a0"
                )}
                {block.origin !== "written" && (
                  <details>
                    <summary>
                      {block.origin === "assistant"
                        ? t("workspace.editor.assistant", "From chat")
                        : t(
                            "workspace.editor.editedAssistant",
                            "Edited from chat",
                          )}
                    </summary>
                    {block.sources.map((source, index) => (
                      <span key={index}>
                        {source.start === null
                          ? t("workspace.editor.privateSource", "Private notes")
                          : duration(source.start)}{" "}
                        ·{" "}
                        {t(
                          "workspace.editor.sourceRevision",
                          "Source revision {{revision}}",
                          { revision: source.revision },
                        )}
                      </span>
                    ))}
                  </details>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <textarea
          ref={textarea}
          dir="auto"
          aria-labelledby={`notes-${documentId}`}
          placeholder={t("workspace.yourNotesPlaceholder")}
          value={body}
          disabled={!loaded}
          rows={8}
          onPaste={images.paste}
          onChange={(e) => {
            const input = (e.nativeEvent as InputEvent).inputType;
            update(
              replaceText(history.current, e.target.value, selection(e.target)),
              [
                "insertText",
                "deleteContentBackward",
                "deleteContentForward",
              ].includes(input)
                ? input
                : "",
            );
          }}
          onSelect={(e) => history.select(selection(e.currentTarget))}
          onScroll={(e) => history.select(selection(e.currentTarget))}
          onKeyDown={keydown}
        />
      )}
      {images.view}
    </section>
  );
}
