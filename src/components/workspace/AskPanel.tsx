import meetingI18n from "i18next";
import { useEffect, useId, useRef, useState, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  CalendarRange,
  MessageCircleQuestion,
  BookOpen,
  X,
  LockKeyhole,
} from "lucide-react";
import { CitedAnswer } from "./CitedAnswer";
import {
  CalendarSources,
  RecipeSources,
  useSources,
  loadMeetings,
} from "./RecipeSources";
import { useGeneration } from "./Generation";
import { RecipePicker, usePicker } from "./RecipePicker";
import { QuickRecipes } from "./RecipePanel";
import {
  composerDrafts,
  emptySelection,
  needs,
  recipeRequest,
  useChats,
  useLibrary,
  validSnapshot,
  snapshot,
  filterSources,
  type Answer,
  type Job,
  type Recipe,
  type Thread,
} from "./recipeLibrary";
import "./recipes.css";

const Browse = lazy(() =>
  import("./RecipesPage").then((m) => ({ default: m.RecipesPage })),
);
export type ChatActions = {
  onOpen: (documentId: string, start: number | null) => void;
  onSetupEngine: () => void;
};
type Props = ChatActions & {
  focusRequest?: number;
  shortcut?: string;
  meetings?: boolean;
  fullPage?: boolean;
  documentId?: string;
  livePreview?: string;
  quickRecipes?: boolean;
  initialRecipe?: Recipe;
};

function makeThread(context: string): Thread {
  return { context, id: crypto.randomUUID(), answers: [] };
}

