import { expect, test } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html?";
test("hovering, filing, and trash cancellation leave a recent meeting in place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 790 });
  await page.goto(fixture + "calendar&theme=dark");
  const row = page.locator(".ws-document-row[data-history]").first();
  const more = row.getByRole("button", { name: /Note options/ });
  await expect(row.locator(".ss-row-context")).toContainText("Priya, Sam");
  await row.hover();
  await expect(row.getByText("Private", { exact: true })).toBeVisible();
  await more.click();
  await expect(row.getByRole("button", { name: "Open note" })).toBeFocused();
  await page.screenshot({ path: "artifacts/history-actions.png" });
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.click();
  await row.getByRole("button", { name: "Move to Trash" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Cancel" })
    .click();
  await row.hover();
  await more.click();
  await row.getByRole("button", { name: "Add to folder" }).click();
  const name = page.getByLabel("Folder name");
  await expect(name).toBeFocused();
  await name.fill("Friday");
  await name.press("Enter");
  await expect(row.locator(".ss-row-context")).toContainText("Friday");
  await expect(
    page.getByRole("button", { name: "Open folder · Friday" }),
  ).toBeVisible();
});
test("the agenda opens a keyboard-ready folder picker and a focused private page", async ({
  page,
}) => {
  await page.goto(fixture + "calendar&theme=dark");
  const event = page.locator(".ss-agenda-event").first();
  await event.hover();
  await event.getByRole("button", { name: "Add to folder" }).click();
  await expect(page.getByRole("option", { name: "New folder…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(event.locator(".ss-open-event")).toBeFocused();
  await event.locator(".ss-open-event").click();
  await expect(page.locator(".ws-sidebar")).toBeHidden();
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await expect(notes).toBeFocused();
  await page.screenshot({ path: "artifacts/notebook-blank.png" });
  await notes.pressSequentially("/");
  await expect(
    page.getByRole("listbox", { name: "Insert in your notes" }),
  ).toBeVisible();
  await page.screenshot({ path: "artifacts/notebook-commands.png" });
  await page.keyboard.press("Escape");
  await expect(notes).toHaveValue("/");
});
test("Back restores the selected history row and scroll position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto(fixture + "largeLibrary&calendar");
  const list = page.locator(".ws-main");
  const item = page.locator("[data-history-id=meeting-7]");
  await item.focus();
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const top = await list.evaluate((el) => el.scrollTop);
  expect(top).toBeGreaterThan(0);
  await item.click();
  await expect(
    page.getByRole("button", { name: "Toggle sidebar" }),
  ).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(item).toBeFocused();
  await expect
    .poll(() => list.evaluate((el) => el.scrollTop))
    .toBeCloseTo(top, 0);
});
test("copying transcript turns excludes personal writing and respects selection", async ({
  page,
}) => {
  await page.goto(fixture + "clipboard");
  await page.getByText("Product design review", { exact: true }).click();
  await page
    .getByRole("textbox", { name: "Your notes" })
    .fill("Do not copy these private words");
  await page.getByRole("tab", { name: "Transcript", exact: true }).click();
  await page.getByRole("button", { name: "Copy transcript" }).click();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-copied", /Priya: .*\nSam: /);
  await expect(body).not.toHaveAttribute("data-copied", /private words/);
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page.locator(".ws-turn-selection input").first().check();
  await page.getByRole("button", { name: "Copy selected passages" }).click();
  await expect(body).toHaveAttribute("data-copied", /^Priya: [^\n]+$/);
});
