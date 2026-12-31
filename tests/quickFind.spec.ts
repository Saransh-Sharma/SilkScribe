import { expect, test } from "@playwright/test";

test("quick search returns to the same page and opens the matching meeting", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?calendar&theme=dark");
  const search = page.locator(".ss-quick-search");
  await search.click();
  const find = page.getByRole("combobox", { name: "Quick search" });
  await expect(find).toBeFocused();
  await expect(
    page.getByRole("option", { name: /Team standup/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("option", { name: /Product design review/ }),
  ).toBeVisible();
  await page.screenshot({ path: "artifacts/quick-search.png" });
  await find.press("Escape");
  await expect(search).toBeFocused();
  await page.keyboard.press("Meta+j");
  await find.fill("xxxNoMeeting");
  await expect(page.getByRole("listbox")).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("option")).toHaveCount(0);
  await find.fill("Product design");
  await expect(
    page.getByRole("option", { name: /Product design review/ }),
  ).toBeVisible();
  await find.press("Enter");
  await expect(page.locator(".ws-transcript")).toBeVisible();
  await expect(find).toBeHidden();
  await page.keyboard.press("Control+j");
  await find.fill("Recipes");
  await expect(page.getByRole("listbox")).toHaveAttribute("aria-busy", "false");
  await find.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Recipes", exact: true }).first(),
  ).toBeVisible();
});

test("sidebar disclosure keeps the shortcut when reopened", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?calendar&theme=light");
  const pins = page.getByRole("button", { name: "Show or hide pinned notes" });
  const pin = page.getByRole("button", { name: /Pinned note · Product/ });
  await expect(pin).toBeVisible();
  await pins.click();
  await expect(pin).toBeHidden();
  await pins.click();
  await expect(pin).toBeVisible();
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page
    .getByRole("button", { name: "Search meetings", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Quick search" }),
  ).toBeFocused();
});

test("new notes opened from Trash have active controls", async ({ page }) => {
  await page.goto("/playwright/workspace-fixture.html?calendar");
  await page.getByRole("button", { name: "Trash", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Trash", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Meta+j");
  const find = page.getByRole("combobox", { name: "Quick search" });
  await find.fill("Team standup");
  await expect(page.getByRole("listbox")).toHaveAttribute("aria-busy", "false");
  await find.press("Enter");
  await expect(
    page.getByRole("textbox", { name: "Your notes" }),
  ).toBeEditable();
  await page.locator(".ws-note-more summary").click();
  await expect(
    page.getByRole("button", { name: "Move to Trash" }),
  ).toBeVisible();
});
