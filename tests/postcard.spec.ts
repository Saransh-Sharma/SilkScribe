import { test, expect, type Page } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html?dictation=ready";
const action = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const phase = (page: Page, detail: string) =>
  page.evaluate(
    (detail) =>
      window.dispatchEvent(new CustomEvent("practice-fixture", { detail })),
    detail,
  );

async function practice(page: Page) {
  await page.goto(fixture + "&clipboard");
  await action(page, "Voice typing").click();
  await action(page, "Try your shortcut").click();
  const pad = page.locator("#ml-field");
  await expect(pad).toBeFocused();
  return pad;
}

async function firstTake(page: Page) {
  const pad = await practice(page);
  await phase(page, "recording");
  await phase(page, "transcribing");
  await pad.fill("Monday.");
  await phase(page, "success");
  const card = page.getByRole("textbox", { name: "Your postcard" });
  await expect(card).toHaveValue("Monday.");
  return card;
}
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
test("Missing voice files offer a deliberate download, and a lost grant preserves the postcard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto(fixture + "&startup=fresh&clipboard");
  await action(page, "Try voice typing").click();
  await expect(page.locator(".fl-nav")).toBeVisible();
  const refresh = (granted: boolean, missingModel = false) =>
    page.evaluate(
      ({ granted, missingModel }) => {
        document.body.dataset.granted = granted ? "yes" : "";
        document.body.dataset.missingModel = missingModel ? "yes" : "";
        window.dispatchEvent(new Event("focus"));
      },
      { granted, missingModel },
    );
  await refresh(true, true);
  const download = action(page, "Download");
  await expect(download).toBeInViewport();
  await expect(page.locator(".ss-model-card")).not.toHaveAttribute(
    "role",
    "button",
  );
  await expect(action(page, "Not now")).toBeInViewport();
  await expect(action(page, "All engines")).toBeInViewport();
  await silent(page);
  await refresh(true);
  const pad = page.locator("#ml-field");
  await expect(pad).toBeFocused();
  await phase(page, "recording");
  await phase(page, "transcribing");
  await pad.fill("A quiet afternoon.");
  await phase(page, "success");
  const card = page.getByRole("textbox", { name: "Your postcard" });
  await card.fill("A quiet afternoon at the park.");
  await refresh(false);
  await expect(action(page, "Open blank email")).toHaveCount(0);
  await action(page, "Review setup").click();
  await expect(page.getByText("Let your Mac listen.")).toBeVisible();
  await refresh(true);
  await expect(card).toHaveValue("A quiet afternoon at the park.");
  await expect(action(page, "Open blank email")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "My postcard" }),
  ).toBeVisible();
  await silent(page);
});

