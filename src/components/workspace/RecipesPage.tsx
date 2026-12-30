import { Scenery } from "../field/Scenery";
import meetingI18n from "i18next";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  Grid2X2,
  List,
  MessageCircle,
  Plus,
  Search,
  Sparkles,
  Star,
  WandSparkles,
} from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "sonner";
import { AskPanel, type ChatActions } from "./AskPanel";
import { CitedAnswer } from "./CitedAnswer";
import { useGeneration } from "./Generation";
import { RecipeSources, useSources, loadMeetings } from "./RecipeSources";
import {
  recipes,
  type Recipe,
  stages,
  type Stage,
  matches,
  useLibrary,
  editedRecipe,
  validation,
  personalCopy,
  recipeRequest,
  snapshot,
  validSnapshot,
} from "./recipeLibrary";
import type { AskAnswer } from "@/bindings";
import "./recipes.css";

type Props = ChatActions & {
  onChoose?: (recipe: Recipe) => void;
  startCreating?: boolean;
};
const blank: Recipe = {
  id: "",
  name: "",
  creator: "Me",
  aliases: "",
  version: 0,
  audience: "Me",
  input: "",
  prompt: "",
  description: "",
  stages: ["A"],
  featured: false,
  example: "",
  requires: "transcript",
  scope: "single",
};
const icons = { A: BookOpen, B: CalendarDays, D: MessageCircle, X: Sparkles };
const badge = (recipe: Recipe) =>
  recipe.scope === "single" ? "One meeting" : "Across meetings";
const sorted = (arr: Recipe[]) =>
  [...arr].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));
const empty = () => ({ ...blank, id: crypto.randomUUID() });
const stageKeys = Object.keys(stages) as Stage[];

