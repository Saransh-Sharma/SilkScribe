import { expect, test } from "@playwright/test";

for (const [width, height] of [
  [320, 640],
  [390, 844],
  [1366, 768],
  [1440, 900],
]) {
  test(`Welcome reaches the exact promise at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({
      reducedMotion:
        width === 320 || width === 1440 ? "reduce" : "no-preference",
    });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const hero = page.locator(".hero");
    const star = hero.getByRole("button", { name: "Show evening light" });
    const sample = hero.getByRole("link", { name: "Explore a meeting" });
    const heading = hero.locator("h1");
    const before = (await heading.boundingBox())!;
    const button = (await star.boundingBox())!;
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.y + button.height).toBeLessThan(before.y);
    await expect(sample).toBeInViewport({ ratio: 1 });
    await star.click();
    await hero
      .locator(".afterglow")
      .evaluate((img: HTMLImageElement) => img.decode());
    await expect(heading).toHaveText("Look up from your notes.");
    expect((await heading.boundingBox())!.y).toBe(before.y);
    await hero
      .getByRole("button", { name: "Show morning light" })
      .press("Enter");
    await expect(star).toBeVisible();
    await sample.press("Enter");
    const sheet = page.getByRole("dialog", { name: "What did I promise?" });
    await expect(sheet).toBeVisible();
    const reveal = sheet.getByRole("button", { name: /09:05/ });
    await reveal.click();
    await expect(sheet.locator("blockquote")).toContainText(
      "everyone by Thursday",
    );
    await page.keyboard.press("Escape");
    await expect(sample).toBeFocused();
    await sample.click();
    await expect(reveal).toHaveAttribute("aria-expanded", "false");
    await sheet.getByRole("link", { name: "Read the meeting notes" }).click();
    await expect(page).toHaveURL(/#meeting$/);
    const active = page.locator("#meeting .passage[aria-pressed=true]");
    await expect(active).toBeFocused();
    await expect(active).toBeInViewport();
    await expect(page.locator("#sample-source .speaker")).toContainText("Sam");
    await expect(page.locator("#sample-source blockquote")).toContainText(
      "everyone by Thursday",
    );
    await page.goBack();
    await expect(sample).toBeInViewport();
    await hero.getByRole("link", { name: "Try voice typing" }).click();
    await expect(page).toHaveURL(/#voice$/);
    await expect(page.locator(".vt-trigger")).toBeInViewport();
  });
}

test("Escape closes a tapped menu and landscape focus stays on screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 667, height: 320 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.click();
  await expect(page.locator(".mast nav")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(page.locator(".mast nav")).toBeHidden();
  await page.locator(".sample-trigger").click();
  await page.getByRole("link", { name: "Read the meeting notes" }).click();
  const source = page.locator(".passage[aria-pressed=true]");
  await expect(source).toBeFocused();
  await expect(source).toBeInViewport({ ratio: 1 });
  expect((await source.boundingBox())!.y).toBeGreaterThanOrEqual(
    (await page.locator(".mast").boundingBox())!.height,
  );
});
