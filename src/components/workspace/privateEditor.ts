import type {
  PrivateBlock,
  PrivateNotebook,
  PrivateReference,
} from "@/bindings";

export type Selection = { start: number; end: number; scroll: number };
export type Entry = Pick<PrivateNotebook, "body" | "blocks"> & Selection;
type Insert = {
  origin: "assistant" | "edited_assistant";
  sources: PrivateReference[];
};
export type Format = "heading" | "task" | "bullet" | "indent" | "outdent";
const depth = (line: string) =>
  Math.floor((line.match(/^[ \t]*/)?.[0].replace(/\t/g, "  ").length ?? 0) / 2);
function newBlock(line: string, insertion?: Insert): PrivateBlock {
  return {
    id: crypto.randomUUID(),
    revision: 1,
    depth: depth(line),
    origin: "written",
    sources: [],
    ...insertion,
  };
}

export function initialEntry({
  body,
  blocks,
}: Pick<PrivateNotebook, "body" | "blocks">): Entry {
  const rows = body.split("\n");
  return {
    body,
    blocks:
      blocks.length === rows.length
        ? blocks
        : rows.map((line) => newBlock(line)),
    start: body.length,
    end: body.length,
    scroll: 0,
  };
}

// Keep both unchanged ranges intact when a run of lines is inserted, deleted
// or edited. Splitting a line retains the original identity on its first half.
export function replaceText(
  before: Entry,
  body: string,
  selection: Selection,
  insertion?: Insert,
): Entry {
  const rows = body.split("\n");
  const old = before.body.split("\n");
  let prefix = 0,
    suffix = 0;
  while (prefix < old.length && old[prefix] === rows[prefix]) prefix++;
  while (
    suffix < Math.min(old.length, rows.length) - prefix &&
    old[old.length - suffix - 1] === rows[rows.length - suffix - 1]
  )
    suffix++;
  const blocks = rows.map((line, i): PrivateBlock => {
    if (i < prefix) return before.blocks[i];
    if (i >= rows.length - suffix)
      return before.blocks[old.length - rows.length + i];
    if (insertion || i >= old.length - suffix)
      return newBlock(line, line.trim() ? insertion : undefined);
    const previous = before.blocks[i];
    if (old[i] === line) return previous;
    return {
      ...previous,
      revision: previous.revision + 1,
      depth: depth(line),
      origin: previous.origin === "written" ? "written" : "edited_assistant",
    };
  });
  return { body, blocks, ...selection };
}

export function formatLines(entry: Entry, kind: Format): Entry {
  const { body, start, end } = entry;
  const first = body.slice(0, start).lastIndexOf("\n") + 1;
  const tail = body.indexOf("\n", Math.max(start, end - 1));
  const stop = tail < 0 ? body.length : tail;
  const lines = body.slice(first, stop).split("\n");
  const updated = lines.map((line) => {
    if (kind === "indent") return "  " + line;
    if (kind === "outdent") return line.replace(/^(?: {1,2}|\t)/, "");
    const indent = line.match(/^[ \t]*/)?.[0] ?? "";
    const content = line.slice(indent.length);
    const marker =
      kind === "task" ? "- [ ] " : kind === "heading" ? "## " : "- ";
    const match = content.match(/^(?:#{1,6} |[-*•] (?:\[[ xX]\] )?|\d+[.)] )/);
    return (
      indent +
      (match?.[0] === marker ? "" : marker) +
      content.slice(match?.[0].length ?? 0)
    );
  });
  const result = body.slice(0, first) + updated.join("\n") + body.slice(stop);
  const offset = updated[0].length - lines[0].length;
  return replaceText(entry, result, {
    start: Math.max(first, start + offset),
    end: Math.max(first, end + result.length - body.length),
    scroll: entry.scroll,
  });
}

export function toggleTask(entry: Entry, index: number): Entry {
  const rows = entry.body.split("\n");
  rows[index] = rows[index].replace(
    /^(\s*[-*•] \[)([ xX])\]/,
    (_, prefix, checked) => prefix + (checked === " " ? "x" : " ") + "]",
  );
  return replaceText(entry, rows.join("\n"), {
    start: entry.start,
    end: entry.end,
    scroll: entry.scroll,
  });
}

export function moveLine(entry: Entry, direction: -1 | 1): Entry {
  const rows = entry.body.split("\n");
  const i = entry.body.slice(0, entry.start).split("\n").length - 1;
  const j = i + direction;
  if (j < 0 || j >= rows.length) return entry;
  const shift = (rows[j].length + 1) * direction;
  [rows[i], rows[j]] = [rows[j], rows[i]];
  const blocks = entry.blocks.slice();
  [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
  const start = entry.start + shift;
  return { ...entry, body: rows.join("\n"), blocks, start, end: start };
}

// Bounded in-memory history. It survives stage changes, never enters web
// storage or the shared transcript, and is pruned on large pasted notes.
export class PrivateHistory {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private input = "";
  private lastType = 0;
  constructor(public current: Entry) {}
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  replace(next: Entry, input = "", now = Date.now()) {
    if (next === this.current) return;
    if (!input || input !== this.input || now - this.lastType > 650) {
      this.past.push(this.current);
      let budget = 2_000_000;
      for (let i = this.past.length - 1; i >= 0; i--) {
        const item = this.past[i];
        budget -= item.body.length + item.blocks.length * 32;
        if (budget < 0 || this.past.length - i > 80) {
          this.past.splice(0, i + 1);
          break;
        }
      }
    }
    this.input = input;
    this.lastType = now;
    this.current = next;
    this.future = [];
  }
  select(next: Selection) {
    if (next.start !== this.current.start || next.end !== this.current.end)
      this.input = "";
    this.current = { ...this.current, ...next };
  }
  travel(redo = false): boolean {
    const next = (redo ? this.future : this.past).pop();
    if (!next) return false;
    (redo ? this.past : this.future).push(this.current);
    this.current = next;
    this.input = "";
    return true;
  }
}
