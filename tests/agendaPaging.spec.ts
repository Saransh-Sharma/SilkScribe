import { test, expect } from "@playwright/test";

test("the agenda can step through event dates, return to Today and reveal filing from the keyboard", async ({
  page,
  browserName,
}) => {
  // The fixture's second meeting starts an hour later. Pin local time so it
  // falls on the next calendar day regardless of the machine's timezone.
  const late = await page.evaluate(() =>
    new Date(2030, 1, 14, 23, 30).getTime(),
  );
  await page.clock.setFixedTime(late);
  await page.goto("/playwright/workspace-fixture.html?calendar");
  const agenda = page.getByRole("region", { name: "Coming up" });
  const button = (name: string) =>
    agenda.getByRole("button", { name, exact: true });
  const first = agenda.getByRole("button", { name: /^Team standup/ });
  await expect(first).toBeVisible();
  await expect(button("Previous day")).toBeDisabled();
  await button("Next day").click();
  await expect(first).toHaveCount(0);
  await expect(
    agenda.locator(".ss-open-event").filter({ hasText: "Design review" }),
  ).toBeVisible();
  await expect(button("Next day")).toBeDisabled();
  await agenda
    .locator(".ss-open-event")
    .filter({ hasText: "Design review" })
    .click();
  const invitationDate = await page.evaluate(() =>
    new Date(2030, 1, 15).toLocaleDateString(),
  );
  await expect(page.locator(".ws-date-trigger")).toHaveText(invitationDate);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    agenda.locator(".ss-open-event").filter({ hasText: "Design review" }),
  ).toBeVisible();
  await expect(first).toHaveCount(0);
  await button("Previous day").click();
  await expect(first).toBeVisible();
  await button("Next day").click();
  await button("Today").click();
  await expect(button("Previous day")).toBeDisabled();
  await first.focus();
  // With default macOS WebKit keyboard access, Option-Tab includes buttons.
  const nextControl =
    browserName === "webkit" && process.platform === "darwin"
      ? "Alt+Tab"
      : "Tab";
  await page.keyboard.press(nextControl);
  const file = button("Add to folder").first();
  await expect(file).toBeFocused();
  await expect(file).toHaveCSS("opacity", "1");
  await page.keyboard.press(nextControl);
  await expect(button("Join Team standup")).toBeFocused();
});
