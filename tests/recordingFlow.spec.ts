import { test, expect } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html?";
test("a note can start, pause and resume the same mic-only capture without the setup form", async ({
  page,
}) => {
  await page.goto(fixture + "noMac");
  await page.getByRole("button", { name: "New note" }).click();
  const editor = page.getByRole("textbox", { name: "Your notes" });
  await editor.fill("Check the draft");
  const note = page.locator(".note-recorder");
  await expect(note).toContainText("Mic only");
  await note.getByRole("button", { name: "Record this meeting" }).click();
  const bar = page.locator(".ws-recording-bar");
  await expect(bar).toHaveAttribute("data-state", "recording");
  const start = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("fixture-start")!),
  );
  expect(start.prepared_id).toBeTruthy();
  expect(start.system_audio).toBe(false);
  expect(start.target_bundle_id).toBeNull();
  await expect(bar.getByRole("meter")).toHaveCount(1);
  await expect(editor).toHaveValue("Check the draft");
  await expect(page.locator(".capture-page")).toHaveCount(0);
  await bar.getByText("Pause", { exact: true }).click();
  await expect(bar).toHaveAttribute("data-state", "paused");
  await expect(bar.getByRole("meter")).toHaveAttribute("aria-valuenow", "0");
  await bar.getByText("Resume", { exact: true }).click();
  await expect(bar).toHaveAttribute("data-state", "recording");
  await bar.getByText("Stop and save audio", { exact: true }).click();
  await expect(bar).toHaveCount(0);
});
test("unavailable Mac audio keeps a visible explicit mic-only path", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 540 });
  await page.goto(fixture + "noMac");
  await page.getByRole("button", { name: "Record meeting" }).first().click();
  const start = page.getByRole("button", { name: "Record mic only" });
  await expect(start).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Allow computer audio" }),
  ).toBeVisible();
  await expect(page.locator(".ws-presets")).toBeHidden();
  await start.click();
  await expect(page.locator(".ws-recording-bar")).toContainText("Mic only");
  await expect(
    page.locator(".ws-recording-bar .ss-capture-toggle"),
  ).toBeInViewport();
});
test("failure leaves the note and exposes retry without a false recording indicator", async ({
  page,
}) => {
  await page.goto(fixture + "startFails");
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByRole("button", { name: "Record this meeting" }).click();
  await expect(page.locator(".note-recorder [role=alert]")).toContainText(
    "Microphone disconnected",
  );
  await expect(page.locator(".ws-recording-bar")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Record this meeting" }),
  ).toBeEnabled();
});

test("denied inputs offer an explicit path to each privacy pane without starting", async ({
  page,
}) => {
  await page.goto(fixture + "deniedCapture");
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByRole("button", { name: "Set up recording" }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fixture-privacy")))
    .toBeNull();
  for (const [allow, settings, source] of [
    ["Allow microphone", "Open Microphone settings", "microphone"],
    ["Allow computer audio", "Open Screen & System Audio settings", "system"],
  ]) {
    await page.getByRole("button", { name: allow }).click();
    await page.getByRole("button", { name: settings }).click();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("fixture-privacy")))
      .toBe(source);
  }
  await expect(
    page.getByRole("button", { name: "Start recording" }),
  ).toBeDisabled();
  await expect(page.locator(".ws-recording-bar")).toHaveCount(0);
});

test("zero mic samples show a warning while playback waits for a finished file", async ({
  page,
}) => {
  await page.goto(fixture + "noMac&silentMic");
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByRole("button", { name: "Record this meeting" }).click();
  const bar = page.locator(".ws-recording-bar");
  await expect(bar.getByRole("alert")).toContainText("No mic signal");
  await expect(page.locator(".ws-player")).toHaveCount(0);
  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(bar.getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".ws-player")).toHaveCount(0);
  await bar.getByRole("button", { name: "Stop and save audio" }).click();
  await expect(page.locator(".ws-player")).toBeVisible();
});
