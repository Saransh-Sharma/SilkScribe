import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/playwright/workspace-fixture.html");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("textbox", { name: "Your notes" }).fill("");
});

test("slash formatting stays in the editor, retains indentation and supports undo", async ({
  page,
}) => {
  const notes = page.getByRole("textbox", { name: "Your notes" });
  const list = page.getByRole("listbox", { name: "Insert in your notes" });
  await notes.pressSequentially("/");
  await expect(list.getByRole("option")).toHaveCount(9);
  await expect(
    list.getByRole("option", { selected: true }),
  ).toHaveAccessibleName("Heading");
  await notes.press("ArrowUp");
  await expect(
    list.getByRole("option", { selected: true }),
  ).toHaveAccessibleName("Lecture");
  await notes.press("ArrowDown");
  await notes.press("Enter");
  await expect(notes).toHaveValue("## ");
  await expect(notes).toBeFocused();
  await notes.pressSequentially("Release");
  await notes.press("Enter");
  await notes.pressSequentially("  /");
  await notes.press("ArrowDown");
  await notes.press("Enter");
  await expect(notes).toHaveValue("## Release\n  - ");
  await notes.press("Control+z");
  await expect(notes).toHaveValue("## Release\n  /");
  await notes.press("Control+Shift+z");
  await expect(notes).toHaveValue("## Release\n  - ");
});

test("meeting outlines replace the filter at the caret and keep adjacent private lines", async ({
  page,
}) => {
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await notes.fill("Before\n\nAfter");
  await notes.press("ArrowUp");
  await notes.pressSequentially("/stand");
  const options = page
    .getByRole("listbox", { name: "Insert in your notes" })
    .getByRole("option");
  await expect(options).toHaveCount(1);
  await expect(options).toHaveAccessibleName("Standup");
  await options.click();
  await expect(notes).toBeFocused();
  await notes.pressSequentially("Prototype");
  const draft =
    "Before\n## Done\n- Prototype\n\n## Next\n- \n\n## Blockers\n- \n\n## Action items\n- [ ] \nAfter";
  await expect(notes).toHaveValue(draft);
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page.getByRole("tab", { name: "Notes" }).click();
  await expect(notes).toHaveValue(draft);
});

test("Escape keeps a literal slash, ordinary paths are untouched and Checkbox works with preview", async ({
  page,
}) => {
  const notes = page.getByRole("textbox", { name: "Your notes" });
  const menu = page.getByRole("listbox", { name: "Insert in your notes" });
  await notes.pressSequentially("/");
  await expect(menu).toBeVisible();
  await notes.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(notes).toHaveValue("/");
  await notes.pressSequentially("home/docs");
  await expect(menu).toHaveCount(0);
  await notes.press("Enter");
  await notes.pressSequentially("demo/");
  await expect(menu).toHaveCount(0);
  await notes.press("Enter");
  await notes.pressSequentially("/check");
  await notes.press("Enter");
  await notes.pressSequentially("Review proposal");
  await expect(notes).toHaveValue("/home/docs\ndemo/\n- [ ] Review proposal");
  await page.getByRole("button", { name: "Preview your notes" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Review proposal" }),
  ).toBeVisible();
});
