import {
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  LockKeyhole,
  Mic,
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
  CornerDownLeft,
  NotebookPen,
  Users,
  ListChecks,
  Headphones,
  MessagesSquare,
  GraduationCap,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { commands, type PrivateReference } from "@/bindings";
import {
  api,
  duration,
  unwrap,
  NOTE_TEMPLATES,
  type NoteTemplate,
} from "./api";
import { toast } from "sonner";
import { useChats } from "./recipeLibrary";
import { useFirstLight } from "./FirstLight";
import { useOsType } from "@/hooks/useOsType";
import { useSettingsStore } from "@/stores/settingsStore";
import { formatKeyCombination } from "@/lib/utils/keyboard";
import { cloudCleanupProvider } from "@/lib/utils/privacy";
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
import "./privateCommands.css";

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

// A slash remains ordinary draft text until a command is chosen. This lets
// Escape, blur, tab changes and failed saves preserve exactly what was typed.
type Slash = { start: number; end: number; query: string; index: number };
function readSlash(
  el: HTMLTextAreaElement,
  previous?: Slash,
): Slash | undefined {
  const { value, selectionStart: end, selectionEnd } = el;
  if (end !== selectionEnd || (!previous && value[end - 1] !== "/")) return;
  const line = value.lastIndexOf("\n", end - 1) + 1;
  const match = value.slice(line, end).match(/^([ \t]*)\/([^/\n]{0,48})$/);
  if (!match || !/^[ \t]*(?:\n|$)/.test(value.slice(end))) return;
  const start = line + match[1].length;
  if (previous && start !== previous.start) return;
  return { start, end, query: match[2], index: 0 };
}

const outlines = {
  general: [NotebookPen, ["summary", "decisions"], "meeting notes"],
  one_on_one: [Users, ["updates", "feedback", "blockers"], "one on one 1on1"],
  standup: [ListChecks, ["done", "next", "blockers"], "stand up daily"],
  customer_call: [Headphones, ["context", "pain_points", "requests"], "client"],
  interview: [
    MessagesSquare,
    ["background", "strengths", "concerns"],
    "hiring",
  ],
  lecture: [GraduationCap, ["concepts", "definitions", "questions"], "class"],
} as const satisfies Record<
  NoteTemplate,
  readonly [typeof NotebookPen, readonly string[], string]
>;

function noteCommands(t: TFunction, query: string) {
  const formats = t("workspace.editor.slash.format", "Formatting");
  const templates = t("workspace.editor.slash.outlines", "Meeting outlines");
  const entries = [
    {
      icon: Heading2,
      label: t("workspace.editor.slash.heading", "Heading"),
      hint: "##",
      aliases: "title section",
      text: "## ",
      group: formats,
    },
    {
      icon: List,
      label: t("workspace.editor.slash.bullet", "Bullet list"),
      hint: "-",
      aliases: "unordered",
      text: "- ",
      group: formats,
    },
    {
      icon: ListTodo,
      label: t("workspace.editor.slash.checkbox", "Checkbox"),
      hint: "- [ ]",
      aliases: "checklist task todo",
      text: "- [ ] ",
      group: formats,
    },
    ...NOTE_TEMPLATES.map((id) => {
      const [icon, sections, aliases] = outlines[id];
      const keys = sections.map((key) =>
        key === "summary" || key === "decisions"
          ? "workspace." + key
          : "workspace.templates.sections." + key,
      );
      keys.push("workspace.actions");
      return {
        icon,
        label: t(`workspace.templates.names.${id}`),
        aliases,
        group: templates,
        hint: keys.map((key) => t(key)).join(" · "),
        // Outlines are blank English prompts, never a request to generate notes.
        text: keys
          .map(
            (key) =>
              `## ${t(key, { lng: "en" })}\n${key === "workspace.actions" ? "- [ ] " : "- "}`,
          )
          .join("\n\n"),
      };
    }),
  ];
  const search = query.trim().toLocaleLowerCase();
  return entries.filter(({ label, aliases }) =>
    (label + " " + aliases).toLocaleLowerCase().includes(search),
  );
}

// Textareas expose a selection offset but no caret rect. Measure the slash's
// line only while the palette is open and remove the mirror immediately.
function commandAnchor(el: HTMLTextAreaElement, start: number) {
  const styles = getComputedStyle(el);
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position: "fixed",
    left: "0",
    top: "0",
    visibility: "hidden",
    pointerEvents: "none",
    width: el.clientWidth + "px",
    boxSizing: "border-box",
    padding: styles.padding,
    fontFamily: styles.fontFamily,
    fontWeight: styles.fontWeight,
    fontSize: styles.fontSize,
    wordSpacing: styles.wordSpacing,
    lineHeight: styles.lineHeight,
    letterSpacing: styles.letterSpacing,
    tabSize: styles.tabSize,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    direction: styles.direction,
  });
  mirror.textContent = el.value.slice(0, start);
  const mark = document.createElement("span");
  mark.textContent = "/";
  mirror.append(mark);
  document.body.append(mirror);
  const anchor = mark.getBoundingClientRect();
  mirror.remove();
  return anchor;
}

