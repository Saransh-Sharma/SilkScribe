import { test, expect } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html?calendar&dictation=ready";
test("Field Notes uses a persistent portrait, paused motion and reversible speaker assignment", async ({
  page,
}) => {
  await page.goto(fixture);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Settings");
  for (const option of ["Bear", "Lilac", "Gloss"]) await click(option);
  await page.getByLabel("Pause ambient motion").check();
  await page.reload();
  const look = '[data-self=true][data-look="bear/#baa0ff/gloss"]';
  await expect(page.locator(".ws-sidebar " + look)).toBeVisible();
  await expect(page.locator(".fn-sky")).toHaveClass(/fn-still/);
  await click("Pinned note · Product design review");
  await page.getByRole("tab", { name: /Speakers/ }).click();
  await page.getByRole("button", { name: "This is me" }).first().click();
  await expect(page.locator(".first-light " + look)).toHaveCount(1);
  await expect(page.locator(".first-light")).not.toHaveClass(/is-moving/);
  await click("Manage speakers");
  await expect(
    page.locator(".ws-speaker-row .ws-speaker-avatar " + look),
  ).toHaveCount(1);
  await click("Unlink me");
  await expect(
    page.locator(".ws-speaker-row .ws-speaker-avatar " + look),
  ).toHaveCount(0);
  await expect(
    page.locator(".ws-speaker-row .fn-me " + look).first(),
  ).toBeVisible();
});
test("The calendar previews real guests and never covers navigation", async ({
  page,
}) => {
  await page.goto(fixture);
  await expect(page.locator(".fn-guests .fn-face")).toHaveCount(3);
  await page.getByRole("button", { name: "Preview Design review" }).click();
  await expect(page.locator(".fn-title")).toContainText("Design review");
  await expect(page.locator(".ss-week button")).toHaveCount(7);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".fn-sky")).toHaveClass(/fn-still/);
  for (const height of [670, 671, 720, 890]) {
    await page.setViewportSize({ width: 1030, height });
    await page
      .getByRole("button", { name: "Trash", exact: true })
      .click({ trial: true, timeout: 3000 });
  }
});
