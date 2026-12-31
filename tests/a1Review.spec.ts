import { test, expect, type Page } from "@playwright/test";

const fixture = "/playwright/workspace-fixture.html?";
const notes = (page: Page) => page.getByRole("textbox", { name: "Your notes" });
const review = async (page: Page, flags = "") => {
  await page.goto(fixture + flags);
  await page
    .getByText("Product design review", { exact: true })
    .first()
    .click();
};

test("an open action leads to the exact spoken turn and a private editable draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await review(page, "clipboard");
  const lead = page.getByRole("region", { name: "Follow-up", exact: true });
  await expect(lead).toBeInViewport();
  await expect(lead).toContainText("Bring revised screens");
  const editor = notes(page);
  await editor.fill("Private reminder");
  await expect(page.locator(".ws-save-state")).toHaveAttribute(
    "data-save",
    "saving",
  );
  const opener = lead.getByRole("button", { name: /Sam.*0:09.*Check source/ });
  await opener.focus();
  await opener.press("Enter");
  const panel = page.getByRole("complementary", {
    name: "From the transcript",
  });
  await expect(panel).toBeFocused();
  await expect(panel).toContainText("I’ll bring the revised screens");
  await expect(
    panel.getByRole("button", { name: "Play evidence" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await opener.click();
  await panel.getByRole("button", { name: "View in transcript" }).click();
  const turn = page.locator(".ws-segment[data-passage]");
  await expect(turn).toBeFocused();
  await expect(turn).toContainText("revised screens");
  await turn.getByRole("button", { name: "Check source" }).click();
  await panel.getByRole("button", { name: "Draft follow-up" }).click();
  const draft = panel.getByRole("textbox", { name: "Follow-up draft" });
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue(/I’ll bring the revised screens/);
  await expect(draft).not.toHaveValue(/Private reminder|first recording/);
  await draft.fill("Could you confirm Friday?");
  await draft.press("Escape");
  await expect(panel).toBeFocused();
  await panel.getByRole("button", { name: "Draft follow-up" }).click();
  await expect(draft).toHaveValue("Could you confirm Friday?");
  const body = page.locator("body");
  await expect(body).not.toHaveAttribute("data-copied", /.+/);
  await panel.getByRole("button", { name: "Copy draft" }).click();
  await expect(body).toHaveAttribute(
    "data-copied",
    "Could you confirm Friday?",
  );
  await panel.getByRole("button", { name: "Keep in my notes" }).click();
  await expect(editor).toHaveValue(
    "Private reminder\n\nCould you confirm Friday?",
  );
  await expect(editor).toBeFocused();
  await expect(page.locator(".ws-save-state")).toHaveAttribute(
    "data-save",
    "saved",
  );
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fixture-notes-one")))
    .toBe("Private reminder\n\nCould you confirm Friday?");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fixture-recipe")))
    .toBeNull();
});

test("corrected turns keep earlier wording visible without offering it as a fresh draft", async ({
  page,
}) => {
  await review(page);
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Transcript at 0:09" })
    .fill("The date is undecided.");
  await expect(page.locator(".ws-save-state")).toHaveAttribute(
    "data-save",
    "saved",
  );
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await expect(page.locator(".a1-follow-up")).toHaveCount(0);
  await page.getByRole("button", { name: "0:09", exact: true }).click();
  const panel = page.getByRole("complementary", {
    name: "From the transcript",
  });
  await expect(panel).toContainText("Friday");
  await expect(
    panel.getByRole("button", { name: "Draft follow-up" }),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "View in transcript" }).click();
  await expect(
    page.getByRole("textbox", { name: "Transcript at 0:09" }),
  ).toHaveValue("The date is undecided.");
});

test("live transcript and private writing survive pause and resume", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1160, height: 740 });
  await reviewNewNote(page, "captions&noMac");
  await notes(page).fill("For me alone");
  await page.getByRole("button", { name: "Record this meeting" }).click();
  const captions = page.locator(".ws-live-transcript");
  await expect(captions).toContainText("revised screens");
  await expect(captions).not.toContainText("For me alone");
  await page
    .locator(".ws-recording-bar")
    .getByRole("button", { name: "Pause" })
    .click();
  await expect(captions).toContainText("Preview paused");
  await expect(notes(page)).toHaveValue("For me alone");
  await page
    .locator(".ws-recording-bar")
    .getByRole("button", { name: "Resume" })
    .click();
  await expect(captions).not.toContainText("Preview paused");
  await expect(captions.locator("li")).toHaveCount(1);
});

