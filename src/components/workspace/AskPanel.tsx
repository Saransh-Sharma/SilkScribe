import { Scenery } from "../field/Scenery";
import { RecipeShortlist } from "./RecipeShortlist";
import meetingI18n from "i18next";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  lazy,
  Suspense,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUpLeft,
  CalendarRange,
  Plus,
  Trash2,
  MessageCircleQuestion,
  BookOpen,
  X,
  LockKeyhole,
  Library,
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
  validAnswer,
  snapshot,
  filterSources,
  liveExcerpts,
  type Answer,
  type Job,
  type Recipe,
  type Thread,
} from "./recipeLibrary";
import "./recipes.css";
import "./questionBar.css";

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

function ScopeDetails({ documents }: Pick<Answer, "documents">) {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const pages = Math.ceil(documents.length / 50);
  const { t } = useTranslation();
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {documents.length} {documents.length === 1 ? "meeting" : "meetings"}{" "}
        {t("workspace.personal.inScope")}
      </summary>
      {open &&
        documents.slice(page * 50, (page + 1) * 50).map((d) => (
          <p key={d.id}>
            {d.title} {t("workspace.personal.revision")} {d.revision}
          </p>
        ))}
      {open && pages > 1 && (
        <div className="rc-row">
          <button
            className="ws-text-button"
            type="button"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            {t("workspace.recipes.previousSources", {
              defaultValue: "Previous meetings",
            })}
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button
            className="ws-text-button"
            type="button"
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
          >
            {t("workspace.recipes.nextSources", {
              defaultValue: "Next meetings",
            })}
          </button>
        </div>
      )}
    </details>
  );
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
  const isLive = livePreview !== undefined;
  const context = documentId ?? "library";
  const { threads, update, purge } = useChats();
  const available = isLive
    ? []
    : threads.filter((item) => item.context === context);
  const [thread, setThread] = useState<Thread>(
    () => (!initialRecipe && available[0]) || makeThread(context),
  );
  const [question, setQuestion] = useState(() =>
    initialRecipe || isLive ? "" : (composerDrafts.get(context) ?? ""),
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
    answer?: Answer["result"];
    reason?: string;
  }>();
  const [expanded, setExpanded] = useState(false);
  const sourceToggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Opening the scope picker can move the question below the fold.
    if (expanded) {
      sourceToggle.current
        ?.closest("section")
        ?.querySelector<HTMLSelectElement>(".rc-sources select")
        ?.focus();
    }
  }, [expanded]);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const freshAnswer = useRef("");
  // Grow only the composer, without observing or reflowing the thread.
  useEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    if (question) box.style.height = Math.min(box.scrollHeight, 128) + "px";
  }, [question]);
  const pickerId = useId();
  const [includeNotes, setIncludeNotes] = useState(false);
  const privateNotes = includeNotes && !recipe && !isLive;
  const sources = useSources(documentId, privateNotes, isLive);
  const { docs, chosen, selection, setSelection } = sources;
  const { run, status, busy, cancel } = useGeneration(onSetupEngine);
  const privateJob = useRef<Set<string>>();
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const staleAnswers = useMemo(
    () =>
      new Set(
        thread.answers.filter((a) => !validAnswer(a, byId)).map((a) => a.id),
      ),
    [thread.answers, byId],
  );
  const used = useLibrary((s) => s.used);
  const slash = question.match(/(?:^|\s)\/([^/]*)$/);
  const entries = usePicker(picker === null ? null : (slash?.[1] ?? ""));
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
    if (!initialRecipe && !isLive) composerDrafts.set(context, question);
  }, [context, question, initialRecipe, isLive]);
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
    const invalidatePrivate = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (!busy || !privateJob.current?.has(id)) return;
      cancel();
      setError(
        "Your private writing changed. Ask again to use the latest notes.",
      );
    };
    document.addEventListener("silkscribe:clear-evidence", discard);
    document.addEventListener("silkscribe:private-edited", invalidatePrivate);
    return () => {
      document.removeEventListener("silkscribe:clear-evidence", discard);
      document.removeEventListener(
        "silkscribe:private-edited",
        invalidatePrivate,
      );
    };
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
    // A late worker result or editor callback must not revive a deleted
    // answer or overwrite a newer draft in the same thread.
    if (thread.answers.length && !useChats.getState().threads.includes(thread))
      return;
    const next = { ...thread, answers };
    setThread(next);
    if (answers.length) update(next);
    else purge(next.id);
  }
  function choose(next: Recipe) {
    setRetry(undefined);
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
  // A saved question or a failed job is never permission to read personal
  // writing. Check the live consent and source selection on every invocation.
  const selectedIds = new Set(chosen.map((doc) => doc.id));
  const permitted = (job: Job) =>
    !job.privateNotes ||
    (privateNotes && job.ids.every((id) => selectedIds.has(id)));
  function generate(job: Job) {
    if (busy || !permitted(job)) return;
    const requested = new Set(job.ids);
    privateJob.current = job.privateNotes ? requested : undefined;
    if (!requested.size) {
      setError(
        t(
          job.recipe === "weekly_recap"
            ? "workspace.recipes.errors.empty"
            : "workspace.recipes.errors.emptyMeeting",
        ),
      );
      setRetry(undefined);
      return;
    }
    const inputs = docs.filter((d) => requested.has(d.id));
    if (inputs.length !== requested.size) {
      setError(
        "A selected meeting is unavailable. Refresh the sources and try again.",
      );
      return;
    }
    let before = inputs.map(snapshot);
    setError("");
    setRetry(job);
    void run(
      job,
      async (result, active) => {
        if (!result.answer || !result.sources.length) {
          setError(t("workspace.ask.nothingFound"));
          return;
        }
        const current = await loadMeetings();
        if (!active()) return;
        sources.setDocs(current);
        useChats.getState().reconcile(current);
        if (!validSnapshot(before, current, job.privateNotes)) {
          setRetry(undefined);
          setError(
            "The source material changed. Run this again with the current transcript.",
          );
          return;
        }
        if (result.sources.some((s) => !requested.has(s.document_id))) {
          setError("The answer cited a meeting outside your selection.");
          return;
        }
        const byId = new Map(current.map((d) => [d.id, d]));
        if (
          result.sources.some(
            (source) =>
              !byId.has(source.document_id) ||
              (!job.privateNotes && source.start === null),
          )
        ) {
          setError(
            "A cited passage is unavailable. Refresh the sources and try again.",
          );
          return;
        }
        const citations = result.sources.map((s) => ({
          ...s,
          title: byId.get(s.document_id)?.title ?? s.title,
        }));
        const answer = {
          id: crypto.randomUUID(),
          job,
          result: { ...result, sources: citations },
          documents: before,
          time: Date.now(),
        };
        freshAnswer.current = answer.id;
        commit([...thread.answers, answer]);
        setRetry(undefined);
        if (recipe) used(recipe.id);
        if (!initialRecipe) setRecipe(undefined);
        setQuestion("");
        setCalendar("");
      },
      undefined,
      async () => {
        // A private edit may still be in the debounced save queue at submit.
        // Bind this request to the committed notebook revision after its flush.
        const current = await loadMeetings();
        if (!validSnapshot(before, current))
          throw new Error("The meeting changed. Ask again.");
        before = current.filter((doc) => requested.has(doc.id)).map(snapshot);
      },
    );
  }

  async function checkDraft(answer: Answer) {
    const current = await loadMeetings();
    useChats.getState().reconcile(current);
    return useChats.getState().threads.some((t) => t.answers.includes(answer));
  }

  function submit() {
    if (isLive) {
      const text = question.trim();
      if (!text || !documentId || busy) return;
      // Live questions and answers never enter saved threads or composer drafts.
      const snapshot = {
        at: new Date().toLocaleTimeString(),
        lines: liveExcerpts(livePreview, text),
        text,
      };
      setLive(snapshot);
      setError("");
      if (!snapshot.lines.length) return;
      const fallback = (reason: string) => {
        setLive({
          ...snapshot,
          reason:
            reason === "ask:no-engine"
              ? "Install the smaller local notes model for live answers."
              : reason === "ask:headroom"
                ? "Keeping memory available for recording."
                : reason === "uncited"
                  ? "No supported answer yet."
                  : "Live answers are unavailable right now.",
        });
      };
      void run(
        { recipe: "live_question", ids: [documentId], input: text, name: text },
        (result) => {
          if (
            !result.answer.trim() ||
            !result.sources.length ||
            result.sources.some(
              (s) => s.document_id !== documentId || s.start === null,
            )
          ) {
            fallback("uncited");
            return;
          }
          setLive({ ...snapshot, answer: result });
          setQuestion("");
        },
        fallback,
      );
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
    const selected = new Set(ids);
    const same =
      previous &&
      previous.documents.length === ids.length &&
      previous.documents.every((d) => selected.has(d.id));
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

  // Keep the same input mounted as a suggestion gives way to typed text.
  // A recap uses the entire week, so never offer it over a scoped question.
  const compact = !fullPage && !initialRecipe && !isLive;
  const idle = compact && !recipe && !question && !busy;
  const showRecap =
    idle &&
    meetings &&
    !documentId &&
    !expanded &&
    !includeNotes &&
    selection.kind === "all" &&
    !previous;
  const sourceLabel = t("workspace.personal.sources") + " " + chosen.length;
  const browseLabel = documentId
    ? "Browse all"
    : t("workspace.personal.browseRecipes");
  const browseButton = (
    <button
      type="button"
      className={
        compact ? "ss-question-tool ss-question-browse" : "ws-text-button"
      }
      aria-haspopup="dialog"
      aria-label={browseLabel}
      title={t("workspace.personal.browseRecipes") + " (/)"}
      disabled={busy}
      onClick={() => setBrowse("browse")}
    >
      <BookOpen size={16} aria-hidden="true" />
      <span>{browseLabel}</span>
    </button>
  );
  const recapButton = meetings && !documentId && (
    <button
      type="button"
      className="ws-text-button ws-ask-recap"
      disabled={busy || sources.loading}
      title={t("workspace.recipes.weekly")}
      aria-label={t("workspace.recipes.weekly")}
      onClick={() =>
        generate({
          name: t("workspace.recipes.weekly"),
          recipe: "weekly_recap",
          ids: filterSources(docs, {
            ...emptySelection,
            kind: "week",
          }).map((d) => d.id),
          input: "",
        })
      }
    >
      <CalendarRange size={15} aria-hidden="true" />
      <span>{t("workspace.recipes.weekly")}</span>
    </button>
  );

  const header = fullPage || thread.answers.length > 0 || available.length > 0;
  return (
    <section
      className={"ws-ask rc-stack" + (fullPage ? " rc-full-chat" : "")}
      data-compact-ask={compact || undefined}
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          compact &&
          expanded &&
          !recipe &&
          !browse &&
          !event.nativeEvent.isComposing &&
          !event.defaultPrevented
        ) {
          event.preventDefault();
          event.stopPropagation();
          setExpanded(false);
          sourceToggle.current?.focus();
        }
      }}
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
          <h1 className="fn-illustrated">
            {meetingI18n.t("workspace.personal.chat")}
            <Scenery scene={4} />
          </h1>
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
        <div className="rc-row ss-thread-tools">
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
                {validAnswer(item.answers[0], byId)
                  ? item.answers[0].job.name.slice(0, 64)
                  : "Checking sources…"}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ws-text-button"
            disabled={busy}
            onClick={() => {
              changeThread(makeThread(context));
              input.current?.focus();
            }}
          >
            <Plus size={15} aria-hidden="true" />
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
              <Trash2 size={14} aria-hidden="true" />
              {meetingI18n.t("workspace.personal.deleteChat")}
            </button>
          )}
        </div>
      )}
      {quickRecipes && documentId && !recipe && !isLive && !busy && (
        <RecipeShortlist choose={choose} />
      )}
      {thread.answers.map((answer) => {
        const stale = staleAnswers.has(answer.id);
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
            <ScopeDetails documents={answer.documents} />
            {answer.job.privateNotes && (
              <p className="ws-meta">
                {meetingI18n.t(
                  "workspace.personal.privateAnswerIncludesYourPersonalWritingExcluded",
                )}
              </p>
            )}
            <CitedAnswer
              documents={answer.documents}
              email={
                answer.job.recipe === "follow_up_email" &&
                !answer.job.privateNotes
              }
              animate={freshAnswer.current === answer.id}
              result={answer.result}
              onOpen={onOpen}
              copyable={!answer.job.privateNotes}
              checkDraft={() => checkDraft(answer)}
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
                title={
                  permitted(answer.job) ? undefined : t("desktop.privateScope")
                }
                disabled={busy || isLive || !permitted(answer.job)}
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
          {live.answer ? (
            <CitedAnswer
              result={live.answer}
              onOpen={(id, start) => {
                const line = document.querySelector<HTMLElement>(
                  '[data-live-start="' + start + '"]',
                );
                if (line) {
                  line.scrollIntoView({ block: "center" });
                  line.focus({ preventScroll: true });
                } else onOpen(id, start);
              }}
            />
          ) : (
            <>
              {live.lines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
              <p className="ws-meta">
                {live.reason}{" "}
                {live.lines.length
                  ? "Matching or most recent lines."
                  : "Waiting for live captions."}
              </p>
            </>
          )}
          <p className="ws-meta">
            {t("workspace.ask.livePrivate", {
              defaultValue:
                "Based on provisional captions. Live questions and answers aren’t saved.",
            })}
          </p>
        </div>
      )}
      {status}
      {error && <p role="alert">{error}</p>}
      {retry && !busy && permitted(retry) && (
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
          open={expanded || !!recipe}
        />
      )}
      {!recipe &&
        !isLive &&
        (documentId || fullPage || expanded || includeNotes) && (
          <label className="rc-row ws-meta ss-private-choice">
            <input
              type="checkbox"
              disabled={busy}
              checked={includeNotes}
              onChange={(e) => {
                setRetry(undefined);
                setIncludeNotes(e.target.checked);
                if (
                  !e.target.checked &&
                  !expanded &&
                  !documentId &&
                  !fullPage
                ) {
                  sourceToggle.current?.focus();
                }
              }}
            />
            {meetingI18n.t(
              "workspace.personal.includeMyPrivateNotesInThisChat",
            )}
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
        data-suggestion={idle && !showRecap ? "recipes" : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (index !== null) pick(index);
          else submit();
        }}
      >
        {compact && !documentId && !recipe ? (
          <button
            type="button"
            ref={sourceToggle}
            className="ss-question-tool ss-question-sources"
            title={sourceLabel}
            aria-label={sourceLabel}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <Library size={16} aria-hidden="true" />
            <span>{chosen.length}</span>
          </button>
        ) : (
          <MessageCircleQuestion size={17} aria-hidden="true" />
        )}
        <textarea
          rows={1}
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
            isLive
              ? "Ask about the live captions…"
              : recipe
                ? recipe.input || "Optional instructions…"
                : previous
                  ? "Ask a follow-up…"
                  : compact
                    ? documentId
                      ? "Ask this meeting…"
                      : t(
                          meetings
                            ? "workspace.ask.title"
                            : "workspace.ask.titleAll",
                        ) + "…"
                    : documentId
                      ? "Ask this meeting, or type / for recipes…"
                      : "Ask your meetings, or type / for recipes…"
          }
          onChange={(event) => {
            const value = event.target.value;
            setQuestion(value);
            setError("");
            setPicker(
              !isLive && !initialRecipe && /(?:^|\s)\/[^/]*$/.test(value)
                ? 0
                : null,
            );
          }}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return;
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (index !== null) pick(index);
              else
                event.currentTarget.form
                  ?.querySelector<HTMLButtonElement>("button[type=submit]")
                  ?.click();
              return;
            }
            if (index === null) return;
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
        {(!compact || (idle && !documentId)) && (
          <kbd aria-hidden="true">{shortcut}</kbd>
        )}
        {compact && browseButton}
        {showRecap && recapButton}
        {!idle && (
          <button
            type="submit"
            className="ws-secondary ss-submit"
            disabled={
              busy ||
              (!recipe && !question.trim()) ||
              (!isLive &&
                index === null &&
                (sources.loading || !!(recipe && (missing || limit))))
            }
          >
            {isLive
              ? "Ask live"
              : recipe
                ? "Run recipe"
                : t("workspace.ask.submit")}
          </button>
        )}
      </form>
      {index !== null && (
        <RecipePicker
          entries={entries}
          index={index}
          id={pickerId}
          pick={pick}
        />
      )}
      {fullPage && !initialRecipe && !isLive && (
        <div className="rc-row">
          {browseButton}
          {recapButton}
        </div>
      )}
      {fullPage &&
        !previous &&
        !recipe &&
        !busy &&
        !question &&
        !error &&
        !sources.error &&
        !sources.loading &&
        (chosen.length ? (
          <div className="ss-ask-prompts">
            <h2>{t("workspace.collection.startQuestion", "Try a question")}</h2>
            {[
              t(
                "workspace.collection.decisions",
                "What decisions did we make?",
              ),
              t(
                "workspace.collection.owners",
                "Who agreed to do what, and by when?",
              ),
              t(
                "workspace.collection.unresolved",
                "Which questions are still open?",
              ),
            ].map((prompt) => (
              <button
                type="button"
                key={prompt}
                onClick={() => {
                  setQuestion(prompt);
                  input.current?.focus();
                }}
              >
                {prompt}
                <ArrowUpLeft size={16} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : (
          <p className="ss-ask-empty" role="status">
            {t(
              "workspace.collection.noSources",
              "Choose a meeting with a transcript above, or import a recording to get started.",
            )}
          </p>
        ))}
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
