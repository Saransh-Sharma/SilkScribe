import { test, expect } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html";
test("Discover preserves filters, shows every collection and saves one personal copy", async ({
  page,
}) => {
  await page.goto(fixture);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Recipes").click();
  for (const count of [32, 6, 12, 17])
    await expect(button("See all " + count)).toBeVisible();
  await button("See all 32").click();
  await expect(page.locator(".rc-tile")).toHaveCount(32);
  await button("List view").click();
  await page.getByLabel("Search recipes").fill("1:1");
  await expect(page.locator(".rc-tile")).toHaveCount(1);
  await page.locator(".rc-tile").click();
  await button("Back to recipes").click();
  await expect(page.getByLabel("Search recipes")).toHaveValue("1:1");
  await page.locator(".rc-tile").click();
  await button("Add to my recipes").click();
  await button("Favorite").click();
  await button("Back to recipes").click();
  await button("Favorites").click();
  await expect(page.locator(".rc-tile")).toHaveCount(1);
  await page.locator(".rc-tile").click();
  await button("Remove").click();
  await button("Undo").click();
  await expect(button("Favorite")).toHaveAttribute("aria-pressed", "true");
});
test("editor starts with a fictional source and previews changes before replacing a saved version", async ({
  page,
}) => {
  await page.goto(fixture);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Recipes").click();
  await button("Create recipe").click();
  await page.getByLabel("Name", { exact: true }).fill("Pilot checklist");
  await page
    .getByLabel("Instructions", { exact: true })
    .fill("List open questions");
  await button("Test").click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fixture-recipe")))
    .toBe('["fictional_test",[]]');
  await button("Save recipe").click();
  await button("Edit").click();
  await page
    .getByLabel("Name", { exact: true })
    .fill("Revised pilot checklist");
  await button("Save recipe").click();
  await expect(page.getByText("Review the new version")).toBeVisible();
  await button("Replace saved version").click();
  await expect(
    page.getByRole("heading", { name: "Revised pilot checklist" }),
  ).toBeVisible();
});
test("slash, scoped private thread, draft editing and review stay local", async ({
  page,
}) => {
  await page.goto(fixture + "?firstPerson");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Chat").click();
  const input = page.getByLabel("Ask about your meetings");
  await input.fill("Please be concise /TLDR");
  await input.press("Enter");
  await expect(input).toHaveValue("Please be concise");
  await button("Run recipe").click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fixture-recipe")))
    .toBe('["write_tldr",["one"]]');
  await expect(page.getByText(/This draft speaks for you/)).toBeVisible();
  await expect(button("Copy draft")).toBeDisabled();
  await button("Edit draft").click();
  await page.getByLabel("Review draft").fill("[Confirm owner] will review");
  await button("Save draft").click();
  await expect(button("Copy draft")).toBeDisabled();
  await button("Edit draft").click();
  await page.getByLabel("Review draft").fill("Review on Friday");
  await button("Save draft").click();
  await expect(
    page.getByText("Review on Friday", { exact: true }),
  ).toBeVisible();
  await expect(button("Copy draft")).toBeEnabled();
  await page.reload();
  await button("Chat").click();
  await expect(
    page.getByText("Review on Friday", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Send|Schedule|Share/ }),
  ).toHaveCount(0);
  await button("Delete chat").click();
  await expect(page.getByText("Review on Friday", { exact: true })).toHaveCount(
    0,
  );
});
test("meeting recipes append only reviewed text, preserve private notes and never trigger external actions", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  const region = page.getByRole("region", { name: "Write from this meeting" });
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await notes.fill("Private concern");
  await region.getByRole("button", { name: "Write", exact: true }).click();
  await region.getByRole("button", { name: "Save to note" }).click();
  await region.getByRole("button", { name: "Append text" }).click();
  await expect(notes).toHaveValue(
    "Private concern\n\nThanks for the review.\n- Sam brings the revised screens",
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(notes).toHaveValue("Private concern");
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-share")),
  ).toBeNull();
});
test("private questions include typed evidence only on request, then a fresh draft excludes it", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Your notes" })
    .fill("Friday feels unrealistic");
  const panel = page.getByRole("region", { name: "Write from this meeting" });
  await panel.getByLabel("Include my private notes").check();
  await panel
    .getByRole("textbox", { name: "Ask this meeting" })
    .fill("What concerns do I have?");
  await panel.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    panel.getByText("Your note says Friday feels unrealistic", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Copy draft" })).toHaveCount(
    0,
  );
  await panel.getByRole("button", { name: "Write", exact: true }).click();
  const draft = panel.getByRole("article").last();
  await expect(draft).toContainText("Sam brings the revised screens");
  await expect(draft).not.toContainText("unrealistic");
  await expect(draft.getByRole("button", { name: "Copy draft" })).toBeVisible();
  await page
    .getByRole("textbox", { name: "Your notes" })
    .fill("Personal revision");
  await expect(panel).not.toContainText("unrealistic");
  await expect(panel.getByRole("article")).toHaveCount(1);
});
test("browse from slash preserves the question and requires the selected meeting", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const question = page.getByLabel("Ask about your meetings");
  await question.fill("Please keep it short /");
  await question.press("ArrowUp");
  await question.press("ArrowUp");
  await question.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Browse recipes" });
  await dialog.getByLabel("Search recipes").fill("follow up email");
  await dialog.locator(".rc-tile").click();
  await dialog.getByRole("button", { name: "Use in chat" }).click();
  await expect(question).toHaveValue("Please keep it short");
  await page.getByRole("button", { name: "Run recipe" }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fixture-recipe")))
    .toBe('["follow_up_email",["one"]]');
});