test("A successful insertion opens an editable postcard and the illustrated meeting", async ({
  page,
}) => {
  const click = (s: string) => action(page, s).click();
  const postcard = await firstTake(page);
  await postcard.fill("Monday at ten.");
  await click("Watch 15-second demo");
  await page.locator(".seek button").nth(1).click();
  await expect(page.locator(".active .who")).toContainText("Devin");
  await click("Pause");
  await click("Play");
  await page.locator(".seek button").last().click();
  await expect(page.locator(".questions")).toBeVisible({ timeout: 8000 });
  await expect(page.locator(".questions button")).toHaveCount(4);
  for (const n of [0, 1, 2, 3]) {
    await page.locator(".questions button").nth(n).click();
    await expect(page.locator(".citation")).toHaveCount([1, 2, 2, 1][n]);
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

test("A lost target cancels the take. A later insertion celebrates once.", async ({
  page,
}) => {
  const pad = await practice(page);
  await pad.fill("First draft.");
  await pad.evaluate((el) =>
    (el as HTMLTextAreaElement).setSelectionRange(6, 6),
  );
  await action(page, "Shortcut & mic").click();
  await action(page, "Done").click();
  await expect(pad).toBeFocused();
  expect(
    await pad.evaluate((el) => (el as HTMLTextAreaElement).selectionStart),
  ).toBe(6);
  await phase(page, "recording");
  await phase(page, "transcribing");
  await pad.evaluate((el) => (el as HTMLTextAreaElement).blur());
  await phase(page, "success");
  await pad.fill("Typed by hand.");
  await expect(page.locator(".morning h1")).toHaveText("Say something.");
  await expect(page.locator(".personal-card")).toHaveCount(0);

  await phase(page, "recording");
  await pad.fill("Changed while speaking.");
  await phase(page, "transcribing");
  await phase(page, "success");
  await expect(page.getByText(/No text arrived/)).toBeVisible();
  await expect(pad).toHaveValue("Changed while speaking.");

  // On macOS the insertion may land after the native success event.
  await phase(page, "recording");
  await phase(page, "transcribing");
  await phase(page, "success");
  await pad.fill("Typed by hand. Added by voice.");
  await expect(
    page.getByRole("heading", { name: "Your first sentence" }),
  ).toBeVisible();
  await action(page, "Back").click();
  await expect(pad).toBeFocused();
  await phase(page, "recording");
  await phase(page, "transcribing");
  await pad.fill("Another line.");
  await phase(page, "success");
  await expect(page.locator(".morning h1")).toHaveText("Dictation finished.");
  await action(page, "My postcard").click();
  await expect(
    page.getByRole("heading", { name: "My postcard" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Your postcard" }),
  ).toHaveValue("Another line.");
});

test("An empty Mail draft opens only on request, without sharing the postcard", async ({
  page,
}) => {
  const pad = await practice(page);
  // Intercept the IPC boundary, never launch another application in a test.
  await page.evaluate(() => {
    const ipc = (
      window as unknown as {
        __TAURI_INTERNALS__: {
          invoke: (
            cmd: string,
            args?: unknown,
            ...rest: unknown[]
          ) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    const invoke = ipc.invoke.bind(ipc);
    ipc.invoke = async (cmd, args, ...rest) => {
      if (cmd !== "plugin:opener|open_url") return invoke(cmd, args, ...rest);
      document.body.dataset.mail = JSON.stringify(args);
      throw new Error("No default mail client");
    };
  });
  await phase(page, "recording");
  await phase(page, "transcribing");
  await pad.fill("A personal reminder.");
  await phase(page, "success");
  const card = page.getByRole("textbox", { name: "Your postcard" });
  await expect(card).toHaveValue("A personal reminder.");
  await expect(page.locator(".a1-handoff")).toContainText("Option + Space");
  await expect(page.locator("body")).not.toHaveAttribute("data-mail");
  await action(page, "Open blank email").click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-mail",
    JSON.stringify({ url: "mailto:" }),
  );
  await expect(page.getByText(/Couldn’t open your mail app/)).toBeVisible();
  await expect(card).toHaveValue("A personal reminder.");
  await silent(page);
});

test("The hands-free handoff uses the saved Globe key and returns to the same words", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto(fixture + "&clipboard&fn&tapToLock");
  await action(page, "Voice typing").click();
  await action(page, "Try your shortcut").click();
  await expect(page.locator(".ml-hint")).toContainText(
    /Hold fn or tap for hands-free/,
  );
  await phase(page, "recording");
  await phase(page, "locked");
  await phase(page, "transcribing");
  await page.locator("#ml-field").fill("Tuesday.");
  await phase(page, "success");
  await expect(page.locator(".a1-handoff")).toContainText(
    /Hold fn to speak or tap for hands-free/,
  );
  await action(page, "Toggle sidebar").click();
  await expect
    .poll(() =>
      page.locator(".personal-card").evaluate((card) => {
        const main = card.closest("main")!;
        const toggle = document.querySelector(".ss-sidebar-toggle")!;
        const back = card.querySelector("header button")!;
        return [
          card.getBoundingClientRect().top - main.getBoundingClientRect().top,
          back.getBoundingClientRect().left >=
            toggle.getBoundingClientRect().right,
        ];
      }),
    )
    .toEqual([0, true]);
  await action(page, "Toggle sidebar").click();
  await page
    .getByRole("textbox", { name: "Your postcard" })
    .fill("Tuesday at ten.");
  await action(page, "Open Home").click();
  await action(page, "Voice typing").click();
  await action(page, "My postcard").click();
  await expect(
    page.getByRole("textbox", { name: "Your postcard" }),
  ).toHaveValue("Tuesday at ten.");
  await expect(
    page.getByRole("heading", { name: "My postcard" }),
  ).toBeVisible();
  await silent(page);
});

test("Keeping the postcard opens the edited line in a private note", async ({
  page,
}) => {
  const postcard = await firstTake(page);
  await postcard.fill("   ");
  await expect(action(page, "Keep as note")).toBeDisabled();
  await postcard.fill("Remember the train on Monday.");
  await action(page, "Keep as note").click();
  await expect(page.getByRole("textbox", { name: "Your notes" })).toHaveValue(
    "Remember the train on Monday.",
  );
  await silent(page);
});

test("The silent reply uses the saved key and leaves the original draft alone", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pad = await practice(page);
  await pad.fill("My own line.");
  await action(page, "Use a sample").click();
  await expect(page.getByText("Sample postcard")).toBeVisible();
  await expect(action(page, "Keep as note")).toHaveCount(0);
  await expect(action(page, "Open blank email")).toHaveCount(0);
  await action(page, "Illustrated lessons").click();
  await page.locator(".lessons button").first().click();
  const key = action(page, "Sample key Option + Space");
  await key.focus();
  await page.keyboard.down("Space");
  await expect(key).toHaveClass(/pressed/);
  await page.keyboard.up("Space");
  await expect(page.locator(".voiceClip .typing")).toContainText(
    "Monday works for me.",
  );
  await action(page, "Back").click();
  await action(page, "Back").click();
  await action(page, "Back").click();
  await expect(pad).toHaveValue("My own line.");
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