function SlashPalette({
  id,
  editor,
  slash,
  options,
  onPick,
  onHighlight,
}: {
  id: string;
  editor: HTMLTextAreaElement;
  slash: Slash;
  options: ReturnType<typeof noteCommands>;
  onPick: (index: number) => void;
  onHighlight: (index: number) => void;
}) {
  const { t } = useTranslation();
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = menu.current!;
    let anchor = commandAnchor(editor, slash.start);
    function place(event?: Event) {
      if (event?.target === panel) return;
      const rect = editor.getBoundingClientRect();
      const top = rect.top + editor.clientTop + anchor.top - editor.scrollTop;
      const bottom = top + anchor.height;
      const x = rect.left + editor.clientLeft + anchor.left - editor.scrollLeft;
      const below = window.innerHeight - bottom - 16;
      const above = top - 16;
      const flip = below < Math.min(360, panel.scrollHeight) && above > below;
      panel.style.maxHeight =
        Math.max(0, Math.min(360, flip ? above : below)) + "px";
      const left =
        getComputedStyle(editor).direction === "rtl"
          ? x - panel.offsetWidth
          : x;
      panel.style.left =
        Math.max(8, Math.min(left, window.innerWidth - panel.offsetWidth - 8)) +
        "px";
      panel.style.top =
        (flip ? top - panel.offsetHeight - 7 : bottom + 7) + "px";
      panel.style.visibility =
        bottom < Math.max(0, rect.top) ||
        top > Math.min(window.innerHeight, rect.bottom)
          ? "hidden"
          : "visible";
    }
    place();
    const resize = new ResizeObserver(() => {
      anchor = commandAnchor(editor, slash.start);
      place();
    });
    resize.observe(editor);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      resize.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [editor, slash.start, options.length]);
  useLayoutEffect(() => {
    menu.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [slash.index, slash.query]);

  return createPortal(
    <div
      className="private-commands"
      ref={menu}
      id={id}
      role="listbox"
      aria-label={t("workspace.editor.slash.label", "Insert in your notes")}
      onMouseDown={(event) => event.preventDefault()}
    >
      {options.map(({ icon: Icon, label, group, hint }, i) => (
        <div role="presentation" key={label}>
          {group !== options[i - 1]?.group && (
            <div aria-hidden className="private-command-group">
              {group}
            </div>
          )}
          <button
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={slash.index === i}
            aria-label={label}
            id={id + "-" + i}
            onPointerMove={() => {
              if (slash.index !== i) onHighlight(i);
            }}
            onClick={() => onPick(i)}
          >
            <Icon size={16} aria-hidden />
            <span>{label}</span>
            <small aria-hidden>{hint}</small>
            {slash.index === i && <CornerDownLeft size={13} aria-hidden />}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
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
  initialCaret?: number;
  quiet?: boolean;
  recording?: boolean;
  onVoiceSetup?: () => void;
  onSaveState?: (state: "saving" | "saved" | "saveFailed") => void;
  onContentChange?: (hasContent: boolean) => void;
};
export function UserNotes(props: Props) {
  return <Editor key={props.documentId} {...props} />;
}

/** Focusing the field doesn't start capture. The registered native shortcut
 * handles insertion here exactly as it does in any other Mac text field. */
function DictateHere({
  recording,
  focus,
  setup,
}: {
  recording: boolean;
  focus: () => void;
  setup: () => void;
}) {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const os = useOsType();
  const { access, signature } = useFirstLight();
  const [help, showHelp] = useState(false);
  const hint = useId();
  if (!settings || !access?.inventoryChecked || access.status === "checking")
    return null;
  const binding = settings.bindings?.transcribe?.current_binding?.trim();
  if (!binding || signature || access.status !== "ready")
    return (
      <button type="button" className="a1-dictate" onClick={setup}>
        <Mic size={14} aria-hidden />
        {t("a1Review.setup", "Set up voice typing")}
      </button>
    );
  const key = formatKeyCombination(binding, os);
  const hold = settings.push_to_talk !== false;
  const provider = cloudCleanupProvider(settings);
  return (
    <>
      <button
        type="button"
        className="a1-dictate"
        aria-expanded={help}
        aria-describedby={hint}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          focus();
          showHelp(!help);
        }}
      >
        <Mic size={14} aria-hidden />
        {t("a1Review.dictate", "Dictate here")}
        <kbd>
          {hold
            ? t("a1Review.holdKey", "Hold {{key}}", { key })
            : t("a1Review.pressKey", "Press {{key}}", { key })}
        </kbd>
      </button>
      <div
        className="a1-dictate-hint"
        id={hint}
        data-open={help || recording || !!provider}
        role="status"
      >
        {hold
          ? t("a1Review.hold", "Hold {{key}} to speak. Release to insert.", {
              key,
            })
          : t(
              "a1Review.press",
              "Press {{key}} to speak. Press again to insert.",
              { key },
            )}
        {recording && (
          <>
            {" "}
            {t(
              "a1Review.gate",
              "Dictation leaves your mic out of the recording. People on the call can still hear you unless you mute yourself there.",
            )}
          </>
        )}
        {provider && (
          <>
            {" "}
            {t(
              "a1Review.cloud",
              "Voice cleanup can send dictated text to {{provider}}.",
              { provider },
            )}
          </>
        )}
      </div>
    </>
  );
}

function Editor({
  documentId,
  autoFocus = false,
  initialCaret,
  quiet = false,
  recording = false,
  onVoiceSetup,
  onSaveState,
  onContentChange,
}: Props) {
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
  const revealInsertion = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const { body, blocks } = entry;
  const images = usePrivateImages(documentId);
  const [slash, setSlash] = useState<Slash>();
  const menuId = useId();
  const query = slash?.query;
  const options = useMemo(
    () => (query === undefined ? [] : noteCommands(t, query)),
    [t, query],
  );
  const menuOpen = !!slash && !!options[slash.index] && !preview;

  function insertCommand(index: number) {
    const el = textarea.current;
    const item = options[index];
    const current = history.current;
    if (
      !slash ||
      !el ||
      !item ||
      el.value !== current.body ||
      el.selectionStart !== slash.end ||
      el.selectionEnd !== slash.end ||
      current.body.slice(slash.start, slash.end) !== "/" + slash.query
    ) {
      setSlash(undefined);
      return;
    }
    const before = current.body.slice(0, slash.start);
    const indent = before.slice(before.lastIndexOf("\n") + 1);
    const text = item.text.split("\n").join("\n" + indent);
    const first = text.indexOf("\n" + indent + "- ");
    const caret =
      slash.start + (first < 0 ? text.length : first + indent.length + 3);
    revealInsertion.current = first >= 0;
    el.focus();
    update(
      replaceText(current, before + text + current.body.slice(slash.end), {
        start: caret,
        end: caret,
        scroll: el.scrollTop,
      }),
    );
  }

  async function flush() {
    clearTimeout(timer.current);
    try {
      await queue.flush();
      session.failed = false;
      setFailed(false);
      if (!queue.dirty) onSaveState?.("saved");
      return session.savedRevision();
    } catch (error) {
      session.failed = true;
      setFailed(true);
      onSaveState?.("saveFailed");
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
    const firstFocus = autoFocus && !session.focused;
    // Setup can own focus when this page first loads. Seed the selection
    // now without moving focus out of the audio controls.
    if (!session.focused && initialCaret !== undefined) {
      session.focused = true;
      const caret = Math.max(0, Math.min(initialCaret, el.value.length));
      history.select({ start: caret, end: caret, scroll: 0 });
      revealInsertion.current = true;
    }
    if (firstFocus) {
      session.focused = true;
      // A slow read must not steal the cursor from a title or setup control.
      if (
        document.activeElement === document.body ||
        document.activeElement === el.closest(".ws-transcript")
      )
        el.focus();
    }
    const { start, end, scroll } = history.current;
    el.setSelectionRange(start, end);
    el.scrollTop = scroll;
    if (revealInsertion.current) {
      revealInsertion.current = false;
      const caret = commandAnchor(el, start);
      el.scrollTop = Math.max(scroll, caret.bottom + 8 - el.clientHeight);
    }
  });
  const hasContent = body.trim() !== "";
  useEffect(() => onContentChange?.(hasContent), [hasContent, onContentChange]);

  function changed(reposition = true) {
    if (reposition) setSlash(undefined);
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
    onSaveState?.("saving");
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
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    const el = event.currentTarget;
    const current = history.current;
    const key = event.key.toLowerCase();
    if (
      slash &&
      menuOpen &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      ["arrowdown", "arrowup", "enter", "escape"].includes(key)
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (key === "escape") setSlash(undefined);
      else if (key === "enter") insertCommand(slash.index);
      else
        setSlash({
          ...slash,
          index:
            (slash.index + options.length + (key === "arrowdown" ? 1 : -1)) %
            options.length,
        });
      return;
    }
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
  const tools = (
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
  );
  return (
    <section className="ws-user-notes" aria-labelledby={`notes-${documentId}`}>
      <div className="private-heading">
        <h2 id={`notes-${documentId}`}>{t("workspace.yourNotes")}</h2>
        <span className="ws-private-label">
          <LockKeyhole size={12} aria-hidden />
          {t("workspace.personal.privateOnThisDevice")}
        </span>
        {onVoiceSetup && loaded && !preview && (
          <DictateHere
            recording={recording}
            setup={onVoiceSetup}
            focus={() => {
              const field = textarea.current;
              if (!field) return;
              // A pointer selection may blur before React receives "select".
              // Read the native offsets before focus is transferred back.
              const { start, end, scroll } = selection(field);
              field.focus();
              field.setSelectionRange(start, end);
              field.scrollTop = scroll;
              history.select({ start, end, scroll });
            }}
          />
        )}
        {quiet ? (
          <details className="note-format">
            <summary
              aria-label={t("workspace.editor.format", "Format private notes")}
            >
              {t("capture.format", "Aa")}
            </summary>
            {tools}
          </details>
        ) : (
          tools
        )}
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
          aria-controls={menuOpen ? menuId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            menuOpen ? menuId + "-" + slash.index : undefined
          }
          placeholder={
            quiet
              ? t("capture.write", "Start writing…")
              : t("a1Review.write", "Add a private note…")
          }
          onBlur={(event) => {
            history.select(selection(event.currentTarget));
            setSlash(undefined);
          }}
          onCompositionStart={() => setSlash(undefined)}
          value={body}
          disabled={!loaded}
          rows={8}
          onPaste={images.paste}
          onChange={(e) => {
            const input = (e.nativeEvent as InputEvent).inputType;
            setSlash(
              input === "insertText" ||
                (input === "deleteContentBackward" && slash)
                ? readSlash(e.currentTarget, slash)
                : undefined,
            );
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
          onSelect={(e) => {
            const next = selection(e.currentTarget);
            history.select(next);
            setSlash((open) =>
              open && next.start === open.end && next.end === open.end
                ? open
                : undefined,
            );
          }}
          onScroll={(e) => history.select(selection(e.currentTarget))}
          onKeyDown={keydown}
        />
      )}
      {menuOpen && textarea.current && (
        <SlashPalette
          editor={textarea.current}
          slash={slash}
          id={menuId}
          options={options}
          onPick={insertCommand}
          onHighlight={(index) => setSlash({ ...slash, index })}
        />
      )}
      {images.view}
    </section>
  );
}
