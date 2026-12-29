import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { RecipeReel } from "../../ui/rare/RecipeReel";
import { recipes, useLibrary, type Recipe } from "./recipeLibrary";

// Only offer recipes that can run on this single document, without changing scope.
export function RecipeShortlist({
  choose,
}: {
  choose: (recipe: Recipe) => void;
}) {
  const saved = useLibrary((s) => s.saved);
  const recent = useLibrary((s) => s.recent);
  const [picked, select] = useState("");
  const { t } = useTranslation();
  const items = useMemo(() => {
    const options = new Map(
      [...saved, ...recipes].map((item) => [item.id, item]),
    );
    const ids = new Set([
      ...saved.filter((s) => s.favorite).map((s) => s.id),
      ...recent,
    ]);
    return Array.from(ids)
      .map((id) => options.get(id))
      .filter(
        (r): r is Recipe =>
          !!r && r.scope === "single" && r.requires === "transcript",
      )
      .slice(0, 5);
  }, [saved, recent]);
  const current = items.find((r) => r.id === picked) ?? items[0];
  if (!current) return null;
  const label = t("rare.shortlist", "Favorites and recent recipes");
  return (
    <details className="ss-shortlist">
      <summary>{label}</summary>
      {items.length >= 3 ? (
        <RecipeReel
          label={label}
          items={items.map(({ id, name }) => ({ id, title: name }))}
          value={current.id}
          onChange={select}
        />
      ) : (
        <div className="rc-row">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="ws-secondary"
              aria-pressed={item === current}
              onClick={() => select(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}
      <p>{current.description}</p>
      <button
        className="ws-secondary"
        type="button"
        onClick={(e) => {
          e.currentTarget.closest("details")?.removeAttribute("open");
          choose(current);
        }}
      >
        {t("rare.chooseRecipe", "Use this recipe")}
      </button>
    </details>
  );
}
