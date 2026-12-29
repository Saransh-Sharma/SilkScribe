import { useEffect, useMemo, useRef } from "react";
import { recipes, matches, useLibrary, type Recipe } from "./recipeLibrary";
export function usePicker(query: string | null) {
  const saved = useLibrary((state) => state.saved);
  const recent = useLibrary((state) => state.recent);
  return useMemo(
    () => (query === null ? [] : pickerEntries(query, saved, recent)),
    [query, saved, recent],
  );
}
function pickerEntries(query: string, saved: Recipe[], recent: string[]) {
  const all = [...saved, ...recipes];
  const seen = new Set<string>();
  const entries: {
    label: string;
    recipe?: Recipe;
    section: string;
    action?: "create" | "browse";
  }[] = [];
  function section(name: string, items: (Recipe | undefined)[]) {
    for (const item of items) {
      if (!item || seen.has(item.id) || !matches(item, query)) continue;
      entries.push({ label: item.name, recipe: item, section: name });
      seen.add(item.id);
    }
  }
  section(
    "Recent",
    recent.map((id) => all.find((r) => r.id === id)),
  );
  section("My recipes", saved);
  section("All recipes", recipes);
  entries.push(
    { label: "Browse recipes", section: "Library", action: "browse" },
    { label: "Create recipe", section: "Library", action: "create" },
  );
  return entries;
}

export function RecipePicker({
  entries,
  index,
  pick,
  id,
}: {
  entries: ReturnType<typeof usePicker>;
  index: number;
  pick: (i: number) => void;
  id: string;
}) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" });
  }, [index]);
  return (
    <div
      className="rc-card rc-picker"
      id={id}
      role="listbox"
      aria-label="Recipes"
    >
      {entries.map((e, i) => (
        <div key={e.recipe?.id ?? e.action} role="presentation">
          {entries[i - 1]?.section !== e.section && (
            <p className="ws-eyebrow">{e.section}</p>
          )}
          <button
            ref={i === index ? active : null}
            role="option"
            tabIndex={-1}
            aria-selected={i === index}
            id={id + "-" + i}
            type="button"
            onClick={() => pick(i)}
          >
            {e.label}
          </button>
        </div>
      ))}
    </div>
  );
}
