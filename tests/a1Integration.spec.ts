import { test, expect, type Page } from "@playwright/test";

const welcome =
  "/playwright/workspace-fixture.html?startup=fresh&empty=1&dictation=ready&fn";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const line = (page: Page) =>
  page.getByRole("textbox", { name: "Private note" });
const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Your notes" });
const keys = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith("fixture-notes-")),
  );
const start = (page: Page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("fixture-start") ?? "null"),
  );
const caret = (page: Page) =>
  editor(page).evaluate((e: HTMLTextAreaElement) => e.selectionStart);
const sentence = "Check the date with Mira.";

test("Return saves one private page and restores the cursor without a mic or calendar", async ({
  page,
}) => {
  await page.goto(welcome + "&deniedCapture");
  await line(page).fill(sentence);
  await line(page).press("ArrowLeft");
  await line(page).press("Enter");
  await expect(editor(page)).toHaveValue(sentence);
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => caret(page)).toBe(sentence.length - 1);
  expect(await keys(page)).toHaveLength(1);
  await expect(page.locator(".ws-title-input")).toHaveValue("Untitled note");
  await expect(page.locator(".ws-creation")).toHaveCount(0);
  expect(await start(page)).toBeNull();
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-privacy")),
  ).toBeNull();
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-requested",
    "yes",
  );
  await page.reload();
  await expect(page.getByRole("heading", { name: "Coming up" })).toBeVisible();
  await expect(line(page)).toHaveCount(0);
});

test("the sample can be interrupted or finished without publishing or discarding the first line", async ({
  page,
}) => {
  await page.goto(welcome);
  await line(page).fill(sentence);
  await button(page, "Explore a meeting").click();
  await button(page, "Skip to questions").click();
  await button(page, "Finish").click();
  const resume = button(page, "Continue your private note");
  await expect(resume).toBeVisible();
  expect(await keys(page)).toEqual([]);
  await expect(page.getByText(sentence, { exact: true })).toHaveCount(0);
  await resume.click();
  await expect(editor(page)).toHaveValue(sentence);
  expect(await keys(page)).toHaveLength(1);
  expect(await start(page)).toBeNull();
});

test("failed first save can be retried without a blank page", async ({
  page,
}) => {
  await page.goto(welcome + "&failPrivate");
  await line(page).fill(sentence);
  await line(page).press("Enter");
  await expect(
    page.getByText("Couldn’t open your note. Try again."),
  ).toBeVisible();
  expect(await keys(page)).toEqual([]);
  await button(page, "Continue your private note").click();
  await expect(editor(page)).toHaveValue(sentence);
  expect(await keys(page)).toHaveLength(1);
});

test("the recording setup alone requests no permission and creates no note", async ({
  page,
}) => {
  await page.goto(welcome + "&deniedCapture");
  await button(page, "Set up recording").click();
  await expect(button(page, "Allow microphone")).toBeVisible();
  expect(await start(page)).toBeNull();
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-privacy")),
  ).toBeNull();
  expect(await keys(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.locator(".personal-agenda")).toBeVisible();
  await expect(page.locator(".capture-page")).toHaveCount(0);
});

test("keyboard setup keeps the same writing on cancellation and mic-only recording", async ({
  page,
}) => {
  await page.goto(welcome + "&noMac");
  await line(page).fill(sentence);
  await line(page).press("ArrowLeft");
  await button(page, "Set up recording").click();
  const pane = page.locator(".a1-recording-setup");
  await expect(pane).toBeFocused();
  await expect(editor(page)).toHaveValue(sentence);
  await button(page, "Mic only").click();
  await expect(button(page, "Mic only")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "Allow computer audio")).toHaveCount(0);
  await button(page, "Mic only").press("Escape");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => caret(page)).toBe(sentence.length - 1);
  await expect(pane).toHaveCount(0);
  expect(await start(page)).toBeNull();
  await page.locator("#capture-mode").click();
  await expect(pane).toBeVisible();
  await page.locator(".ws-title-input").fill("Review timing");
  await editor(page).fill("Friday instead.");
  await button(page, "Record mic only").click();
  const bar = page.locator(".ws-recording-bar");
  await expect(bar).toHaveAttribute("data-state", "recording");
  const config = await start(page);
  const saved = await keys(page);
  expect(saved).toEqual(["fixture-notes-" + config.prepared_id]);
  expect(config.system_audio).toBe(false);
  expect(config.target_bundle_id).toBeNull();
  await expect(editor(page)).toHaveValue("Friday instead.");
  await expect(page.locator(".ws-title-input")).toHaveValue("Review timing");
  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(bar).toHaveAttribute("data-state", "paused");
  await bar.getByRole("button", { name: "Resume" }).click();
  await expect(bar).toHaveAttribute("data-state", "recording");
  await bar.getByRole("button", { name: "Stop and save audio" }).click();
  await expect(bar).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), saved[0])).toBe(
    "Friday instead.",
  );
});

test("a failed start leaves the original page editable and no false live indicator", async ({
  page,
}) => {
  await page.goto(welcome + "&startFails");
  await line(page).fill(sentence);
  await button(page, "Set up recording").click();
  await button(page, "Start recording").click();
  await expect(page.locator(".capture-page [role=alert]")).toContainText(
    "Microphone disconnected",
  );
  await expect(page.locator(".ws-recording-bar")).toHaveCount(0);
  await button(page, "Keep writing").click();
  await expect(editor(page)).toHaveValue(sentence);
  await expect(editor(page)).toBeFocused();
});

for (const [width, height, mode] of [
  [760, 540, "dark"],
  [1330, 870, "light"],
] as const) {
  test(`first run, options and a return to writing fit ${width}px in ${mode}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    await page.goto(welcome + "&theme=" + mode);
    await expect(button(page, "Explore a meeting")).toBeInViewport();
    await expect(page.locator(".a1-welcome")).toHaveAttribute(
      "data-moving",
      "false",
    );
    await line(page).fill(sentence);
    await button(page, "Set up recording").click();
    await expect(button(page, "Start recording")).toBeVisible();
    await page.locator(".capture-options summary").first().click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await button(page, "Keep writing").click();
    await expect(editor(page)).toHaveValue(sentence);
    await expect(editor(page)).toBeFocused();
  });
}

test("returning users can reopen Welcome without resetting the next launch or creating a note", async ({
  page,
}) => {
  await page.goto(
    "/playwright/workspace-fixture.html?startup=returning&empty=1",
  );
  await expect(page.locator(".personal-agenda")).toBeVisible();
  await button(page, "Settings").click();
  await button(page, "Open Welcome").click();
  await line(page).fill(sentence);
  await button(page, "Open Home").click();
  await expect(button(page, "Continue your private note")).toBeVisible();
  await button(page, "Settings").click();
  await button(page, "Open Welcome").click();
  await expect(line(page)).toHaveValue(sentence);
  expect(await keys(page)).toEqual([]);
  await line(page).press("Enter");
  await expect(editor(page)).toHaveValue(sentence);
  expect(await keys(page)).toHaveLength(1);
  expect(await page.evaluate(() => localStorage.getItem("welcome"))).toBeNull();
  await page.reload();
  await expect(page.locator(".personal-agenda")).toBeVisible();
});
