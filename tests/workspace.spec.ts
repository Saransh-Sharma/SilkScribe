import arabic from "../src/i18n/locales/ar/translation.json" with { type: "json" };
import { test, expect } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html";

/** Opens the meeting or import form's engine options, collapsed by default. */
const showEngineOptions = async (page: import("@playwright/test").Page) => {
  const details = page.locator("details.ws-processing-details");
  if (
    !(await details.evaluate((element) => (element as HTMLDetailsElement).open))
  )
    await details.locator("summary").click();
};
test("workspace shows creation paths and a unified searchable library", async ({
  page,
}) => {
  await page.goto(fixture);
  await expect(
    page.getByRole("heading", { name: "Coming up", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Search transcripts" })
    .fill("revised screens");
  await expect(
    page.getByText("Product design review", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Research interview — Elena", { exact: true }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
});
test("transcript edits persist, speaker names can change, notes become stale", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  const segment = page.getByRole("textbox", { name: "Transcript at 0:02" });
  await segment.fill("Let’s simplify the recording controls.");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Speakers", exact: true }).click();
  await page.getByRole("button", { name: "Manage speakers" }).click();
  await page
    .getByRole("textbox", { name: "Speaker name" })
    .first()
    .fill("Priya Shah");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await expect(
    page.getByText("You’ve edited the transcript.", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Transcript at 0:02" }),
  ).toHaveValue("Let’s simplify the recording controls.");
  await expect(
    page.getByRole("button", { name: "Speaker", exact: true }).first(),
  ).toContainText("Priya Shah");
});
test("delete requires a concrete confirmation and removes the transcript", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page
    .getByRole("button", { name: "Delete transcript", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Delete transcript", exact: true })
    .click();
  await expect(
    page.getByText("Product design review", { exact: true }),
  ).toBeHidden();
});
test("empty state and narrow RTL layout remain usable", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 800 });
  await page.goto(fixture + "?empty=1&dir=rtl&theme=dark");
  await expect(
    page.getByRole("heading", { name: "Start with a few words" }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: "artifacts/workspace-narrow.png",
    fullPage: true,
  });
});
test("workspace visual baseline", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto(fixture);
  await expect(
    page.getByText("Product design review", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/workspace-home.png",
    fullPage: true,
  });
  await page.getByText("Product design review", { exact: true }).click();
  await page.screenshot({
    path: "artifacts/workspace-transcript.png",
    fullPage: true,
  });
});

test("Back waits for an in-flight save and a newer queued edit", async ({
  page,
}) => {
  await page.goto(fixture + "?delaySave=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  const segment = page.getByRole("textbox", { name: "Transcript at 0:02" });
  await segment.fill("First edit");
  // The debounce has elapsed and the fixture keeps the first request in flight.
  await page.waitForTimeout(700);
  await segment.fill("The latest edit must survive navigation.");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Coming up", exact: true }),
  ).toBeVisible();
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await expect(
    page.getByText("The latest edit must survive navigation.", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("workspace-draft-one")),
  ).toBeNull();
});
test("new notes require review and can be discarded without losing edits", async ({
  page,
}) => {
  await page.goto(fixture + "?candidate=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await expect(page.getByText("A fresh summary to review.")).toBeVisible();
  const current = page.getByRole("textbox", { name: "Summary", exact: true });
  await current.fill("My carefully edited summary.");
  await page.getByRole("button", { name: "Keep current", exact: true }).click();
  await expect(page.getByText("A fresh summary to review.")).toBeHidden();
  await expect(current).toHaveValue("My carefully edited summary.");
});
test("reviewed notes can replace the current version", async ({ page }) => {
  await page.goto(fixture + "?candidate=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page
    .getByRole("button", { name: "Replace notes", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Summary", exact: true }),
  ).toHaveValue("A fresh summary to review.");
  await expect(
    page.getByRole("heading", { name: "New notes", exact: true }),
  ).toBeHidden();
});
test("evidence review keeps the notes tab and surrounding transcript context", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page.getByRole("button", { name: "0:02", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Notes", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("complementary", { name: "From the transcript" }),
  ).toContainText("Let’s make the first recording easier to start.");
});

test("note evidence retains the generation-time excerpt after a transcript correction", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Transcript at 0:02", exact: true })
    .first()
    .fill("The corrected transcript says something different.");
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page.getByRole("button", { name: "0:02", exact: true }).click();
  const evidence = page.getByRole("complementary", {
    name: "From the transcript",
  });
  await expect(evidence).toContainText(
    "Let’s make the first recording easier to start.",
  );
  await evidence.locator("summary").click();
  await expect(evidence).toContainText(
    "The corrected transcript says something different.",
  );
});

test("Arabic layout uses translated text and RTL tab navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 720, height: 840 });
  await page.goto(fixture + "?lang=ar&dir=rtl&theme=dark");
  await expect(
    page.getByRole("heading", { name: arabic.desktop.meetings, exact: true }),
  ).toBeVisible();
  await page.getByText("Product design review", { exact: true }).click();
  const tab = page.getByRole("tab", {
    name: arabic.workspace.transcript,
    exact: true,
  });
  await tab.focus();
  await tab.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: arabic.workspace.notes, exact: true }),
  ).toBeFocused();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: "artifacts/workspace-arabic.png",
    fullPage: true,
  });
});
test("sidebar navigation also waits for pending transcript saves", async ({
  page,
}) => {
  await page.goto(fixture + "?delaySave=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Transcript at 0:02" })
    .fill("Saved before leaving through the sidebar.");
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Library", exact: true }),
  ).toBeVisible();
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await expect(
    page.getByText("Saved before leaving through the sidebar.", {
      exact: true,
    }),
  ).toBeVisible();
});
test("export sheet exposes content selection without opening a destination", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("option", { name: "MD", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export personal archive" });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("checkbox", { name: "Transcript", exact: true })
    .uncheck();
  await dialog.getByRole("checkbox", { name: "Notes", exact: true }).uncheck();
  await expect(
    dialog.getByRole("button", { name: "Choose where to save…" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("speaker merge undo preserves subsequent transcript edits", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Speakers", exact: true }).click();
  await page.getByRole("button", { name: "Manage speakers" }).click();
  await page
    .getByRole("button", { name: "Merge into…", exact: true })
    .first()
    .click();
  await page.getByRole("option", { name: "Sam", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Merge", exact: true })
    .click();
  await expect(page.getByRole("textbox", { name: "Speaker name" })).toHaveCount(
    1,
  );
  await page.getByRole("tab", { name: "Transcript", exact: true }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Transcript at 0:02" })
    .fill("Keep this correction after undo.");
  await page.getByRole("tab", { name: "Speakers", exact: true }).click();
  await page.getByRole("button", { name: "Undo merge", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Speaker name" })).toHaveCount(
    2,
  );
  await page.getByRole("tab", { name: "Transcript", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "Transcript at 0:02" }),
  ).toHaveValue("Keep this correction after undo.");
});

test("meeting and import setup survive reload with independent defaults", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.evaluate(() =>
    localStorage.setItem(
      "workspace-pending-files",
      JSON.stringify(["/fixtures/pending.wav"]),
    ),
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Record meeting", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Title", exact: true })
    .fill("Monday planning");
  await page.locator(".capture-options > summary").click();
  await page
    .getByRole("button", { name: "Fast transcript", exact: true })
    .click();
  await showEngineOptions(page);
  await expect(
    page.getByRole("button", { name: "Engine", exact: true }),
  ).toContainText("Same as dictation");
  await page
    .getByRole("button", { name: "Import audio", exact: true })
    .first()
    .click();
  await expect(page.getByText("pending.wav", { exact: false })).toBeVisible();
  await showEngineOptions(page);
  await expect(
    page.getByRole("button", { name: "Engine", exact: true }),
  ).toContainText("Qwen3");
  await page.reload();
  await page
    .getByRole("button", { name: "Record meeting", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Title", exact: true }),
  ).toHaveValue("Monday planning");
  await page.locator(".capture-options > summary").click();
  await showEngineOptions(page);
  await expect(
    page.getByRole("button", { name: "Engine", exact: true }),
  ).toContainText("Same as dictation");
  await page
    .getByRole("button", { name: "Import audio", exact: true })
    .first()
    .click();
  await expect(page.getByText("pending.wav", { exact: false })).toBeVisible();
});

test("partial import keeps unsuccessful files selected after reload", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.evaluate(() =>
    localStorage.setItem(
      "workspace-pending-files",
      JSON.stringify(["/fixtures/copied.wav", "/fixtures/retry.wav"]),
    ),
  );
  await page.reload();
  await page.getByRole("button", { name: "Import audio", exact: true }).click();
  await page.getByRole("button", { name: "Transcribe", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Library", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Import audio", exact: true }).click();
  await expect(page.getByText("retry.wav", { exact: false })).toBeVisible();
  await expect(page.getByText("copied.wav", { exact: false })).toBeHidden();
});

test("managed draft recovery restores an edit before autosave committed", async ({
  page,
}) => {
  await page.goto(fixture + "?delaySave=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Transcript at 0:02" })
    .fill("Recovered from the managed draft store.");
  await page.waitForFunction(() =>
    localStorage
      .getItem("fixture-db-draft-one")
      ?.includes("Recovered from the managed draft store."),
  );
  await page.reload();
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await expect(
    page.getByText("Recovered from the managed draft store.", { exact: true }),
  ).toBeVisible();
});

test("unfinished imports are discoverable without browser setup state", async ({
  page,
}) => {
  await page.goto(fixture + "?unfinishedBatch=1");
  await expect(
    page.getByRole("heading", { name: "Unfinished imports" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Resume import" }).click();
  await expect(page.getByText("recovered.wav", { exact: false })).toBeVisible();
});

test("bulk speaker corrections and explicit notes review are available", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "I’ve checked these notes against the transcript",
    })
    .check();
  await expect(
    page.getByRole("checkbox", {
      name: "I’ve checked these notes against the transcript",
    }),
  ).toBeChecked();
  await page.getByRole("tab", { name: "Transcript", exact: true }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page.getByRole("button", { name: "Select all on this page" }).click();
  await page
    .getByRole("button", { name: "Assign speaker", exact: true })
    .click();
  await page.getByRole("option", { name: "Sam", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Speaker", exact: true }).first(),
  ).toContainText("Sam");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await expect(
    page.getByRole("checkbox", {
      name: "I’ve checked these notes against the transcript",
    }),
  ).not.toBeChecked();
});

test("denied capture permissions block recording but do not block imports", async ({
  page,
}) => {
  // Seed the queued import before React's first effect persists the queue.
  // A write between mount and the first paint can otherwise lose the fixture.
  await page.addInitScript(() =>
    localStorage.setItem(
      "workspace-pending-files",
      JSON.stringify(["/fixtures/import.wav"]),
    ),
  );
  await page.goto(fixture + "?deniedCapture=1");
  await page
    .getByRole("button", { name: "Record meeting", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Allow microphone", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start recording", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Import audio", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Transcribe", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Allow microphone", exact: true }),
  ).toBeHidden();
});

test("applying one generated notes section keeps the other notes", async ({
  page,
}) => {
  await page.goto(fixture + "?candidate=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Replace this section only: Summary",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Summary", exact: true }),
  ).toHaveValue("A fresh summary to review.");
  await expect(
    page.getByRole("textbox", { name: "Action item", exact: true }),
  ).toHaveValue("Bring revised screens to the next review.");
});

test("export preview switches between original text and saved edits", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Transcript at 0:02" })
    .fill("Edited for export.");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("option", { name: "JSON", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export personal archive" });
  await expect(dialog.locator("pre")).toContainText(
    '"text": "Edited for export."',
  );
  await dialog.getByRole("checkbox", { name: "Export original text" }).check();
  await expect(dialog.locator("pre")).not.toContainText(
    '"text": "Edited for export."',
  );
  await expect(dialog.locator("pre")).toContainText(
    '"text": "Let’s make the first recording easier to start."',
  );
});

for (const format of ["wav", "mp3", "m4a", "flac", "ogg"]) {
  test(`playback loads and plays the ${format} audio fixture`, async ({
    page,
  }) => {
    await page.goto(fixture + `?audio=${format}`);
    await page.getByText("Product design review", { exact: true }).click();
    await page.waitForFunction(() => {
      const audio = document.querySelector("audio");
      return (
        audio &&
        Number.isFinite(audio.duration) &&
        audio.duration > 0 &&
        !audio.error
      );
    });
    await page.locator("audio").evaluate(async (audio: HTMLAudioElement) => {
      await audio.play();
    });
    await page.waitForFunction(
      () => (document.querySelector("audio")?.currentTime ?? 0) > 0.1,
    );
    await page
      .locator("audio")
      .evaluate((audio: HTMLAudioElement) => audio.pause());
  });
}

test("four-hour transcript renders bounded pages and records editing latency", async ({
  page,
}, testInfo) => {
  await page.goto(fixture + "?long=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await expect(page.locator(".ws-segment")).toHaveCount(100);
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  const measurements = await page
    .locator(".ws-segment textarea")
    .first()
    .evaluate(async (input: HTMLTextAreaElement) => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!;
      const samples: number[] = [];
      for (let index = 0; index < 12; index++) {
        const start = performance.now();
        setter.call(input, `Performance edit ${index}`);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        samples.push(performance.now() - start);
      }
      return {
        fixture_hours: 4,
        turns: 6000,
        samples_ms: samples,
        p95_ms: [...samples].sort((a, b) => a - b)[
          Math.ceil(samples.length * 0.95) - 1
        ],
        scope:
          "Synthetic transcript edit-to-two-animation-frames; excludes native inference and actual four-hour media playback.",
      };
    });
  await testInfo.attach("editing-performance.json", {
    body: JSON.stringify(measurements, null, 2),
    contentType: "application/json",
  });
  await expect(page.locator(".ws-segment textarea").first()).toHaveValue(
    "Performance edit 11",
  );
  expect(measurements.p95_ms).toBeLessThan(250);
});

test("model settings remain usable while runtime health fails", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(fixture + "?runtimeFailure=1");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  expect(errors).toEqual([]);
  await page.getByRole("tab", { name: "Engines", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Engines", exact: true }),
  ).toBeVisible();
  // A plain explanation, with the technical detail one click away.
  await expect(
    page.getByText("The local engines couldn’t start.", { exact: false }),
  ).toBeVisible();
  await page.getByText("Details", { exact: true }).first().click();
  await expect(
    page.getByText("Speech runtime: dependency check failed", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText("This build does not include the local AI runtime yet.", {
      exact: false,
    }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Coming up", exact: true }),
  ).toBeVisible();
});

test("Voice typing shows the dictation shortcut once dictation is ready", async ({
  page,
}) => {
  await page.goto(`${fixture}?dictation=ready`);
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  const strip = page.getByRole("button", { name: /^Dictation/ });
  await expect(strip).toContainText("Ready");
  await expect(strip.locator("kbd")).toHaveText("Option + Space");
  await expect(
    page
      .getByRole("region", { name: "Recent dictation" })
      .getByText("Can you send the revised screens before Friday?"),
  ).toBeVisible();
});

test("a tap can make dictation hands-free", async ({ page }) => {
  await page.goto(`${fixture}?dictation=ready&tapToLock`);
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  const strip = page.getByRole("button", { name: /^Dictation/ });
  await expect(strip).toContainText("Hold to talk, or tap for hands-free");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Dictation", exact: true }).click();
  const tap = page.getByRole("switch", { name: "Tap for hands-free" });
  await expect(tap).toBeChecked();
  await tap.focus();
  await page.keyboard.press("Space");
  await expect(tap).not.toBeChecked();
  // It only applies to holding the shortcut.
  await page.getByRole("switch", { name: "Hold to talk" }).focus();
  await page.keyboard.press("Space");
  await expect(tap).toHaveCount(0);
});

test("Calendar entries open one durable note across visits", async ({
  page,
}) => {
  await page.goto(fixture + "?calendar");
  const upcoming = page.getByRole("region", { name: "Coming up" });
  await expect(
    upcoming.locator(".ss-open-event").filter({ hasText: "Team standup" }),
  ).toBeVisible();
  const event = upcoming
    .locator(".ss-open-event")
    .filter({ hasText: "Design review" });
  await event.click();
  const draft = page.getByRole("textbox", { name: "Your notes" });
  await draft.fill("Ask about timelines");
  await expect(
    page.getByRole("button", { name: "Record this meeting" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await event.click();
  await expect(draft).toHaveValue("Ask about timelines");
});
test("Home opens calendar setup", async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Add calendar" }).click();
  await expect(
    page.getByRole("tab", { name: "Meetings & notes" }),
  ).toHaveAttribute("aria-selected", "true");
});
test("New notes need no calendar or audio, and can be restored", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByRole("textbox", { name: "Your notes" }).fill("Private prep");
  await page.locator(".ws-note-more summary").click();
  await page.getByRole("button", { name: "Move to Trash" }).click();
  await page.getByRole("button", { name: "Trash", exact: true }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByText("Untitled meeting", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your notes" })).toHaveValue(
    "Private prep",
  );
});

test("a new meeting is named after the calendar meeting going on", async ({
  page,
}) => {
  await page.goto(`${fixture}?calendar`);
  await page.getByRole("button", { name: "Record meeting" }).first().click();
  await expect(page.getByLabel("Title")).toHaveValue("Team standup");
});

test("Meetings & notes settings connect and disconnect the calendar", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("tab", { name: "Meetings & notes", exact: true })
    .click();
  await page.getByRole("button", { name: "Connect calendar" }).click();
  await expect(
    page.getByRole("switch", { name: "Remind me before meetings" }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Disconnect calendar" }).click();
  await expect(
    page.getByRole("button", { name: "Connect calendar" }),
  ).toBeVisible();
});

test("asking across meetings answers with sources that open the moment", async ({
  page,
}) => {
  await page.goto(fixture);
  const box = page.getByLabel("Ask about your meetings");
  await expect(box).toBeVisible();
  await page.keyboard.press("Meta+k");
  await expect(box).toBeFocused();
  await box.fill("Who is bringing the screens?");
  await box.press("Enter");
  const panel = page.getByRole("region", { name: "Ask your meetings" });
  await expect(panel).toContainText(
    "Sam is bringing the revised screens to Friday’s review",
  );
  // The [p1] marker becomes a numbered citation.
  await expect(panel).not.toContainText("[p1]");
  await panel
    .getByRole("button", { name: /^Open Product design review/ })
    .click();
  await expect(page.getByRole("tab", { name: "Transcript" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("Command-K asks from inside a transcript", async ({ page }) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await expect(
    page.getByRole("article", { name: "Product design review" }),
  ).toBeVisible();
  await page.keyboard.press("Meta+k");
  await expect(page.getByLabel("Ask about your meetings")).toBeFocused();
});

test("asking without a notes engine says how to get one", async ({ page }) => {
  await page.goto(`${fixture}?askNoEngine`);
  const box = page.getByLabel("Ask about your meetings");
  await box.fill("Who is bringing the screens?");
  await box.press("Enter");
  await expect(
    page.getByText("Answers come from the notes engine", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Get the notes engine" }).click();
  await expect(
    page.getByRole("tab", { name: "Meetings & notes" }),
  ).toHaveAttribute("aria-selected", "true");
});

test("a recipe writes a follow-up from the meeting, with its sources", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  const recipes = page.getByRole("region", { name: "Write from this meeting" });
  await expect(recipes.getByRole("button", { name: "Recipe" })).toContainText(
    "Follow-up email",
  );
  await recipes.getByRole("button", { name: "Write", exact: true }).click();
  await expect(
    recipes.getByText("Sam brings the revised screens"),
  ).toBeVisible();
  await expect(
    recipes
      .getByRole("button", { name: /^Open Product design review/ })
      .first(),
  ).toBeVisible();
  await expect(recipes.getByRole("button", { name: "Copy" })).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-recipe")),
  ).toBe('["follow_up_email",["one"]]');
});

test("Private notes stay out of external sharing and drafts require review", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page
    .getByRole("textbox", { name: "Your notes" })
    .fill("private canary");
  await expect(page.getByRole("button", { name: /Share notes/ })).toHaveCount(
    0,
  );
  const recipes = page.getByRole("region", { name: "Write from this meeting" });
  await recipes.getByRole("button", { name: "Write", exact: true }).click();
  await expect(
    recipes.getByRole("button", { name: /Copy/ }).first(),
  ).toBeVisible();
  await expect(recipes.getByRole("button", { name: /Send|Share/ })).toHaveCount(
    0,
  );
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-share")),
  ).toBeNull();
});

test("Ask can recap the past week of meetings", async ({ page }) => {
  await page.goto(fixture + "?recentMeeting");
  await page.getByRole("button", { name: "Recap my week" }).click();
  await expect(
    page.getByText("This week the team agreed", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText("covers only part of", { exact: false }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-recipe")),
  ).toBe('["weekly_recap",["one"]]');
});

test("asking explains when there is no cited answer", async ({ page }) => {
  await page.goto(fixture);
  const box = page.getByLabel("Ask about your meetings");
  await box.fill("What is the budget?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    page.getByText(
      "No answer with supporting sources. Try a more specific question or check the selected meetings.",
    ),
  ).toBeVisible();
});

test("Voice typing asks to finish dictation setup when it isn't ready", async ({
  page,
}) => {
  await page.goto(`${fixture}?dictation=setup`);
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  const strip = page.getByRole("button", { name: /^Dictation/ });
  await expect(strip).toContainText("Not set up yet");
  await expect(strip.locator("kbd")).toHaveCount(0);
});

test("Voice typing shows today's dictation and the latest dictations", async ({
  page,
}) => {
  await page.goto(`${fixture}?dictation=ready`);
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  const summary = page.getByRole("region", { name: "Recent dictation" });
  await expect(summary).toContainText("Words today");
  await expect(summary).toContainText("42");
  await expect(summary).toContainText("4 days");
  await expect(
    summary.getByText("Can you send the revised screens before Friday?"),
  ).toBeVisible();
  await expect(
    summary.getByRole("button", { name: "Copy original" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Dictation/ })).toContainText(
    "Hold to talk",
  );
});

test("Voice typing offers on-device AI cleanup once", async ({ page }) => {
  await page.goto(`${fixture}?dictation=ready&cleanupSuggestion`);
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  const card = page.getByRole("region", { name: "Clean up every dictation" });
  await expect(card).toContainText("Apple Intelligence");
  await card.getByRole("button", { name: "Not now" }).click();
  await expect(card).toBeHidden();
});

test("a cleaned-up dictation can show the text before cleanup", async ({
  page,
}) => {
  await page.goto(`${fixture}?dictation=ready`);
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  await page
    .getByRole("region", { name: "Recent dictation" })
    .getByText("Can you send the revised screens before Friday?")
    .click();
  const show = page.getByRole("button", { name: "Show original" });
  await show.click();
  await expect(page.getByLabel("Text before AI cleanup")).toHaveText(
    "can you send the revised screens before friday",
  );
  await page.getByRole("button", { name: "Hide original" }).click();
  await expect(page.getByLabel("Text before AI cleanup")).toBeHidden();
});

test("a dictation can teach the dictionary a spelling", async ({ page }) => {
  await page.goto(`${fixture}?dictation=ready`);
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  await page
    .getByRole("region", { name: "Recent dictation" })
    .getByText("Can you send the revised screens before Friday?")
    .click();
  await page.getByRole("button", { name: "Add to dictionary" }).click();
  await page.getByLabel("Heard as").fill("sam");
  await page.getByLabel("Write as").fill("Sam");
  await page.getByLabel("Always replace this phrase").check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Added as a replacement")).toBeVisible();
  await expect(page.getByLabel("Heard as")).toBeHidden();
});

test("the dictionary keeps replacements, snippets and multi-word names", async ({
  page,
}) => {
  await page.goto(`${fixture}?dictation=ready`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Dictionary", exact: true }).click();

  await page.getByPlaceholder("Add a word or name").fill("Charge Bee");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Remove Charge Bee" }),
  ).toBeVisible();

  await page.getByLabel("When I say").fill("gonna");
  await page.getByLabel("Write", { exact: true }).fill("going to");
  await page.getByLabel("Write", { exact: true }).press("Enter");
  const replacements = page.getByRole("list", { name: "Replacements" });
  await expect(replacements).toContainText("gonna→going to");

  await page.getByLabel("Snippet phrase").fill("my address");
  await page.getByLabel("Snippet text").fill("1 Infinite Loop\nCupertino");
  await page.getByRole("button", { name: "Add snippet" }).click();
  await expect(page.getByRole("list", { name: "Snippets" })).toContainText(
    "1 Infinite Loop ⏎ Cupertino",
  );

  await page.getByRole("button", { name: "Remove gonna" }).click();
  await expect(replacements).toBeHidden();
});

test("a finished meeting opens on notes the person can write", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await expect(page.getByRole("tab", { name: "Notes" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await notes.fill("- Ship Friday");
  await notes.press("End");
  await notes.press("Enter");
  await notes.pressSequentially("Ask Sam");
  await expect(notes).toHaveValue("- Ship Friday\n- Ask Sam");
  // Saved apart from the document, so it survives a reload.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fixture-notes-one")))
    .toBe("- Ship Friday\n- Ask Sam");
  await page.reload();
  await page.getByText("Product design review", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your notes" })).toHaveValue(
    "- Ship Friday\n- Ask Sam",
  );
});

test("Enhance keeps the person's points apart from AI notes", async ({
  page,
}) => {
  await page.goto(`${fixture}?userNote`);
  await page.getByText("Product design review", { exact: true }).click();
  const mine = page.locator('.ws-note-item[data-origin="user"]');
  await expect(mine).toContainText("You wrote this");
  await expect(mine.getByRole("textbox")).toHaveValue(
    "Check the empty state copy before Friday.",
  );
  await expect(mine.locator(".ws-citations button")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Regenerate", exact: true }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "Your notes" }).fill("- Ship Friday");
  await expect(
    page.getByRole("button", { name: "Enhance notes" }),
  ).toBeVisible();
});

test("meeting setup can capture just the running call app", async ({
  page,
}) => {
  await page.goto(`${fixture}?callApp`);
  await page.getByRole("button", { name: "Record meeting" }).first().click();
  const source = page.getByLabel("Capture audio from");
  await expect(source).toBeVisible();
  // The app-wide switch lives in Settings, not in every meeting's setup.
  await expect(page.getByText("Offer notes for calls")).toBeHidden();
});

test("on-device claims give way when AI cleanup uses a cloud provider", async ({
  page,
}) => {
  await page.goto(fixture + "?dictation=ready");
  await expect(page.getByText("Everything stays on this device")).toBeVisible();
  await expect(page.getByText("Runs on your device")).toBeVisible();

  await page.goto(fixture + "?dictation=ready&cloudCleanup");
  await expect(page.getByText("AI cleanup uses OpenAI")).toBeVisible();
  await expect(page.getByText("Runs on your device")).toBeHidden();
  // Meetings and their notes still run locally.
  await page.getByText("Product design review", { exact: true }).click();
  await expect(
    page.locator(".ws-transcript > p.ws-meta").first(),
  ).toContainText("Everything stays on this device");
});

test("a new meeting opens on your notes, and the bar can reopen them", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Record meeting" }).first().click();
  await page.getByLabel("Title").fill("Design sync");
  await page
    .getByRole("button", { name: "Start recording", exact: true })
    .click();
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await expect(notes).toBeFocused();
  await notes.pressSequentially("- Ship the new home");
  await page.getByRole("button", { name: "Back" }).first().click();
  await page.getByRole("button", { name: "Open notes", exact: true }).click();
  await expect(notes).toHaveValue("- Ship the new home");
  // It took focus once; reopening leaves focus where you put it.
  await expect(notes).not.toBeFocused();
});

test("meeting setup offers a heads-up for the people on the call", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Record meeting" }).first().click();
  await page.locator(".capture-options > summary").click();
  await expect(
    page.getByRole("button", { name: "Copy a heads-up message" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("tab", { name: "Meetings & notes", exact: true })
    .click();
  await expect(page.getByText("Reminder to tell people")).toBeVisible();
  await expect(page.getByText("Offer notes for calls")).toBeVisible();
});

test("keyboard users land in an opened transcript and its evidence", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await expect(
    page.getByRole("article", { name: "Product design review" }),
  ).toBeFocused();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page.getByRole("button", { name: "0:02", exact: true }).click();
  const evidence = page.getByRole("complementary", {
    name: "From the transcript",
  });
  await expect(evidence).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(evidence).toBeHidden();
});

test("collapsed settings sections keep their controls out of reach", async ({
  page,
}) => {
  await page.goto(`${fixture}?dictation=ready`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Dictation", exact: true }).click();
  const space = page.getByRole("switch", { name: "Add space after pasting" });
  await expect(space).toHaveCount(0);
  await page.getByRole("button", { name: "Transcription" }).click();
  await expect(space).toHaveCount(1);
});

test("AI apps can be let in to read the library", async ({ page }) => {
  await page.goto(`${fixture}?dictation=ready`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Privacy & storage" }).click();
  const share = page.getByRole("switch", {
    name: "Let AI apps read your library",
  });
  await expect(share).not.toBeChecked();
  await expect(page.locator("pre")).toHaveCount(0);
  await share.focus();
  await page.keyboard.press("Space");
  await expect(share).toBeChecked();
  await expect(page.locator("pre")).toContainText('"--mcp"');
  await expect(
    page.getByText("AI apps you connect can read your library", {
      exact: false,
    }),
  ).toBeVisible();
});

test("clicking a switch's visible track toggles it", async ({ page }) => {
  await page.goto(`${fixture}?dictation=ready`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Privacy & storage" }).click();
  const share = page.getByRole("switch", {
    name: "Let AI apps read your library",
  });
  // The checkbox itself is visually hidden; people click the track.
  const track = share.locator("xpath=following-sibling::span");
  await expect(share).not.toBeChecked();
  await track.click();
  await expect(share).toBeChecked();
  await track.click();
  await expect(share).not.toBeChecked();
});

test("documents can be filed in folders and the Library filtered by them", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("button", { name: "Folder", exact: true }).click();
  await page.getByRole("option", { name: "New folder…" }).click();
  await page.getByLabel("Folder name").fill("Acme");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Folder", exact: true }),
  ).toContainText("Acme");
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Folder", exact: true }).click();
  await page.getByRole("option", { name: "Acme" }).click();
  const rows = page.locator(".ws-document-row");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Product design review");
  await expect(rows).toContainText("Acme");
});

test("a meeting keeps a record of how people were told", async ({ page }) => {
  await page.goto(`${fixture}?consent`);
  await page.getByText("Product design review", { exact: true }).click();
  await expect(page.locator(".ws-consent-record")).toHaveText(
    "Recorded your mic and Zoom · Reminder to tell people shown",
  );
});

test("Home separates dictations from meeting work", async ({ page }) => {
  await page.goto(fixture + "?dictation=ready");
  await expect(
    page.getByRole("region", { name: "Needs attention", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Recent dictation" }),
  ).toHaveCount(0);
  await expect(
    page.locator(".ws-document-row", { hasText: "Note to Sam" }),
  ).toHaveCount(0);
});

test("Home surfaces recovery work and opens the filtered Library", async ({
  page,
}) => {
  await page.goto(fixture);
  const recovery = page.getByRole("region", {
    name: "Needs attention",
    exact: true,
  });
  await expect(
    recovery.getByText("Research interview — Elena", { exact: true }),
  ).toBeVisible();
  await recovery.getByRole("button", { name: "See all" }).click();
  await expect(
    page.getByRole("button", { name: "Needs attention", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByText("Research interview — Elena", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Product design review", { exact: true }),
  ).toBeHidden();
});

test("AI cleanup settings offer the command shortcut", async ({ page }) => {
  await page.goto(`${fixture}?dictation=ready&cleanup=1`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "AI writing", exact: true }).click();
  await expect(
    page.getByText("Command shortcut", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Select text and say how to change it, or say what to write.",
    ),
  ).toBeVisible();
});

test("settings has eight sections as tabs, with each control in one place", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const tabs = page.getByRole("tablist", { name: "Settings" }).getByRole("tab");
  await expect(tabs).toHaveText([
    "General",
    "Dictation",
    "AI writing",
    "Dictionary",
    "Meetings & notes",
    "Audio",
    "Engines",
    "Privacy & storage",
  ]);
  await expect(page.getByRole("tab", { name: "General" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Arrow keys move between sections.
  await page.getByRole("tab", { name: "Dictation" }).focus();
  await page.keyboard.press("ArrowDown");
  const ai = page.getByRole("tab", { name: "AI writing" });
  await expect(ai).toBeFocused();
  await expect(ai).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toBeVisible();
  // Styles show even before AI cleanup is on.
  await expect(page.getByText("Styles", { exact: true })).toBeVisible();
  // The notes engine is only under Meetings & notes, not Engines too.
  await page.getByRole("tab", { name: "Engines", exact: true }).click();
  await expect(page.getByText("More dictation engines")).toHaveCount(0);
  await page.getByRole("tab", { name: "Privacy & storage" }).click();
  await expect(page.getByText("What leaves this device")).toBeVisible();
});

test("unreviewed languages stay hidden until preview languages is on", async ({
  page,
}) => {
  await page.goto(fixture + "?dictation=ready");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "General", exact: true }).click();
  const language = page.getByRole("button", { name: "English (English)" });
  await language.click();
  await expect(page.getByRole("option")).toHaveText(["English (English)"]);
  await page.keyboard.press("Escape");

  const preview = page.getByRole("switch", { name: "Preview languages" });
  await preview.focus();
  await page.keyboard.press("Space");
  await expect(preview).toBeChecked();
  await language.click();
  await expect(
    page.getByRole("option", { name: "日本語 (Japanese) · Preview" }),
  ).toBeVisible();
  await expect(page.getByRole("option")).toHaveCount(17);
});

test("a template's own sections show in the notes", async ({ page }) => {
  await page.goto(fixture + "?template");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Blockers", exact: true }),
  ).toBeVisible();
  // Standups don't track decisions.
  await expect(
    page.getByRole("heading", { name: "Decisions", exact: true }),
  ).toHaveCount(0);
  const blocker = page.getByRole("textbox", { name: "Blockers" });
  await expect(blocker).toHaveValue(
    "Waiting on the final copy for the first screen.",
  );
  // Template sections are edited like any other.
  await blocker.fill("Copy is ready.");
  await expect(blocker).toHaveValue("Copy is ready.");
  await expect(page.getByLabel("Notes template")).toContainText("Standup");
});

test("regenerating notes can switch template", async ({ page }) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page.getByLabel("Notes template").click();
  await page.getByRole("option", { name: "Customer call" }).click();
  await page.getByRole("button", { name: "Regenerate", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("fixture-retry") || "{}")
            .notesTemplate,
      ),
    )
    .toBe("customer_call");
});

test("meeting setup asks which template the notes follow", async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Record meeting" }).first().click();
  // Only notes have a template.
  await expect(page.getByLabel("Notes template")).toHaveCount(0);
  await page.locator(".capture-options > summary").click();
  await page.getByRole("button", { name: "Transcript + notes" }).click();
  await showEngineOptions(page);
  await expect(page.getByLabel("Notes template")).toBeVisible();
});

for (const [section, label] of [
  ["summary", "Summary"],
  ["decisions", "Decisions"],
  ["actions", "Action items"],
] as const) {
  test(`regenerating only ${section} preserves the other notes`, async ({
    page,
  }) => {
    await page.goto(fixture + "?sectionGeneration");
    await page.getByText("Product design review", { exact: true }).click();
    await page.getByRole("tab", { name: "Notes", exact: true }).click();
    await page
      .getByRole("button", { name: `Regenerate: ${label}`, exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            JSON.parse(localStorage.getItem("fixture-retry") || "{}")
              .notesSection,
        ),
      )
      .toBe(section);
    await page.getByText("Product design review", { exact: true }).click();
    await page.getByRole("tab", { name: "Notes", exact: true }).click();
    const review = page.getByRole("region", {
      name: "New notes",
      exact: true,
    });
    await expect(review.getByRole("heading", { level: 3 })).toHaveCount(1);
    await expect(
      review.getByRole("heading", { name: label, exact: true }),
    ).toBeVisible();
    await expect(
      review.getByRole("button", {
        name: "Replace notes",
        exact: true,
      }),
    ).toHaveCount(0);
    await review
      .getByRole("button", {
        name: `Replace this section only: ${label}`,
        exact: true,
      })
      .click();
    const valueLabel = section === "actions" ? "Action item" : label;
    await expect(
      page.getByRole("textbox", { name: valueLabel, exact: true }).first(),
    ).toHaveValue("New section result");
    if (section !== "actions")
      await expect(
        page.getByRole("textbox", { name: "Action item", exact: true }),
      ).toHaveValue("Bring revised screens to the next review.");
    if (section !== "summary")
      await expect(
        page.getByRole("textbox", { name: "Summary", exact: true }),
      ).toHaveValue("The team discussed simplifying the first recording.");
  });
}

test("Hinglish uses a fixed mixed preset, supports both alternatives and leaves imports alone", async ({
  page,
}) => {
  await page.goto(fixture);
  await page
    .getByRole("button", { name: "Record meeting", exact: true })
    .click();
  await page.locator(".capture-options > summary").click();
  await page.getByRole("button", { name: "Hinglish · Flex" }).click();
  const selection = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem("workspace-workflow-options")!),
    );
  await expect
    .poll(async () => (await selection()).meeting)
    .toMatchObject({ language: "hi", speakers: true, model: "indic-flex" });
  await expect(page.locator(".mixed-setup")).toContainText("Nemotron 3");
  await showEngineOptions(page);
  for (const [label, model] of [
    ["Maya Transcribe", "maya"],
    ["Trelis Whisper Hinglish", "trelis"],
  ]) {
    await page.getByRole("button", { name: "Engine", exact: true }).click();
    await page.getByRole("option", { name: label }).click();
    await expect
      .poll(async () => (await selection()).meeting)
      .toMatchObject({ language: "hi", speakers: true, model });
  }
  expect((await selection()).import.model).toBe("qwen3-asr");
  await page
    .getByRole("button", { name: "Fast transcript", exact: true })
    .click();
  await expect
    .poll(async () => (await selection()).meeting.language)
    .toBe("auto");
});

test("voice permissions stay inside the notebook and can be left immediately", async ({
  page,
}) => {
  await page.goto(fixture + "?dictation=setup");
  await expect(
    page.getByRole("heading", { name: "Meetings", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  const strip = page.getByRole("button", { name: /^Dictation/ });
  await expect(strip).toContainText("Finish setup");
  await strip.click();
  await expect(
    page.getByRole("button", { name: "Home", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to meetings" }).click();
  await expect(page.getByRole("heading", { name: "Coming up" })).toBeVisible();
});

test("Home keeps the unsubmitted paste on Escape and search focuses Library", async ({
  page,
}) => {
  await page.goto(fixture);
  const toggle = page.getByRole("button", { name: "Paste transcript" });
  await toggle.click();
  const input = page.getByRole("textbox", { name: "Paste transcript" });
  await expect(input).toBeFocused();
  await input.fill("Sample transcript");
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await toggle.click();
  await expect(input).toHaveValue("Sample transcript");
  await page.keyboard.press("Control+Shift+f");
  await expect(page.locator(".ws-search input")).toBeFocused();
});

test("app startup keeps preinstalled speech models out of meeting onboarding", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1060, height: 780 });
  await page.goto(fixture + "?dictation=setup&startup=fresh");
  const home = page.getByRole("button", { name: "Open Home" });
  await expect(home).toBeVisible();
  await page.screenshot({ path: "artifacts/workspace-welcome.png" });
  await expect(
    page.getByRole("button", { name: "Explore a meeting" }),
  ).toBeVisible();
  await home.click();
  await expect(page.getByRole("heading", { name: "Coming up" })).toBeVisible();
  await expect(page.locator(".first-light")).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Recent", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Dictation is off")).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-model-probe",
    "yes",
  );
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-requested",
    "yes",
  );
});

test("keyboard search finds transcript text without starting playback", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Transcript", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page
    .getByRole("textbox", { name: "Transcript at 0:02" })
    .press("Control+f");
  const find = page.getByRole("textbox", { name: "Find", exact: true });
  await expect(find).toBeFocused();
  await find.fill("screens");
  await find.press("Enter");
  await expect(page.locator(".ws-segment[data-find-current]")).toHaveCount(1);
  await find.press("Escape");
  await expect(find).toHaveValue("");
  await expect(page.locator(".ws-segment[data-find-current]")).toHaveCount(0);
});

test("voice practice and recent history stay reachable in a compact window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto(fixture + "?dictation=ready&theme=dark");
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  const practice = page.getByRole("button", { name: "Try your shortcut" });
  await expect(practice).toBeVisible();
  await page.screenshot({ path: "artifacts/workspace-voice.png" });
  await practice.click();
  await expect(
    page.getByRole("button", { name: "Back to meetings" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "All dictations", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Dictations", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("Home recovers from lost grants, registration errors and missing voice files", async ({
  page,
}) => {
  await page.goto(fixture + "?dictation=ready&startup=returning");
  const guide = page.locator(".first-light");
  const warning = page
    .locator(".fn-hint")
    .filter({ hasText: "Finish voice typing setup" });
  await expect(warning).toContainText("Accessibility");
  async function probe(
    granted: boolean,
    failKeys = false,
    missingModel = false,
  ) {
    await page.evaluate(
      ({ granted, failKeys, missingModel }) => {
        Object.assign(document.body.dataset, {
          granted: granted ? "yes" : "",
          failKeys: failKeys ? "yes" : "",
          missingModel: missingModel ? "yes" : "",
        });
        window.dispatchEvent(new Event("focus"));
      },
      { granted, failKeys, missingModel },
    );
  }
  await probe(true, true);
  await expect(warning).toContainText("Shortcut registration failed");
  await probe(true);
  await expect(warning).toHaveCount(0);
  await probe(true, false, true);
  await expect(guide).toHaveCount(0);
  await expect(warning).toContainText("Choose a downloaded voice model");
  await probe(true);
  await expect(warning).toHaveCount(0);
  await probe(false);
  await expect(warning).toContainText("Accessibility");
  await warning.getByRole("button", { name: "Review setup" }).click();
  await expect(
    page.getByRole("region", { name: "First light setup" }),
  ).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-requested",
    "yes",
  );
});

test("empty Home opens its sample without requesting microphone access", async ({
  page,
}) => {
  await page.goto(fixture + "?startup=returning&empty=1&dictation=setup");
  await page.getByRole("button", { name: "Create sample meeting" }).click();
  await expect(
    page.getByText(/move the launch from Friday to Monday/i).first(),
  ).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-requested",
    "yes",
  );
});

test("the folder shortcut prompt opens filing only on explicit creation", async ({
  page,
}) => {
  await page.goto(fixture + "?startup=returning&empty=1&dictation=setup");
  await expect(page.getByRole("heading", { name: "Coming up" })).toBeVisible();
  await expect(page.getByText("No folder shortcuts yet")).toHaveCount(0);
  await page.getByRole("button", { name: "Folders", exact: true }).click();
  await page.getByRole("button", { name: "Create and file a note" }).click();
  await expect(
    page.getByText("New folder…", { exact: true }).first(),
  ).toBeVisible();
});

test("First light follows external authorization and goes directly to voice practice", async ({
  page,
}) => {
  await page.goto(fixture + "?startup=returning&dictation=ready");
  await page.getByRole("button", { name: "Voice typing", exact: true }).click();
  const guide = page.locator(".first-light");
  await expect(guide.getByText("Let your Mac listen.")).toBeVisible();
  await guide.getByRole("button", { name: /Accessibility/ }).click();
  await expect(guide.getByText("Put words at your cursor.")).toBeVisible();
  await page.evaluate(() => {
    Object.assign(document.body.dataset, { granted: "yes", failKeys: "yes" });
    window.dispatchEvent(new Event("focus"));
  });
  await expect(guide.getByText("Choose your key.")).toBeVisible();
  await expect(guide).not.toHaveClass(/dancing/);
  await page.evaluate(() => {
    delete document.body.dataset.failKeys;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".morning textarea")).toBeFocused();
  await expect(guide).not.toHaveClass(/dancing/);
  await expect(page.locator(".voice-practice textarea")).toBeVisible();
});

test("Morning light follows a practice take, keeps typed text and ignores dictation elsewhere", async ({
  page,
}) => {
  await page.goto(fixture + "?dictation=ready&clipboard");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Voice typing").click();
  await button("Try your shortcut").click();
  const pad = page.locator(".morning textarea");
  await expect(pad).toBeFocused();
  await expect(page.locator(".ml-hint kbd")).toHaveText(["Option", "Space"]);
  await pad.fill("First draft.");
  await button("Shortcut & mic").click();
  await expect(
    page.getByRole("switch", { name: "Hold to talk" }),
  ).toBeVisible();
  await button("Done").click();
  await expect(pad).toBeFocused();
  await expect(pad).toHaveValue("First draft.");
  const phase = (name: string) =>
    page.evaluate((detail) => {
      window.dispatchEvent(new CustomEvent("practice-fixture", { detail }));
    }, name);
  const title = page.locator(".morning h1");
  await phase("recording");
  await expect(title).toHaveText("Listening…");
  await phase("transcribing");
  await expect(title).toHaveText("Typing…");
  await phase("empty");
  await expect(title).toHaveText("No speech heard.");
  await expect(page.locator(".morning .first-light")).not.toHaveClass(
    /dancing/,
  );
  await phase("recording");
  await phase("locked");
  await expect(page.locator(".ml-hint")).toContainText("to finish");
  await phase("success");
  // A clipboard-only success doesn't prove that insertion worked.
  await expect(page.getByText(/No text arrived/)).toBeVisible();
  await expect(page.locator(".morning .first-light")).not.toHaveClass(
    /dancing/,
  );
  await expect(pad).toHaveValue("First draft.");
  await button("Clear").click();
  await expect(pad).toBeFocused();
  await expect(pad).toHaveValue("");
  await button("Recent").focus();
  await phase("recording");
  await phase("success");
  await expect(title).toHaveText("Say something.");
  await button("Recent").click();
  await expect(button("All dictations")).toBeVisible();
});

test("Voice typing fills the pane through setup and practice with the sidebar open or collapsed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1214, height: 794 });
  await page.goto(fixture + "?startup=returning&dictation=ready&empty=1");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Voice typing");
  const scene = page.locator(".first-light");
  const fills = async () => {
    await expect(scene).toBeVisible();
    await expect
      .poll(async () =>
        scene.evaluate((el) => {
          const main = el.closest("main")!;
          const pane = main.getBoundingClientRect(),
            area = el.getBoundingClientRect();
          return [
            area.x - pane.x,
            area.y - pane.y,
            pane.right - area.right,
            pane.bottom - area.bottom,
            main.scrollWidth - main.clientWidth,
            getComputedStyle(el).borderRadius,
            getComputedStyle(el).boxShadow,
          ];
        }),
      )
      .toEqual([0, 0, 0, 0, 0, "0px", "none"]);
  };
  await fills();
  await click("Toggle sidebar");
  await fills();
  await page.evaluate(() => {
    document.body.dataset.granted = "yes";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.locator(".morning textarea")).toBeFocused();
  await fills();
  await page.setViewportSize({ width: 820, height: 620 });
  await click("Toggle sidebar");
  await fills();
  await click("Shortcut & mic");
  await fills();
});
