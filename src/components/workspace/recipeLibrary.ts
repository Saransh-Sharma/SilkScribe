import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AskAnswer, DocumentSummary } from "@/bindings";
import catalog from "./recipeCatalog.json";

// The reference inventory and provenance are documented in
// docs/product/personal-recipes.md. The prompts are written for SilkScribe.
export const stages = {
  X: "Across meetings",
  B: "Before",
  D: "During",
  A: "After",
};
export type Stage = keyof typeof stages;
export type Recipe = (typeof catalog)[number] & {
  parent?: string;
  favorite?: boolean;
};
export const recipes: Recipe[] = catalog;
const normalize = (value: string) =>
  value.toLowerCase().replace(/[\s:;.\-_]+/g, "");
export function matches(recipe: Recipe, text: string) {
  return [
    recipe.name,
    recipe.aliases,
    recipe.description,
    recipe.creator,
    recipe.audience,
  ].some((value) => normalize(value).includes(normalize(text)));
}
export function personalCopy(recipe: Recipe, name = recipe.name): Recipe {
  return {
    ...recipe,
    name,
    parent: recipe.id,
    creator: "Me",
    id: crypto.randomUUID(),
    version: 1,
    favorite: false,
    featured: false,
  };
}
export function editedRecipe(
  original: Recipe,
  name: string,
  prompt: string,
  audience: string,
  scope: string,
): Recipe {
  return {
    ...original,
    name: name.trim(),
    prompt: prompt.trim(),
    description: prompt.trim().split(/\n/)[0].slice(0, 180),
    audience: audience.trim(),
    scope,
    version: original.version + 1,
  };
}
export function validation(personal: Recipe[], recipe: Recipe) {
  if (!recipe.name.trim()) return "Give your recipe a name.";
  if (
    personal.some(
      (item) =>
        item.id !== recipe.id &&
        normalize(item.name) === normalize(recipe.name),
    )
  )
    return "A saved recipe already uses this name.";
  if (!recipe.prompt.trim()) return "Describe the output you want.";
  if (!recipe.audience.trim()) return "Who is this for?";
  if (recipe.prompt.length > 1000)
    return "Keep the instructions within 1,000 characters.";
  return "";
}
type Library = {
  saved: Recipe[];
  recent: string[];
  list: boolean;
  put: (r: Recipe) => void;
  remove: (id: string) => void;
  used: (id: string) => void;
  setList: (list: boolean) => void;
};
export const useLibrary = create<Library>()(
  persist(
    (set) => ({
      saved: [],
      recent: [],
      list: false,
      put: (r) =>
        set((s) => ({
          saved: [r, ...s.saved.filter((item) => item.id !== r.id)],
        })),
      remove: (id) =>
        set((s) => ({ saved: s.saved.filter((item) => item.id !== id) })),
      used: (id) =>
        set((s) => ({
          recent: [id, ...s.recent.filter((item) => item !== id)].slice(0, 8),
        })),
      setList: (list) => set({ list }),
    }),
    { name: "silkscribe.recipes.v1" },
  ),
);

export type Snapshot = Pick<
  DocumentSummary,
  | "id"
  | "title"
  | "revision"
  | "attempt_id"
  | "meeting_date"
  | "private_revision"
>;
export const snapshot = ({
  id,
  title,
  revision,
  attempt_id,
  meeting_date,
  private_revision,
}: DocumentSummary): Snapshot => ({
  id,
  title,
  revision,
  attempt_id,
  meeting_date,
  private_revision,
});
export function validSnapshot(
  before: Snapshot[],
  now: DocumentSummary[] | Map<string, DocumentSummary>,
  privateNotes = false,
) {
  const byId = now instanceof Map ? now : new Map(now.map((d) => [d.id, d]));
  return (
    before.length > 0 &&
    before.every((s) => {
      const current = byId.get(s.id);
      return (
        current &&
        current.revision === s.revision &&
        (!privateNotes ||
          (s.private_revision !== undefined &&
            s.private_revision === current.private_revision)) &&
        (current.meeting_date ?? null) === (s.meeting_date ?? null) &&
        current.attempt_id === s.attempt_id &&
        current.title === s.title &&
        current.source !== "dictation"
      );
    })
  );
}
export type Job = {
  name: string;
  recipe?: string;
  input: string;
  ids: string[];
  privateNotes?: boolean;
};
export type Answer = {
  id: string;
  job: Job;
  result: AskAnswer;
  documents: Snapshot[];
  draft?: string;
  time: number;
};
export type Thread = { id: string; context: string; answers: Answer[] };
// Validate both the requested scope and the citations. A legacy unscoped
// recap cannot safely be regenerated, nor can a private answer with no
// recorded notebook revision survive an upgrade.
export function validAnswer(answer: Answer, now: Map<string, DocumentSummary>) {
  const { documents, job, result } = answer;
  const scope = new Set(documents.map((d) => d.id));
  return (
    scope.size === documents.length &&
    scope.size === job.ids.length &&
    job.ids.every((id) => scope.has(id)) &&
    new Set(job.ids).size === scope.size &&
    validSnapshot(documents, now, job.privateNotes) &&
    !!result.sources.length &&
    result.sources.every(
      (s) => scope.has(s.document_id) && (job.privateNotes || s.start !== null),
    )
  );
}