function Editor({
  original,
  save,
  close,
  onOpen,
  onSetupEngine,
}: ChatActions & {
  original: Recipe;
  save: (r: Recipe) => void;
  close: () => void;
}) {
  const { saved } = useLibrary();
  const previous = saved.find((r) => r.id === original.id);
  const [name, setName] = useState(original.name);
  const [prompt, setPrompt] = useState(original.prompt);
  const [audience, setAudience] = useState(original.audience);
  const [scope, setScope] = useState(original.scope);
  const [confirm, setConfirm] = useState(false);
  const [fictional, setFictional] = useState(true);
  const [testInput, setTestInput] = useState("");
  const [preview, setPreview] = useState<{ key: string; answer: AskAnswer }>();
  const sources = useSources();
  const { run, busy, status, cancel } = useGeneration(onSetupEngine);
  useEffect(() => {
    const clear = (event: Event) => {
      if (
        fictional ||
        !sources.chosen.some(
          (d) => d.id === (event as CustomEvent<string>).detail,
        )
      )
        return;
      cancel();
      setPreview(undefined);
    };
    document.addEventListener("silkscribe:clear-evidence", clear);
    return () =>
      document.removeEventListener("silkscribe:clear-evidence", clear);
  });
  const next = editedRecipe(original, name, prompt, audience, scope);
  const problem = validation(saved, next);
  const ids = fictional ? [] : sources.chosen.map((d) => d.id);
  const test = recipeRequest(next, testInput, "");
  const key = JSON.stringify([
    test.input,
    scope,
    fictional,
    fictional
      ? []
      : sources.chosen.map((d) => [
          d.id,
          d.title,
          d.revision,
          d.attempt_id,
          d.meeting_date,
        ]),
  ]);
  const testIssue =
    problem ||
    (test.input.length > 1000
      ? "Shorten the instructions and inputs to 1,000 characters."
      : "") ||
    (original.input && !testInput.trim() ? original.input : "") ||
    (!fictional &&
    (!ids.length ||
      ids.length > 100 ||
      (scope === "single" && ids.length !== 1))
      ? "Choose " +
        (scope === "single"
          ? "one transcript."
          : "between one and 100 transcripts.")
      : "");
  const runTest = () => {
    const before = sources.chosen.map(snapshot);
    setPreview(undefined);
    void run(
      { ...test, name, recipe: fictional ? "fictional_test" : "custom", ids },
      async (answer, active) => {
        if (!fictional) {
          const current = await loadMeetings();
          if (!active()) return;
          if (
            !validSnapshot(before, current) ||
            answer.sources.some(
              (s) => !ids.includes(s.document_id) || s.start === null,
            )
          ) {
            throw new Error(
              "The selected evidence changed. Review the sources and test again.",
            );
          }
        }
        setPreview({ key, answer });
      },
    );
  };
  return (
    <section className="rc-stack">
      <div className="rc-row">
        <button type="button" className="ws-text-button" onClick={close}>
          <ArrowLeft size={16} />
          {meetingI18n.t("workspace.personal.cancel")}
        </button>
        <span className="rc-spacer" />
        <button
          type="button"
          className="ws-primary"
          disabled={!!problem || busy}
          onClick={() => (previous ? setConfirm(true) : save(next))}
        >
          {meetingI18n.t("workspace.personal.saveRecipe")}
        </button>
      </div>
      <h1>
        {previous
          ? "Edit recipe"
          : original.parent
            ? "Remix recipe"
            : "Create recipe"}
      </h1>
      <div className="rc-editor">
        <fieldset className="rc-stack" disabled={busy || confirm}>
          <label>
            {meetingI18n.t("workspace.personal.name")}
            <input
              className="rc-fill"
              maxLength={90}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={meetingI18n.t(
                "workspace.personal.eGReviewLaunchRisks",
              )}
            />
          </label>
          <label>
            {meetingI18n.t("workspace.personal.scope")}
            <select
              className="rc-fill"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="single">
                {meetingI18n.t("workspace.personal.oneMeeting")}
              </option>
              <option value="multiple">
                {meetingI18n.t("workspace.personal.acrossMeetings")}
              </option>
            </select>
          </label>
          <label>
            {meetingI18n.t("workspace.personal.audience")}
            <input
              className="rc-fill"
              maxLength={100}
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
            />
          </label>
          <label>
            {meetingI18n.t("workspace.personal.instructions")}
            <textarea
              rows={10}
              className="rc-fill"
              maxLength={1000}
              placeholder={meetingI18n.t(
                "workspace.personal.describeWhatTheDraftShouldContainHow",
              )}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </label>
          <p className="ws-meta">
            {prompt.length}{" "}
            {meetingI18n.t("workspace.personal.1000EnglishOnlyLocalDrafts")}
          </p>
          {problem && <p role="status">{problem}</p>}
        </fieldset>
        <section className="rc-card rc-stack">
          <h2>{meetingI18n.t("workspace.personal.testYourRecipe")}</h2>
          <fieldset className="rc-stack" disabled={busy}>
            <label>
              {meetingI18n.t("workspace.personal.previewSource")}
              <select
                className="rc-fill"
                value={fictional ? "sample" : "local"}
                onChange={(e) => {
                  setFictional(e.target.value === "sample");
                  sources.setSelection({
                    ...sources.selection,
                    kind: "selected",
                    ids: [],
                  });
                }}
              >
                <option value="sample">
                  {meetingI18n.t("workspace.personal.fictionalPilotReview")}
                </option>
                <option value="local">
                  {meetingI18n.t("workspace.personal.chooseLocalMeetings")}
                </option>
              </select>
            </label>
            {fictional ? (
              <p className="rc-example">
                {meetingI18n.t(
                  "workspace.personal.ashaApprovedFridaySPilotSamWill",
                )}
              </p>
            ) : (
              <RecipeSources
                sources={sources}
                open
                single={scope === "single"}
              />
            )}
            {original.input && (
              <label>
                {original.input}
                <input
                  className="rc-fill"
                  value={testInput}
                  onChange={(e) => setTestInput(e.target.value)}
                  maxLength={500}
                />
              </label>
            )}
            <button
              type="button"
              disabled={!!testIssue || (sources.loading && !fictional)}
              onClick={runTest}
              className="ws-secondary"
            >
              <WandSparkles size={15} />
              {preview ? "Regenerate" : "Test"}
            </button>
            {testIssue && !problem && <p className="ws-meta">{testIssue}</p>}
          </fieldset>
          {status}
          {preview &&
            (preview.key === key ? (
              <CitedAnswer
                result={preview.answer}
                sample={fictional}
                onOpen={onOpen}
              />
            ) : (
              <p className="ws-meta">
                {meetingI18n.t(
                  "workspace.personal.theInstructionsOrSourcesChangedRegenerateTo",
                )}
              </p>
            ))}
        </section>
      </div>
      {confirm && previous && (
        <section className="rc-card rc-stack">
          <h2>{meetingI18n.t("workspace.personal.reviewTheNewVersion")}</h2>
          <div className="rc-editor">
            {[previous, next].map((item) => (
              <div key={item.version}>
                <h3>
                  {item.name} {meetingI18n.t("workspace.personal.v")}
                  {item.version}
                </h3>
                <p>
                  {badge(item)} · {item.audience}
                </p>
                <p className="rc-instructions">{item.prompt}</p>
              </div>
            ))}
          </div>
          <div className="rc-row">
            <button className="ws-primary" onClick={() => save(next)}>
              {meetingI18n.t("workspace.personal.replaceSavedVersion")}
            </button>
            <button className="ws-secondary" onClick={() => setConfirm(false)}>
              {meetingI18n.t("workspace.personal.keepEditing")}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}

export function RecipesPage({
  onOpen,
  onSetupEngine,
  onChoose,
  startCreating = false,
}: Props) {
  const library = useLibrary();
  const { list, saved, put, setList, remove, recent } = library;
  const [recentOnly, setRecentOnly] = useState(false);
  const [mine, setMine] = useState(false);
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<Stage>();
  const [detail, setDetail] = useState<Recipe>();
  const [editor, setEditor] = useState<Recipe | undefined>(() =>
    startCreating ? empty() : undefined,
  );
  const [trying, setTrying] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [undo, setUndo] = useState<Recipe>();
  const page = useRef<HTMLElement>(null);
  const scroll = useRef(0);
  const returnTile = useRef<number>();
  const search = useRef<HTMLInputElement>(null);
  const recentRecipes = recent.flatMap((id) => {
    const recipe =
      saved.find((r) => r.id === id) ?? recipes.find((r) => r.id === id);
    return recipe ? [recipe] : [];
  });
  function container() {
    return page.current?.closest("dialog, .ws-main");
  }
  function show(r: Recipe, tile: HTMLButtonElement) {
    // The same recipe can appear in Featured and a collection.
    // Restore the exact occurrence without holding a detached DOM subtree.
    returnTile.current = Array.from(
      page.current?.querySelectorAll(".rc-tile") ?? [],
    ).indexOf(tile);
    scroll.current = container()?.scrollTop ?? 0;
    setDetail(r);
  }
  function clear() {
    setStage(undefined);
    setQuery("");
    setFavorite(false);
    setRecentOnly(false);
  }
  useLayoutEffect(() => {
    const element = container();
    if (element) element.scrollTop = detail || editor ? 0 : scroll.current;
    if (editor) {
      page.current
        ?.querySelector<HTMLInputElement>(".rc-editor input")
        ?.focus({ preventScroll: true });
    } else if (detail) {
      page.current
        ?.querySelector<HTMLButtonElement>(".rc-detail > .rc-row button")
        ?.focus({ preventScroll: true });
    } else if (returnTile.current !== undefined) {
      const tile =
        page.current?.querySelectorAll<HTMLButtonElement>(".rc-tile")[
          returnTile.current
        ];
      (tile ?? search.current)?.focus({ preventScroll: true });
      returnTile.current = undefined;
    }
  }, [editor, detail?.id]);
  const shown = (
    mine ? sorted(saved) : recentOnly ? recentRecipes : recipes
  ).filter(
    (r) =>
      matches(r, query) &&
      (!mine || !favorite || r.favorite) &&
      (!stage || r.stages.includes(stage)),
  );
  function cards(items: Recipe[]) {
    return (
      <div className={list ? "rc-list" : "rc-grid"}>
        {items.map((r) => {
          const Icon = icons[r.stages[0] as Stage] ?? BookOpen;
          return (
            <button
              key={r.id}
              type="button"
              className="rc-tile"
              onClick={(event) => show(r, event.currentTarget)}
            >
              <span className={"rc-icon rc-" + r.stages[0]}>
                <Icon size={17} />
              </span>
              <span className="rc-stack">
                <strong>
                  {r.favorite && <Star size={13} fill="currentColor" />}{" "}
                  {r.name}
                </strong>
                <span className="rc-description">{r.description}</span>
                <small>
                  {r.creator} · {badge(r)}
                </small>
              </span>
              <ArrowUpRight className="rc-arrow" size={15} />
            </button>
          );
        })}
      </div>
    );
  }
  const item = saved.find((r) => r.id === detail?.id) ?? detail;
  const personal = item?.creator === "Me";
  const added = saved.find(
    (r) =>
      r.parent === item?.id &&
      r.aliases === item?.aliases &&
      !r.aliases.startsWith("Remix of "),
  );
  function save(r: Recipe) {
    const existing = saved.find((item) => item.id === r.id);
    put(r);
    setEditor(undefined);
    setDetail(r);
    setMine(true);
    scroll.current = 0;
    returnTile.current = 0;
    clear();
    setTrying(false);
    setUndo(existing);
    if (onChoose && startCreating) onChoose(r);
  }
  function duplicate(r: Recipe) {
    const name = r.name + " copy";
    setEditor({
      ...personalCopy(r, name),
      aliases: "Remix of " + r.name,
      version: 0,
    });
  }
  const back = () => {
    setDetail(undefined);
    setTrying(false);
  };
  return (
    <section ref={page} className="rc-page rc-stack">
      {undo && (
        <div role="status" className="rc-row rc-card">
          {meetingI18n.t("workspace.personal.savedLibraryUpdated")}
          <button
            className="ws-text-button"
            onClick={() => {
              put(undo);
              setUndo(undefined);
              setDetail(undo);
            }}
          >
            {meetingI18n.t("workspace.personal.undo")}
          </button>
          <button className="ws-text-button" onClick={() => setUndo(undefined)}>
            {meetingI18n.t("workspace.personal.dismiss")}
          </button>
        </div>
      )}
      {editor ? (
        <Editor
          original={editor}
          save={save}
          close={() => setEditor(undefined)}
          onOpen={onOpen}
          onSetupEngine={onSetupEngine}
        />
      ) : item ? (
        <section className="rc-detail rc-stack">
          <div className="rc-row">
            <button type="button" className="ws-text-button" onClick={back}>
              <ArrowLeft size={16} />
              {meetingI18n.t("workspace.personal.backToRecipes")}
            </button>
            <span className="rc-spacer" />
            {personal && (
              <button
                type="button"
                aria-pressed={!!item.favorite}
                className="rc-chip"
                onClick={() => put({ ...item, favorite: !item.favorite })}
              >
                <Star
                  size={15}
                  fill={item.favorite ? "currentColor" : "none"}
                />
                {meetingI18n.t("workspace.personal.favorite")}
              </button>
            )}
          </div>
          <p className="ws-eyebrow">
            {item.creator} {meetingI18n.t("workspace.personal.v")}
            {item.version} · {badge(item)}
          </p>
          <h1>{item.name}</h1>
          <p>{item.description}</p>
          <div className="rc-row">
            <button
              className="ws-primary"
              onClick={() => (onChoose ? onChoose(item) : setTrying(true))}
            >
              {onChoose ? "Use in chat" : "Try"}
            </button>
            {!personal ? (
              <button
                className="ws-secondary"
                onClick={() =>
                  added ? setDetail(added) : save(personalCopy(item))
                }
              >
                {added ? (
                  <>
                    <Check size={15} />
                    {meetingI18n.t("workspace.personal.openSavedRecipe")}
                  </>
                ) : (
                  <>
                    <Plus size={15} />
                    {meetingI18n.t("workspace.personal.addToMyRecipes")}
                  </>
                )}
              </button>
            ) : (
              <button className="ws-secondary" onClick={() => setEditor(item)}>
                {meetingI18n.t("workspace.personal.edit")}
              </button>
            )}
            <button className="ws-secondary" onClick={() => duplicate(item)}>
              {personal ? "Duplicate" : "Remix"}
            </button>
            {personal && (
              <button
                className="ws-text-button"
                onClick={() => {
                  setUndo(item);
                  remove(item.id);
                  back();
                }}
              >
                {item.parent ? "Remove" : "Delete"}
              </button>
            )}
          </div>
          <div className="rc-card rc-stack">
            <p>
              <strong>{meetingI18n.t("workspace.personal.sources2")}</strong> ·{" "}
              {item.requires === "calendar"
                ? "Selected events and transcripts"
                : item.requires === "folder"
                  ? "One folder"
                  : item.requires === "earlier"
                    ? "Earlier meetings"
                    : "Selected meeting transcripts"}
            </p>
            <p>
              <strong>{meetingI18n.t("workspace.personal.when")}</strong> ·{" "}
              {item.stages.map((k) => stages[k as Stage]).join(" · ")}
            </p>
            <p>
              <strong>{meetingI18n.t("workspace.personal.audience")}</strong> ·{" "}
              {item.audience}
            </p>
            {item.example && (
              <p className="rc-example">
                {meetingI18n.t("workspace.personal.example")} {item.example}
              </p>
            )}
            <details>
              <summary>
                {meetingI18n.t("workspace.personal.instructions")}
              </summary>
              <p className="rc-instructions">{item.prompt}</p>
              {item.input && <p>{item.input}</p>}
              <button
                type="button"
                className="ws-text-button"
                onClick={() =>
                  void writeText(item.prompt)
                    .then(() => toast.success("Copied instructions"))
                    .catch(() => toast.error("Could not copy instructions"))
                }
              >
                <Copy size={14} />
                {meetingI18n.t("workspace.personal.copyInstructions")}
              </button>
            </details>
          </div>
          {trying && (
            <AskPanel
              initialRecipe={item}
              focusRequest={1}
              key={item.id}
              onOpen={onOpen}
              onSetupEngine={onSetupEngine}
            />
          )}
        </section>
      ) : (
        <>
          <header className="rc-row">
            <div>
              <p className="ws-eyebrow">
                {meetingI18n.t("workspace.personal.personalLibrary")}
              </p>
              <h1 className="fn-illustrated">
                {meetingI18n.t("workspace.personal.recipes")}
                <Scenery scene={7} />
              </h1>
            </div>
            <span className="rc-spacer" />
            <button
              className="ws-primary"
              type="button"
              onClick={() => setEditor(empty())}
            >
              <Plus size={16} />
              {meetingI18n.t("workspace.personal.createRecipe")}
            </button>
          </header>
          <div className="rc-row rc-tabs">
            <button
              aria-pressed={!mine}
              onClick={() => {
                setMine(false);
                clear();
              }}
            >
              {meetingI18n.t("workspace.personal.discover")}
            </button>
            <button
              aria-pressed={mine}
              onClick={() => {
                setMine(true);
                clear();
              }}
            >
              {meetingI18n.t("workspace.personal.myRecipes")} {saved.length}
            </button>
            <span className="rc-spacer" />
            <button
              aria-label={meetingI18n.t("workspace.personal.gridView")}
              aria-pressed={!list}
              onClick={() => setList(false)}
            >
              <Grid2X2 size={16} />
            </button>
            <button
              aria-label={meetingI18n.t("workspace.personal.listView")}
              aria-pressed={list}
              onClick={() => setList(true)}
            >
              <List size={17} />
            </button>
          </div>
          <label className="rc-search">
            <Search size={16} />
            <input
              ref={search}
              type="search"
              onKeyDown={(event) => {
                if (
                  event.nativeEvent.isComposing ||
                  event.nativeEvent.keyCode === 229
                )
                  return;
                if (event.key === "Enter" && shown.length === 1) {
                  event.preventDefault();
                  page.current
                    ?.querySelector<HTMLButtonElement>(".rc-tile")
                    ?.click();
                }
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  event.stopPropagation();
                  setQuery("");
                }
              }}
              aria-label={meetingI18n.t("workspace.personal.searchRecipes")}
              placeholder={meetingI18n.t(
                "workspace.personal.searchRecipesByNameDescriptionOrCreator",
              )}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="rc-row ss-recipe-filters">
            {!mine && recentRecipes.length > 0 && (
              <button
                className="rc-chip"
                aria-pressed={recentOnly}
                onClick={() => {
                  setRecentOnly(!recentOnly);
                  setStage(undefined);
                }}
              >
                <Clock3 size={14} aria-hidden="true" />
                {meetingI18n.t(
                  "workspace.collection.recentRecipes",
                  "Recently used",
                )}
              </button>
            )}
            {!mine &&
              stageKeys.map((key) => (
                <button
                  className="rc-chip"
                  key={key}
                  aria-pressed={stage === key}
                  onClick={() => {
                    setStage(stage === key ? undefined : key);
                    setRecentOnly(false);
                  }}
                >
                  {stages[key]}
                </button>
              ))}
            {mine && (
              <button
                className="rc-chip"
                aria-pressed={favorite}
                onClick={() => setFavorite(!favorite)}
              >
                <Star size={14} />
                {meetingI18n.t("workspace.personal.favorites")}
              </button>
            )}
            {(query || stage || favorite || recentOnly) && (
              <button className="ws-text-button" onClick={clear}>
                {meetingI18n.t("workspace.personal.clearFilters")}
              </button>
            )}
          </div>
          {!shown.length ? (
            <div className="rc-card rc-stack">
              <h2>
                {mine && !saved.length
                  ? "Save a recipe to use it here."
                  : "No matching recipes"}
              </h2>
              <button
                className="ws-text-button"
                onClick={() => {
                  clear();
                  if (!saved.length) setMine(false);
                }}
              >
                {mine && !saved.length ? "Explore Discover" : "Show all"}
              </button>
            </div>
          ) : stage || query || mine || recentOnly ? (
            <>
              <h2>
                {stage
                  ? stages[stage]
                  : mine
                    ? "My recipes"
                    : recentOnly
                      ? meetingI18n.t(
                          "workspace.collection.recentRecipes",
                          "Recently used",
                        )
                      : "Search results"}{" "}
                · {shown.length}
              </h2>
              {cards(shown)}
            </>
          ) : (
            <>
              <h2>{meetingI18n.t("workspace.personal.featured")}</h2>
              {cards(shown.filter((r) => r.featured))}
              {stageKeys.map((k) => {
                const group = shown.filter((r) => r.stages.includes(k));
                return (
                  <section key={k} className="rc-stack">
                    <div className="rc-row">
                      <h2>{stages[k]}</h2>
                      <span className="rc-spacer" />
                      <button
                        className="ws-text-button"
                        onClick={() => {
                          setStage(k);
                          container()?.scrollTo(0, 0);
                        }}
                      >
                        {meetingI18n.t("workspace.personal.seeAll")}{" "}
                        {group.length}
                      </button>
                    </div>
                    {cards(group.slice(0, 3))}
                  </section>
                );
              })}
            </>
          )}
        </>
      )}
    </section>
  );
}
