import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { toast } from "sonner";
import { Pencil, X } from "lucide-react";
import {
  commands,
  type DictionaryAction,
  type DictionaryReview,
} from "@/bindings";
import { useSettingsStore } from "@/stores/settingsStore";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { SettingContainer } from "../ui/SettingContainer";
import { ToggleSwitch } from "../ui/ToggleSwitch";

const pageSize = 20;
type Draft = { key: string; spelling: string; revision: number };
type Props = { descriptionMode?: "inline" | "tooltip"; grouped?: boolean };

export function CustomWords({
  descriptionMode = "inline",
  grouped = false,
}: Props) {
  const { t } = useTranslation();
  const [view, setView] = useState<DictionaryReview>();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [word, setWord] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const revision = useRef(-1);
  const root = useRef<HTMLDivElement>(null);

  const publish = useCallback((next: DictionaryReview) => {
    if (!root.current || next.revision < revision.current) return;
    revision.current = next.revision;
    setFailed(false);
    setView(next);
    const { settings } = useSettingsStore.getState();
    if (settings) {
      useSettingsStore.setState({
        settings: { ...settings, custom_words: next.words },
      });
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const result = await commands.dictionaryReview(null, { kind: "read" });
      if (result.status === "error") throw new Error(result.error);
      publish(result.data);
    } catch {
      if (root.current) setFailed(true);
    }
  }, [publish]);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    const off = listen("dictionary-changed", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      void off.then((unlisten) => unlisten());
    };
  }, [refresh]);

  // Restore focus on the commit that removes a row. A later animation
  // callback could steal focus from the next keyboard action.
  const pendingFocus = useRef<string>();
  function focus(target: string) {
    pendingFocus.current = target;
  }
  useLayoutEffect(() => {
    if (!pendingFocus.current || saving) return;
    const next =
      root.current?.querySelector<HTMLElement>(pendingFocus.current) ??
      root.current?.querySelector<HTMLElement>("[data-add-word]");
    pendingFocus.current = undefined;
    next?.focus();
  });

  async function save(action: DictionaryAction, nextFocus?: string) {
    if (saving || !view) return;
    setSaving(true);
    try {
      const result = await commands.dictionaryReview(
        draft?.revision ?? view.revision,
        action,
      );
      if (result.status === "error") {
        toast.error(result.error);
        await refresh();
        return;
      }
      publish(result.data);
      if (action.kind === "save_word" && action.previous === null) {
        setWord("");
        setQuery("");
      }
      if (action.kind === "edit" || action.kind === "save_word")
        setDraft(undefined);
      if (action.kind === "approve")
        toast.success(t("workspace.dictionary.added.word"));
      if (nextFocus) focus(nextFocus);
    } catch {
      toast.error(t("settings.dictionary.review.error"));
    } finally {
      setSaving(false);
    }
  }

  function edit(key: string, spelling: string) {
    return (
      <Button
        size="sm"
        variant="ghost"
        disabled={saving || !!draft}
        aria-label={t("settings.dictionary.review.edit", { word: spelling })}
        onClick={() => setDraft({ key, spelling, revision: revision.current })}
      >
        <Pencil aria-hidden="true" size={14} />
      </Button>
    );
  }

  function editor(action: DictionaryAction, nextFocus: string) {
    if (!draft) return null;
    return (
      <form
        className="flex w-full min-w-0 flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save(action, nextFocus);
        }}
        onKeyDown={(event) => {
          if (
            event.key === "Escape" &&
            !event.nativeEvent.isComposing &&
            !saving
          ) {
            event.preventDefault();
            setDraft(undefined);
            focus(nextFocus);
          }
        }}
      >
        <Input
          autoFocus
          variant="compact"
          className="min-w-24 flex-1"
          dir="auto"
          aria-label={t("settings.dictionary.review.spelling")}
          value={draft.spelling}
          disabled={saving}
          onChange={(event) =>
            setDraft({ ...draft, spelling: event.target.value })
          }
        />
        <Button
          size="sm"
          type="submit"
          disabled={saving || !draft.spelling.trim()}
        >
          {t("settings.dictionary.review.save")}
        </Button>
        <Button
          size="sm"
          type="button"
          variant="ghost"
          disabled={saving}
          onClick={() => {
            setDraft(undefined);
            focus(nextFocus);
          }}
        >
          {t("workspace.cancel")}
        </Button>
      </form>
    );
  }

  const words = view?.words ?? [];
  const aliases = useMemo(
    () =>
      new Map(
        view?.aliases.map(([heard, spelling]) => [spelling, heard] as const),
      ),
    [view?.aliases],
  );
  const matches = query.trim()
    ? words.filter((w) =>
        w
          .normalize()
          .toLocaleLowerCase()
          .includes(query.trim().normalize().toLocaleLowerCase()),
      )
    : words;
  const suggestions = view?.suggestions ?? [];
  const stale = draft && draft.revision !== view?.revision;

  return (
    <div ref={root} aria-busy={saving}>
      {failed && (
        <div role="alert" className="flex items-center gap-2 px-5 py-3 text-sm">
          {t("settings.dictionary.review.error")}
          <Button variant="secondary" size="sm" onClick={refresh}>
            {t("settings.dictionary.review.retry")}
          </Button>
        </div>
      )}
      {stale && (
        <div role="alert" className="px-5 py-3 text-sm">
          {t("settings.dictionary.review.stale")}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setWord(draft.spelling);
              setDraft(undefined);
              focus("[data-add-word]");
            }}
          >
            {t("settings.dictionary.review.keep")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDraft(undefined)}>
            {t("workspace.cancel")}
          </Button>
        </div>
      )}
      <SettingContainer
        title={t("settings.dictionary.review.saved")}
        description={t("settings.dictionary.review.savedDescription")}
        descriptionMode={descriptionMode}
        layout="stacked"
        grouped={grouped}
      >
        <form
          className="flex min-w-0 items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (word.trim())
              void save(
                { kind: "save_word", previous: null, word },
                "[data-add-word]",
              );
          }}
        >
          <Input
            data-add-word
            dir="auto"
            value={word}
            className="min-w-0 flex-1"
            onChange={(event) => setWord(event.target.value)}
            placeholder={t("settings.advanced.customWords.placeholder")}
            aria-label={t("settings.advanced.customWords.placeholder")}
            variant="compact"
            disabled={saving || !view}
          />
          <Button
            type="submit"
            className="shrink-0 whitespace-nowrap"
            disabled={!word.trim() || saving || !view || !!draft}
            size="sm"
          >
            {t("settings.advanced.customWords.add")}
          </Button>
        </form>
        {words.length > pageSize && (
          <Input
            type="search"
            variant="compact"
            value={query}
            className="mt-3"
            placeholder={t("settings.dictionary.review.find")}
            aria-label={t("settings.dictionary.review.find")}
            disabled={!!draft}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(pageSize);
            }}
          />
        )}
        {words.length > 0 && (
          <ul
            className="mt-2 divide-y divide-ss-border-subtle"
            aria-label={t("settings.dictionary.review.saved")}
          >
            {matches.slice(0, limit).map((word, index) => {
              const key = "word:" + word;
              const focusRow = '[data-word-row="' + index + '"] button';
              return (
                <li
                  key={word}
                  data-word-row={index}
                  className="flex items-center gap-1 py-1 text-sm"
                >
                  {draft?.key === key ? (
                    editor(
                      {
                        kind: "save_word",
                        previous: word,
                        word: draft.spelling,
                      },
                      focusRow,
                    )
                  ) : (
                    <>
                      <div className="min-w-0 flex-1 wrap-anywhere">
                        <bdi>{word}</bdi>
                        {aliases.has(word) && (
                          <p className="text-xs text-ss-text-tertiary">
                            {t("settings.dictionary.review.heard", {
                              heard: aliases.get(word),
                            })}
                          </p>
                        )}
                      </div>
                      {edit(key, word)}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving || !!draft}
                        aria-label={t("settings.advanced.customWords.remove", {
                          word,
                        })}
                        onClick={() =>
                          void save({ kind: "remove_word", word }, focusRow)
                        }
                      >
                        <X size={15} aria-hidden="true" />
                      </Button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {matches.length > limit && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setLimit(limit + pageSize)}
          >
            {t("settings.dictionary.review.more")}
          </Button>
        )}
        {!matches.length && query && (
          <p role="status" className="mt-2 text-sm">
            {t("settings.dictionary.review.noMatches")}
          </p>
        )}
      </SettingContainer>
      <ToggleSwitch
        grouped
        label={t("settings.dictionary.review.learn")}
        description={t("settings.dictionary.review.learnDescription")}
        checked={view?.enabled ?? false}
        disabled={!view || saving || !!draft}
        onChange={(enabled) => void save({ kind: "enable", enabled })}
      />
      {view?.locked && (
        <p role="alert" className="px-5 py-2 text-sm">
          {t("settings.dictionary.review.locked")}
          <Button size="sm" variant="ghost" onClick={refresh}>
            {t("settings.dictionary.review.retry")}
          </Button>
        </p>
      )}
      {view?.enabled && !view.locked && view.external_supported && (
        <ToggleSwitch
          grouped
          label={t("settings.dictionary.review.external")}
          description={t("settings.dictionary.review.externalDescription")}
          checked={view.external}
          disabled={saving || !!draft}
          onChange={(enabled) => void save({ kind: "external", enabled })}
        />
      )}
      {view?.enabled && !view.locked && (
        <SettingContainer
          title={t("settings.dictionary.review.title")}
          grouped
          layout="stacked"
          description={t("settings.dictionary.review.privacy")}
        >
          {suggestions.length ? (
            <ul
              aria-label={t("settings.dictionary.review.title")}
              className="divide-y divide-ss-border-subtle"
            >
              {suggestions.map(({ id, heard, spelling, count }, index) => {
                const focusRow = '[data-review-row="' + index + '"] button';
                return (
                  <li
                    key={id}
                    data-review-row={index}
                    className="flex flex-wrap items-center gap-2 py-2 text-sm"
                  >
                    <div className="min-w-0 flex-auto wrap-anywhere">
                      <bdi>{heard}</bdi> →{" "}
                      <strong>
                        <bdi>{spelling}</bdi>
                      </strong>
                      <p className="text-xs text-ss-text-tertiary">
                        {t("settings.dictionary.review.count", { count })}
                      </p>
                    </div>
                    {draft?.key === id ? (
                      editor(
                        { kind: "edit", id, spelling: draft.spelling },
                        focusRow,
                      )
                    ) : (
                      <div className="flex flex-wrap items-center gap-1">
                        {edit(id, spelling)}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={saving || !!draft}
                          onClick={() =>
                            void save({ kind: "dismiss", id }, focusRow)
                          }
                        >
                          {t("settings.dictionary.review.dismiss")}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={saving || !!draft}
                          onClick={() =>
                            void save({ kind: "approve", id }, focusRow)
                          }
                        >
                          {t("settings.dictionary.review.approve")}
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p role="status" className="text-sm text-ss-text-secondary">
              {t("settings.dictionary.review.empty")}
            </p>
          )}
        </SettingContainer>
      )}
      {(view?.pending || view?.dismissed) && (
        <div className="flex flex-wrap gap-2 px-3 pb-3">
          {view.pending && (
            <Button
              variant="ghost"
              size="sm"
              disabled={saving || !!draft}
              onClick={() =>
                void save({ kind: "clear_pending" }, "[data-add-word]")
              }
            >
              {t("settings.dictionary.review.clear")}
            </Button>
          )}
          {view.dismissed && (
            <Button
              variant="ghost"
              size="sm"
              disabled={saving || !!draft}
              onClick={() =>
                void save({ kind: "reset_dismissals" }, "[data-add-word]")
              }
            >
              {t("settings.dictionary.review.reset")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