export function AskPanel({
  onOpen,
  onSetupEngine,
  focusRequest = 0,
  shortcut,
  meetings = true,
  fullPage = false,
  documentId,
  livePreview,
  quickRecipes,
  initialRecipe,
}: Props) {
  const { t } = useTranslation();
  const context = documentId ?? "library";
  const { threads, update, purge } = useChats();
  const available = threads.filter((item) => item.context === context);
  const [thread, setThread] = useState<Thread>(
    () => (!initialRecipe && available[0]) || makeThread(context),
  );
  const [question, setQuestion] = useState(() =>
    initialRecipe ? "" : (composerDrafts.get(context) ?? ""),
  );
  const [recipe, setRecipe] = useState<Recipe | undefined>(initialRecipe);
  const [calendar, setCalendar] = useState("");
  const [picker, setPicker] = useState<number | null>(null);
  const [browse, setBrowse] = useState<"browse" | "create">();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Job>();
  const [live, setLive] = useState<{
    at: string;
    lines: string[];
    text: string;
  }>();
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pickerId = useId();
  const isLive = livePreview !== undefined;
  const [includeNotes, setIncludeNotes] = useState(false);
  const privateNotes = includeNotes && !recipe && !isLive;
  const sources = useSources(documentId, privateNotes);
  const { docs, chosen, selection, setSelection } = sources;
  const { run, status, busy, cancel } = useGeneration(onSetupEngine);
  const used = useLibrary((s) => s.used);
  const slash = question.match(/(?:^|\s)\/([^/]*)$/);
  const entries = usePicker(slash?.[1] ?? "");
  const index = picker === null ? null : Math.min(picker, entries.length - 1);

  const missing = needs(recipe, chosen, selection, question, calendar);
  const pending = recipe
    ? recipeRequest(recipe, question, calendar)
    : undefined;
  const limit =
    pending && pending.input.length > 1000
      ? "Shorten the input to keep the combined instructions within 1,000 characters."
      : "";
  const previous = thread.answers[thread.answers.length - 1];
  const restored = useRef(previous);
  useEffect(() => {
    if (documentId || initialRecipe || !restored.current) return;
    // Reopening a scoped conversation must never silently expand its reach.
    setSelection({
      ...emptySelection,
      kind: "selected",
      ids: restored.current.documents.map((d) => d.id),
    });
  }, [documentId, initialRecipe, setSelection]);

  useEffect(() => {
    if (!initialRecipe) composerDrafts.set(context, question);
  }, [context, question, initialRecipe]);
  useEffect(() => {
    if (focusRequest) {
      input.current?.focus();
      input.current?.select();
    }
  }, [focusRequest]);
  useEffect(() => {
    if (browse) dialog.current?.showModal();
  }, [browse]);
  useEffect(() => {
    if (initialRecipe && !documentId) {
      const kind =
        initialRecipe.scope === "single"
          ? "selected"
          : initialRecipe.requires === "folder"
            ? "folder"
            : initialRecipe.requires === "date"
              ? "date"
              : initialRecipe.id === "weekly_recap"
                ? "week"
                : "all";
      setSelection({ ...emptySelection, kind });
    }
  }, [initialRecipe, documentId, setSelection]);

  // Clear transient work too, including a response that is still loading.
  useEffect(() => {
    const discard = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (documentId && id !== documentId) return;
      cancel();
      setRetry(undefined);
      setLive(undefined);
      setQuestion("");
      setRecipe(undefined);
      setThread(makeThread(context));
    };
    document.addEventListener("silkscribe:clear-evidence", discard);
    return () =>
      document.removeEventListener("silkscribe:clear-evidence", discard);
  });
  useEffect(() => {
    if (!thread.answers.length) return;
    const stored = threads.find((item) => item.id === thread.id);
    if (stored !== thread) setThread(stored ?? makeThread(context));
  }, [threads, thread, context]);

  function changeThread(next: Thread) {
    setIncludeNotes(false);
    setThread(next);
    setError("");
    setRetry(undefined);
    setQuestion("");
    setRecipe(undefined);
    setCalendar("");
    if (!documentId)
      setSelection(
        next.answers.length
          ? {
              ...emptySelection,
              kind: "selected",
              ids: next.answers[next.answers.length - 1].documents.map(
                (d) => d.id,
              ),
            }
          : emptySelection,
      );
  }
  function commit(answers: Answer[]) {
    const next = { ...thread, answers };
    setThread(next);
    if (answers.length) update(next);
    else purge(next.id);
  }
  function choose(next: Recipe) {
    setIncludeNotes(false);
    setRecipe(next);
    setCalendar("");
    if (!documentId && next.scope === "single" && chosen.length !== 1)
      setSelection({ ...emptySelection, kind: "selected" });
    if (
      !documentId &&
      next.requires === "folder" &&
      selection.kind !== "folder"
    )
      setSelection({ ...emptySelection, kind: "folder" });
    if (!documentId && next.requires === "date" && selection.kind !== "date")
      setSelection({ ...emptySelection, kind: "date" });
    setBrowse(undefined);
    setPicker(null);
    setError("");
    requestAnimationFrame(() => input.current?.focus());
  }
  function pick(i: number) {
    const e = entries[i];
    if (!e) return;
    setQuestion(question.slice(0, slash?.index ?? question.length).trimEnd());
    setPicker(null);
    if (e.recipe) choose(e.recipe);
    else setBrowse(e.action);
  }
  function generate(job: Job) {
    if (busy) return;
    const inputs =
      job.recipe === "weekly_recap" && !job.ids.length
        ? filterSources(docs, { ...emptySelection, kind: "week" })
        : job.ids.length
          ? docs.filter((d) => job.ids.includes(d.id))
          : docs.filter((d) => d.segment_count);
    const before = inputs.map(snapshot);
    setError("");
    setRetry(job);
    void run(job, async (result, active) => {
      if (!result.answer) {
        setError(t("workspace.ask.nothingFound"));
        return;
      }
      const current = await loadMeetings();
      if (!active()) return;
      if (!validSnapshot(before, current)) {
        setError(
          "The source material changed. Run this again with the current transcript.",
        );
        return;
      }
      if (
        job.ids.length &&
        result.sources.some((s) => !job.ids.includes(s.document_id))
      ) {
        setError("The answer cited a meeting outside your selection.");
        return;
      }
      const byId = new Map(current.map((d) => [d.id, d]));
      const sources = result.sources.map((s) => ({
        ...s,
        title: byId.get(s.document_id)?.title ?? s.title,
      }));
      const documents = before.length
        ? before
        : current
            .filter((d) => sources.some((s) => s.document_id === d.id))
            .map(snapshot);
      const answer = {
        id: crypto.randomUUID(),
        job,
        result: { ...result, sources },
        documents,
        time: Date.now(),
      };
      commit([...thread.answers, answer]);
      setRetry(undefined);
      if (recipe) used(recipe.id);
      if (!initialRecipe) setRecipe(undefined);
      setQuestion("");
      setCalendar("");
    });
  }

  function submit() {
    if (isLive) {
      const words = question
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length > 3);
      const lines = livePreview
        .trim()
        .split(/\n|(?<=[.?!])\s+/)
        .filter(Boolean);
      const matching = lines.filter((line) =>
        words.some((w) => line.toLowerCase().includes(w)),
      );
      setLive({
        at: new Date().toLocaleTimeString(),
        lines: (matching.length ? matching : lines).slice(-5),
        text: question,
      });
      return;
    }
    if (missing || limit) {
      setError(missing || limit);
      return;
    }
    const ids = chosen.map((d) => d.id);
    if (recipe && pending) {
      generate({ ...pending, ids, name: recipe.name });
      return;
    }
    const text = question.trim();
    if (!text) return;
    // Never include a previous chat, answer or personal note in an outgoing
    // request. A follow-up can reuse the previous question on the same scope.
    const same =
      previous &&
      previous.documents.length === ids.length &&
      previous.documents.every((d) => ids.includes(d.id));
    const prior =
      same &&
      !previous.job.privateNotes &&
      !previous.job.recipe &&
      validSnapshot(previous.documents, docs)
        ? previous.job.name
        : "";
    const broad =
      selection.kind !== "all" ||
      !!prior ||
      /\b(summarize|summary|recap|trends|across|compare|all meetings|every meeting)\b/i.test(
        text,
      );
    const instruction = prior
      ? "Earlier question: " +
        prior.slice(0, 400) +
        "\nCurrent question: " +
        text
      : text;
    generate({
      name: text,
      input: instruction,
      privateNotes,
      recipe: !privateNotes && broad ? "scoped_question" : undefined,
      ids,
    });
  }

  const header = fullPage || thread.answers.length > 0 || available.length > 0;
  return (
    <section
      className={"ws-ask rc-stack" + (fullPage ? " rc-full-chat" : "")}
      aria-label={
        documentId
          ? "Ask this meeting"
          : t(meetings ? "workspace.ask.title" : "workspace.ask.titleAll")
      }
    >
      {fullPage && (
        <header>
          <p className="ws-eyebrow">
            {meetingI18n.t("workspace.personal.privateOnThisDevice")}
          </p>
          <h1>{meetingI18n.t("workspace.personal.chat")}</h1>
        </header>
      )}
      {quickRecipes && documentId && !isLive && (
        <QuickRecipes
          documentId={documentId}
          busy={busy || sources.loading}
          run={generate}
        />
      )}
      {header && !initialRecipe && (
        <div className="rc-row">
          <LockKeyhole size={14} aria-hidden="true" />
          <select
            aria-label={meetingI18n.t("workspace.personal.privateChats")}
            value={thread.id}
            disabled={busy}
            onChange={(e) =>
              changeThread(
                available.find((a) => a.id === e.target.value) ??
                  makeThread(context),
              )
            }
          >
            {!thread.answers.length && (
              <option value={thread.id}>
                {meetingI18n.t("workspace.personal.newPrivateChat")}
              </option>
            )}
            {available.map((item) => (
              <option key={item.id} value={item.id}>
                {item.answers[0].job.name.slice(0, 64)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ws-text-button"
            disabled={busy}
            onClick={() => changeThread(makeThread(context))}
          >
            {meetingI18n.t("workspace.personal.newChat")}
          </button>
          {thread.answers.length > 0 && (
            <button
              type="button"
              className="ws-text-button"
              disabled={busy}
              onClick={() => {
                purge(thread.id);
                changeThread(makeThread(context));
              }}
            >
              {meetingI18n.t("workspace.personal.deleteChat")}
            </button>
          )}
        </div>
      )}
      {thread.answers.map((answer) => {
        const stale = !validSnapshot(answer.documents, docs);
        if (stale)
          return (
            <div key={answer.id} role="status" className="ws-meta">
              {sources.loading
                ? "Checking sources…"
                : "This answer is unavailable because a meeting changed or was removed. Ask again to refresh it."}
            </div>
          );
        return (
          <article key={answer.id} className="ws-ask-result rc-card rc-stack">
            <h3>{answer.job.name}</h3>
            <details>
              <summary>
                {answer.documents.length}{" "}
                {answer.documents.length === 1 ? "meeting" : "meetings"}{" "}
                {meetingI18n.t("workspace.personal.inScope")}
              </summary>
              {answer.documents.map((d) => (
                <p key={d.id}>
                  {d.title} {meetingI18n.t("workspace.personal.revision")}{" "}
                  {d.revision}
                </p>
              ))}
            </details>
            {answer.job.privateNotes && (
              <p className="ws-meta">
                {meetingI18n.t(
                  "workspace.personal.privateAnswerIncludesYourPersonalWritingExcluded",
                )}
              </p>
            )}
            <CitedAnswer
              result={answer.result}
              onOpen={onOpen}
              copyable={!answer.job.privateNotes}
              draft={answer.draft}
              saveTo={
                documentId &&
                docs.find((d) => d.id === documentId)?.source === "meeting"
                  ? documentId
                  : undefined
              }
              onDraft={(draft) =>
                commit(
                  thread.answers.map((a) =>
                    a.id === answer.id ? { ...a, draft } : a,
                  ),
                )
              }
            />
            <div className="rc-row">
              <button
                className="ws-text-button"
                disabled={busy || isLive}
                onClick={() => generate(answer.job)}
              >
                {meetingI18n.t("workspace.personal.regenerate")}
              </button>
              <button
                className="ws-text-button"
                disabled={busy}
                onClick={() => input.current?.focus()}
              >
                {meetingI18n.t("workspace.personal.followUp")}
              </button>
              <button
                className="ws-text-button"
                disabled={busy}
                onClick={() =>
                  commit(thread.answers.filter((a) => a.id !== answer.id))
                }
              >
                {meetingI18n.t("workspace.personal.dismiss")}
              </button>
            </div>
          </article>
        );
      })}
      {live && (
        <div className="rc-card rc-stack">
          <h3>
            {meetingI18n.t("workspace.personal.liveTranscriptThrough")}{" "}
            {live.at}
          </h3>
          <p>{live.text}</p>
          {live.lines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          <p className="ws-meta">
            {live.lines.length
              ? "Matching or most recent lines."
              : "Waiting for live captions."}{" "}
            {meetingI18n.t(
              "workspace.personal.toProtectRecordingQualityRunTheFull",
            )}
          </p>
        </div>
      )}
      {status}
      {error && <p role="alert">{error}</p>}
      {retry && !busy && (
        <button
          className="ws-text-button"
          type="button"
          onClick={() => generate(retry)}
        >
          {meetingI18n.t("workspace.personal.retry")}
        </button>
      )}
      {!documentId && (fullPage || expanded || recipe) && (
        <RecipeSources
          sources={sources}
          disabled={busy}
          single={recipe?.scope === "single"}
          open={!!recipe}
        />
      )}
      {!recipe && !isLive && (documentId || fullPage || expanded) && (
        <label className="rc-row ws-meta">
          <input
            type="checkbox"
            disabled={busy}
            checked={includeNotes}
            onChange={(e) => setIncludeNotes(e.target.checked)}
          />
          {meetingI18n.t("workspace.personal.includeMyPrivateNotesInThisChat")}
        </label>
      )}
      {recipe && (
        <div className="rc-stack">
          <div className="rc-row">
            <strong>{recipe.name}</strong>
            {!initialRecipe && (
              <button
                type="button"
                className="rc-chip"
                aria-label={meetingI18n.t("workspace.personal.removeRecipe")}
                onClick={() => {
                  setRecipe(undefined);
                  setCalendar("");
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {recipe.requires === "calendar" && (
            <CalendarSources
              key={recipe.id}
              multiple={recipe.id !== "prep_next_meeting"}
              onChange={setCalendar}
            />
          )}
          {recipe.input && (
            <label htmlFor={pickerId + "-input"}>{recipe.input}</label>
          )}
          {!isLive && (missing || limit) && (
            <p className="ws-meta">{limit || missing}</p>
          )}
          <p className="ws-meta">
            {meetingI18n.t(
              "workspace.personal.englishDraftTranscriptOnlyNothingIsSent",
            )}
          </p>
        </div>
      )}
      <form
        className="ws-ask-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (index !== null) pick(index);
          else submit();
        }}
      >
        <MessageCircleQuestion size={17} aria-hidden="true" />
        <input
          ref={input}
          id={pickerId + "-input"}
          dir="auto"
          value={question}
          maxLength={500}
          disabled={busy}
          aria-label={
            documentId
              ? "Ask this meeting"
              : t(meetings ? "workspace.ask.label" : "workspace.ask.labelAll")
          }
          aria-controls={index !== null ? pickerId : undefined}
          aria-activedescendant={
            index !== null ? pickerId + "-" + index : undefined
          }
          placeholder={
            recipe
              ? recipe.input || "Optional instructions…"
              : previous
                ? "Ask a follow-up…"
                : "Ask your meetings, or type / for recipes…"
          }
          onChange={(event) => {
            const value = event.target.value;
            setQuestion(value);
            setError("");
            setPicker(
              !initialRecipe && /(?:^|\s)\/[^/]*$/.test(value) ? 0 : null,
            );
          }}
          onKeyDown={(event) => {
            if (index === null || event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setPicker(null);
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setPicker(
                (index +
                  entries.length +
                  (event.key === "ArrowDown" ? 1 : -1)) %
                  entries.length,
              );
            }
          }}
        />
        <kbd aria-hidden="true">{shortcut}</kbd>
        <button
          type="submit"
          className="ws-secondary"
          disabled={
            busy ||
            (!recipe && !question.trim()) ||
            (!isLive &&
              index === null &&
              (sources.loading || !!(recipe && (missing || limit))))
          }
        >
          {isLive
            ? "Find lines"
            : recipe
              ? "Run recipe"
              : t("workspace.ask.submit")}
        </button>
      </form>
      {index !== null && (
        <RecipePicker
          entries={entries}
          index={index}
          id={pickerId}
          pick={pick}
        />
      )}
      {!initialRecipe && (
        <div className="rc-row">
          {!documentId && !fullPage && !recipe && (
            <button
              className="ws-text-button"
              type="button"
              onClick={() => setExpanded(!expanded)}
            >
              {meetingI18n.t("workspace.personal.sources")} {chosen.length}
            </button>
          )}
          <button
            type="button"
            className="ws-text-button"
            disabled={busy}
            onClick={() => setBrowse("browse")}
          >
            <BookOpen size={14} />
            {documentId ? "Browse all" : "Browse recipes"}
          </button>
          {meetings && !documentId && (
            <button
              type="button"
              className="ws-text-button ws-ask-recap"
              disabled={busy || sources.loading}
              onClick={() =>
                generate({
                  name: t("workspace.recipes.weekly"),
                  recipe: "weekly_recap",
                  ids: [],
                  input: "",
                })
              }
            >
              <CalendarRange size={14} aria-hidden="true" />
              {t("workspace.recipes.weekly")}
            </button>
          )}
        </div>
      )}
      {browse && (
        <dialog
          className="rc-dialog"
          ref={dialog}
          onClose={() => setBrowse(undefined)}
          aria-label={meetingI18n.t("workspace.personal.browseRecipes")}
        >
          <button
            className="ws-text-button"
            onClick={() => setBrowse(undefined)}
          >
            <X size={16} />
            {meetingI18n.t("workspace.personal.backToChat")}
          </button>
          <Suspense
            fallback={
              <p>{meetingI18n.t("workspace.personal.openingRecipes")}</p>
            }
          >
            <Browse
              onOpen={onOpen}
              onSetupEngine={onSetupEngine}
              onChoose={choose}
              startCreating={browse === "create"}
            />
          </Suspense>
        </dialog>
      )}
    </section>
  );
}
