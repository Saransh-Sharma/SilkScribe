import { test, expect, type Page } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html?dictation=ready";
const action = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function silent(page: Page) {
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-privacy",
    "opened",
  );
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-requested",
    "yes",
  );
}
for (const state of ["slow", "failed", "fresh"]) {
  test(
    "Welcome stays usable without prompts on " + state + " settings",
    async ({ page }) => {
      await page.goto(fixture + "&startup=" + state);
      await action(page, "Explore a meeting").click();
      await expect(page.locator(".active .who")).toContainText("Mira");
      await action(page, "Skip to questions").click();
      await action(page, "Finish").click();
      await expect(
        page.getByRole("heading", { name: "Coming up" }),
      ).toBeVisible();
      // A rejected settings read must also cancel the startup fallback.
      if (state === "failed") {
        await page.waitForTimeout(1700);
        await expect(
          page.getByRole("heading", { name: "Coming up" }),
        ).toBeVisible();
      }
      await silent(page);
    },
  );
}
test("Accessibility opens only by request, an inconclusive check retries silently", async ({
  page,
}) => {
  await page.goto(fixture + "&startup=fresh");
  await action(page, "Try voice typing").click();
  await expect(page.getByText("Let your Mac listen.")).toBeVisible();
  await silent(page);
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-discovered",
    "yes",
  );
  await page.getByRole("button", { name: /Accessibility/ }).click();
  await silent(page);
  await action(page, "Open Accessibility settings").click();
  await expect(page.locator("body")).toHaveAttribute("data-privacy", "opened");
  await expect(page.getByText(/from Applications/)).toBeVisible();
  await page.evaluate(() => {
    delete document.body.dataset.privacy;
    document.body.dataset.unknown = "1";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.getByText("Couldn’t check access.")).toBeVisible();
  await action(page, "Check again").click();
  await silent(page);
  await action(page, "Not now").click();
  await expect(page.getByText(/Check macOS access again/)).toBeVisible();
});
test("A successful insertion opens an editable postcard and the illustrated meeting", async ({
  page,
}) => {
  await page.goto(fixture + "&clipboard");
  const click = (s: string) => action(page, s).click();
  await click("Voice typing");
  await click("Try your shortcut");
  const pad = page.locator("#ml-field");
  await expect(pad).toBeFocused();
  const phase = (detail: string) =>
    page.evaluate(
      (detail) =>
        window.dispatchEvent(new CustomEvent("practice-fixture", { detail })),
      detail,
    );
  await phase("recording");
  await phase("transcribing");
  await pad.fill("Monday.");
  await phase("success");
  const postcard = page.getByRole("textbox", { name: "Your postcard" });
  await expect(postcard).toHaveValue("Monday.");
  await postcard.fill("Monday at ten.");
  await click("Watch 15-second demo");
  await page.locator(".seek button").nth(1).click();
  await expect(page.locator(".active .who")).toContainText("Devin");
  await click("Pause");
  await click("Play");
  await page.locator(".seek button").last().click();
  await expect(page.locator(".questions")).toBeVisible({ timeout: 8000 });
  for (const n of [0, 1, 2, 3]) {
    await page.locator(".questions button").nth(n).click();
    for (const source of await page.locator(".citation").all()) {
      await source.click();
      await expect(page.locator(".quote mark")).toBeVisible();
    }
    await click("Ask another");
  }
  await click("Back");
  await expect(postcard).toHaveValue("Monday at ten.");
  await click("Illustrated lessons");
  await page.locator(".lessons button").first().click();
  await click("Next · Transcription");
  await click("Next · Calendar");
  await click("Slack");
  await click("Join huddle");
  await expect(
    page.getByText("Meeting transcript", { exact: true }),
  ).toBeVisible();
  await click("Try Teams");
  await click("Join Teams");
  await click("Open Home");
  await expect(page.getByRole("heading", { name: "Coming up" })).toBeVisible();
  await silent(page);
});

test("A busy Globe key has a direct route to change the shortcut", async ({
  page,
}) => {
  await page.goto(fixture + "&fn");
  await action(page, "Voice typing").click();
  await action(page, "Try your shortcut").click();
  await expect(page.locator(".ml-hint kbd")).toHaveText("fn");
  await action(page, "Globe key busy? Change shortcut").click();
  await expect(page.locator(".ml-edit")).toBeVisible();
  await action(page, "Done").click();
  await expect(page.locator("#ml-field")).toBeFocused();
});