function retainAnswers(threads: Thread[], keep: (a: Answer) => boolean) {
  return threads.flatMap((thread) => {
    const answers = thread.answers.filter(keep);
    if (!answers.length) return [];
    return answers.length === thread.answers.length
      ? [thread]
      : [{ ...thread, answers }];
  });
}

type Chats = {
  threads: Thread[];
  reconcile: (docs: DocumentSummary[]) => void;
  update: (thread: Thread) => void;
  purge: (id: string) => void;
  redact: (documentId: string, privateOnly?: boolean) => void;
};
// Keep drafts in the local desktop origin. Do not pass saved chats to generation.
export const useChats = create<Chats>()(
  persist(
    (set, get) => ({
      threads: [],
      reconcile: (docs) => {
        const old = get().threads;
        if (!old.length) return;
        const byId = new Map(docs.map((d) => [d.id, d]));
        const threads = retainAnswers(old, (a) => validAnswer(a, byId));
        // Avoid writing localStorage (or changing React state) on each poll.
        if (
          threads.length !== old.length ||
          threads.some((item, i) => item !== old[i])
        )
          set({ threads });
      },
      update: (thread) =>
        set((s) => ({
          threads: [
            thread,
            ...s.threads.filter((item) => item.id !== thread.id),
          ],
        })),
      purge: (id) =>
        set((s) => ({ threads: s.threads.filter((item) => item.id !== id) })),
      redact: (id, privateOnly = false) =>
        set((s) => ({
          threads: retainAnswers(
            s.threads,
            (a) =>
              (privateOnly && !a.job.privateNotes) ||
              (!a.job.ids.includes(id) &&
                !a.documents.some((doc) => doc.id === id) &&
                !a.result.sources.some((source) => source.document_id === id)),
          ),
        })),
    }),
    { name: "silkscribe.privateChats.v1" },
  ),
);

// Invalidate all cached answers derived from the document, including follow-ups.
// Listen for the whole lifetime of the desktop window, even with Chat closed.
export const composerDrafts = new Map<string, string>();
export function invalidateEvidence(id: string) {
  useChats.getState().redact(id);
  composerDrafts.delete(id);
  composerDrafts.delete("library");
  document.dispatchEvent(
    new CustomEvent("silkscribe:clear-evidence", { detail: id }),
  );
}
if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
  void listen<string>("workspace-redaction", ({ payload: id }) =>
    invalidateEvidence(id),
  ).catch(() => {});
}

export type Selection = {
  kind: string;
  label: string;
  ids: string[];
  from: string;
  until: string;
};
export const emptySelection: Selection = {
  kind: "all",
  label: "",
  ids: [],
  from: "",
  until: "",
};
export function filterSources(
  docs: DocumentSummary[],
  selection: Selection,
  now = Date.now(),
  includePrivate = false,
) {
  const { kind, ids, from, until, label } = selection;
  const selected = new Set(ids);
  return docs.filter((d) => {
    if (d.source === "dictation" || (!d.segment_count && !includePrivate))
      return false;
    if (kind === "selected") return selected.has(d.id);
    if (kind === "week")
      return (
        d.created_at >= now / 1000 - 7 * 86400 && d.created_at <= now / 1000
      );
    if (kind === "date")
      return (
        !!(from || until) &&
        (!from ||
          d.created_at >= new Date(from + "T00:00:00").getTime() / 1000) &&
        (!until ||
          d.created_at <= new Date(until + "T23:59:59").getTime() / 1000)
      );
    if (["person", "company", "folder"].includes(kind)) return !!label;
    return true;
  });
}
export function needs(
  recipe: Recipe | undefined,
  chosen: DocumentSummary[],
  scope: Selection,
  input: string,
  calendar: string,
) {
  if (recipe?.requires === "folder" && scope.kind !== "folder")
    return "Choose a folder.";
  if (recipe?.requires === "date" && scope.kind !== "date")
    return "Choose a date range.";
  if (recipe?.requires === "calendar" && !calendar)
    return "Choose a calendar event.";
  if (!chosen.length) return "Choose at least one meeting with a transcript.";
  if (recipe?.scope === "single" && chosen.length !== 1)
    return "Choose one meeting.";
  if (recipe?.input && !input.trim()) return recipe.input;
  return "";
}
export function recipeRequest(r: Recipe, input: string, calendar: string) {
  const extra = [input.trim(), calendar].filter(Boolean).join("\n");
  if (r.creator === "SilkScribe") return { recipe: r.id, input: extra };
  return {
    recipe: "custom",
    input: [r.prompt, r.audience && "Audience: " + r.audience, r.input, extra]
      .filter(Boolean)
      .join("\n"),
  };
}

/** Keep the fallback local and ephemeral. Match complete words (including
 * short names), with a small recent window for questions about "that". */
export function liveExcerpts(preview: string, question: string) {
  const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const terms = new Set(
    words(question).filter(
      (w) =>
        w.length > 1 &&
        !/^(the|what|how|did|and|was|for|that|are|who|when)$/.test(w),
    ),
  );
  const lines = preview
    .trim()
    .split(/\n|(?<=[.?!])\s+/)
    .filter(Boolean);
  const matches = lines.filter((line) => words(line).some((w) => terms.has(w)));
  return (matches.length ? matches : lines).slice(-5);
}