async function reviewNewNote(page: Page, flags: string) {
  await page.goto(fixture + flags);
  await page
    .getByRole("button", { name: "New note", exact: true })
    .first()
    .click();
  await expect(notes(page)).toBeEnabled();
}

test("recording setup leaves the same editor and selection mounted", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1160, height: 740 });
  await reviewNewNote(page, "noMac");
  const field = notes(page);
  await field.fill("Ask Sam about Friday");
  const first = await field.elementHandle();
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 7));
  for (const width of [1160, 820]) {
    await page.setViewportSize({ width, height: 640 });
    await page.locator("#capture-mode").click();
    const setup = page.locator(".a1-recording-setup");
    await expect(setup).toBeFocused();
    await expect(field).toHaveValue("Ask Sam about Friday");
    expect(await first?.evaluate((el) => el.isConnected)).toBe(true);
    if (width === 1160) await page.keyboard.press("Escape");
    else await setup.getByRole("button", { name: "Keep writing" }).click();
    await expect(setup).toHaveCount(0);
    await expect(field).toBeFocused();
    expect(
      await field.evaluate((el: HTMLTextAreaElement) => [
        el.selectionStart,
        el.selectionEnd,
      ]),
    ).toEqual([4, 7]);
  }
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-start")),
  ).toBeNull();
});

test("Dictate here restores the real insertion point and follows access changes", async ({
  page,
}) => {
  await reviewNewNote(page, "startup=returning&dictation=ready&cloudCleanup");
  const field = notes(page);
  const setup = page
    .locator(".ws-user-notes")
    .getByRole("button", { name: "Set up voice typing" });
  await expect(setup).toBeVisible();
  await page.evaluate(() => {
    document.body.dataset.granted = "yes";
    window.dispatchEvent(new Event("focus"));
  });
  const button = page
    .locator(".ws-user-notes")
    .getByRole("button", { name: /Dictate here/ });
  await expect(button).toContainText(/Hold Option \+ Space/i);
  await field.fill("Begin end");
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(6, 6));
  await page.locator(".ws-title-input").focus();
  await button.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Begin end");
  expect(
    await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart),
  ).toBe(6);
  await expect(page.locator(".a1-dictate-hint")).toContainText("OpenAI");
  await expect(page.locator(".ws-recording-bar")).toHaveCount(0);
  await page.evaluate(() => {
    document.body.dataset.failKeys = "yes";
    window.dispatchEvent(new Event("focus"));
  });
  await expect(setup).toBeVisible();
  await expect(field).toHaveValue("Begin end");
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-requested",
    "yes",
  );
});

test("a first line entered on Welcome opens at its original caret", async ({
  page,
}) => {
  await page.goto(fixture + "startup=fresh&empty=1&dictation=ready&fn");
  const field = page.getByRole("textbox", {
    name: "Private note",
    exact: true,
  });
  await field.fill("Check Friday");
  for (let i = 0; i < 6; i++) await field.press("ArrowLeft");
  await field.press("Enter");
  await expect(notes(page)).toHaveValue("Check Friday");
  await expect(notes(page)).toBeFocused();
  await page.keyboard.type("next ");
  await expect(notes(page)).toHaveValue("Check next Friday");
  await expect(page.locator(".ws-recording-bar")).toHaveCount(0);
});
