import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Wand2 } from "lucide-react";
import { Dropdown } from "../ui/Dropdown";
import { AskPanel } from "./AskPanel";
import type { Job } from "./recipeLibrary";

export const MEETING_RECIPES = [
  "follow_up_email",
  "action_items",
  "customer_notes",
  "interview_summary",
  "custom",
] as const;

/** The original quick actions use the same private thread and review flow as /recipes. */
export function QuickRecipes({
  documentId,
  busy,
  run,
}: {
  documentId: string;
  busy: boolean;
  run: (job: Job) => void;
}) {
  const { t } = useTranslation();
  const [recipe, setRecipe] = useState<string>("follow_up_email");
  const [custom, setCustom] = useState("");
  return (
    <>
      <div className="ws-actions ws-notes-actions">
        <label className="ws-inline-field">
          <span>{t("workspace.recipes.label")}</span>
          <Dropdown
            ariaLabel={t("workspace.recipes.label")}
            selectedValue={recipe}
            options={MEETING_RECIPES.map((id) => ({
              value: id,
              label: t("workspace.recipes.names." + id),
            }))}
            onSelect={setRecipe}
          />
        </label>
        <button
          className="ws-secondary"
          disabled={busy || (recipe === "custom" && !custom.trim())}
          onClick={() =>
            run({
              recipe,
              name: t("workspace.recipes.names." + recipe),
              ids: [documentId],
              input: recipe === "custom" ? custom : "",
            })
          }
        >
          <Wand2 size={15} aria-hidden="true" />
          {t("workspace.recipes.write")}
        </button>
      </div>
      {recipe === "custom" && (
        <textarea
          className="ws-recipe-custom"
          dir="auto"
          rows={2}
          maxLength={1000}
          aria-label={t("workspace.recipes.customLabel")}
          placeholder={t("workspace.recipes.customPlaceholder")}
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
        />
      )}
    </>
  );
}

export function RecipePanel({
  documentId,
  onSeek,
  onSetupEngine,
}: {
  documentId: string;
  onSeek: (seconds: number) => void;
  onSetupEngine: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="ws-recipes" aria-label={t("workspace.recipes.title")}>
      <h2>{t("workspace.recipes.title")}</h2>
      <AskPanel
        key={documentId}
        documentId={documentId}
        onOpen={(id, start) => {
          if (id === documentId && start !== null) onSeek(start);
        }}
        onSetupEngine={onSetupEngine}
        shortcut="/"
        quickRecipes
      />
    </section>
  );
}
