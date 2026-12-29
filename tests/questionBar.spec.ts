import { test, expect } from "@playwright/test";

test("Home switches from a recap to a draft and keeps private scope visible", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?recentMeeting");
  const panel = page.getByRole("region", { name: "Ask your meetings" });
  const field = panel.getByRole("textbox", { name: "Ask about your meetings" });
  const recap = panel.getByRole("button", { name: "Recap my week" });
  const sources = panel.getByRole("button", { name: /^Sources ·/ });
  await expect(recap).toBeEnabled();
  await field.fill("What did we decide?");
  await expect(field).toBeFocused();
  await expect(recap).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Ask", exact: true }),
  ).toBeEnabled();
  await sources.click();
  await expect(sources).toHaveAttribute("aria-expanded", "true");
  const privacy = panel.getByLabel("Include my private notes");
  await privacy.check();
  await privacy.press("Escape");
  await expect(sources).toBeFocused();
  await expect(privacy).toBeVisible();
  await expect(privacy).toBeChecked();
  await expect(field).toHaveValue("What did we decide?");
  await field.clear();
  await expect(recap).toHaveCount(0);
  // Turning this off removes the collapsed privacy control.
  await privacy.click();
  await expect(privacy).toBeHidden();
  await expect(sources).toBeFocused();
  await expect(recap).toBeVisible();
});

test("compact question bar keeps recipes and sources reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 610, height: 640 });
  await page.goto(
    "/playwright/workspace-fixture.html?recentMeeting&theme=light",
  );
  const panel = page.getByRole("region", { name: "Ask your meetings" });
  const form = panel.locator("form");
  await expect(
    panel.getByRole("button", { name: "Recap my week" }),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Sources ·/ })).toBeVisible();
  expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await panel.getByRole("button", { name: "Browse recipes" }).click();
  const dialog = page.getByRole("dialog", { name: "Browse recipes" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
