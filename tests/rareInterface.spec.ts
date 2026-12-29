import { test, expect, type Page } from "@playwright/test";
import catalog from "../src/components/workspace/recipeCatalog.json" with { type: "json" };
const fixture = "/playwright/workspace-fixture.html";
async function notes(page: Page, query = "") {
  await page.goto(fixture + query);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  return page.getByRole("region", { name: "Write from this meeting" });
}
test("question input respects newlines and composition before submitting", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const box = page.getByLabel("Ask about your meetings");
  await box.fill("Line one");
  await box.press("Shift+Enter");
  await box.pressSequentially("Line two");
  await box.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(box).toHaveValue("Line one\nLine two");
  await expect(page.locator(".ss-envelope")).toHaveCount(0);
  await box.fill("Short /TLDR");
  await box.press("Enter");
  await expect(box).toHaveValue("Short");
  await expect(page.getByRole("button", { name: "Run recipe" })).toBeVisible();
});
test("follow-up email presents a review-only draft with the existing copy guard", async ({
  page,
}) => {
  const panel = await notes(page, "?firstPerson");
  await panel.getByRole("button", { name: "Write", exact: true }).click();
  await expect(panel.locator(".ss-envelope")).toHaveCount(1);
  await expect(
    panel.getByRole("button", { name: "Copy draft" }),
  ).toBeDisabled();
  await expect(panel.getByRole("button", { name: /^Send/ })).toHaveCount(0);
});
test("a keyboard selection in the recent reel previews without running", async ({
  page,
}) => {
  const recent = catalog
    .filter((r) => r.scope === "single" && r.requires === "transcript")
    .slice(0, 3);
  await page.addInitScript(
    (ids) =>
      localStorage.setItem(
        "silkscribe.recipes.v1",
        JSON.stringify({ state: { saved: [], recent: ids }, version: 0 }),
      ),
    recent.map((r) => r.id),
  );
  const panel = await notes(page);
  await panel
    .locator("summary")
    .filter({ hasText: "Favorites and recent recipes" })
    .click();
  const reel = panel.getByRole("group", {
    name: "Favorites and recent recipes",
  });
  await reel.getByRole("button").first().press("ArrowDown");
  await expect(reel.getByRole("button").nth(1)).toBeFocused();
  await expect(reel.getByRole("button").nth(1)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await panel.getByRole("button", { name: "Use this recipe" }).click();
  await expect(panel.getByRole("button", { name: "Run recipe" })).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-recipe")),
  ).toBeNull();
});
test("note navigation works in the desktop rail and in a narrow window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await notes(page, "?longNotes");
  const nav = page.getByRole("navigation", { name: "Jump to section" });
  await nav.getByRole("link", { name: "Topic 2" }).click();
  await expect(page.getByRole("heading", { name: "Topic 2" })).toBeFocused();
  await page.setViewportSize({ width: 820, height: 720 });
  await expect(nav).toBeHidden();
  await page
    .getByRole("combobox", { name: "Jump to section" })
    .selectOption({ label: "Topic 3" });
  await expect(page.getByRole("heading", { name: "Topic 3" })).toBeFocused();
});
