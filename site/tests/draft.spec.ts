import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

for (const width of [320, 1240]) {
  test(`private writing and follow-up edits stay separate at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 810 });
    await page.goto("/#meeting");
    const meeting = page.locator("#meeting");
    const button = (name: string) =>
      meeting.getByRole("button", { name, exact: true });
    const reminder = meeting.getByRole("textbox", { name: "Private reminder" });
    const draft = meeting.getByRole("textbox", { name: "Follow-up draft" });
    const personal = "Ask Dev separately about the estimate.";
    const amended = "Sam, could you share the plan by Thursday?";

    await button("Replay example").click();
    const originalReminder = await reminder.inputValue();
    await reminder.fill(personal);
    await meeting.getByRole("button", { name: /Mon, June 15/ }).click();
    await expect(reminder).toHaveCount(0);
    await button("Return to June 16").click();
    await expect(reminder).toHaveValue(personal);
    await button("Start example recording").click();
    await expect(reminder).toHaveValue(personal);
    const duringCall = personal + "\nCheck my calendar.";
    await reminder.fill(duringCall);
    await button("Review the sample").click();
    await expect(reminder).toHaveValue(duringCall);
    await button("Skip to notes").click();
    await meeting.getByRole("button", { name: /Sam will send/ }).click();
    await expect(reminder).toHaveValue(duringCall);
    await button("Open draft").click();
    await expect(reminder).toHaveCount(0);
    await expect(draft).toBeEditable();
    const originalDraft = await draft.inputValue();
    expect(originalDraft).toContain("Thursday");
    expect(originalDraft).not.toContain(personal);
    await draft.fill(amended);
    await button("Check the notes").click();
    await expect(meeting.locator(".speaker")).toContainText("Sam");
    await expect(reminder).toHaveValue(duringCall);
    await button("Transcript").click();
    await button("Draft follow-up").press("Enter");
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue(amended);
    await expect(meeting.locator(".speaker")).toContainText("Sam");
    await expect(meeting).not.toContainText(personal);
    await button("Restore draft").click();
    await expect(draft).toHaveValue(originalDraft);
    await expect(draft).toBeFocused();
    await draft.fill(amended);
    await button("Notes").click();
    await expect(reminder).toHaveValue(duringCall);
    await button("Follow-up").click();
    await expect(draft).toHaveValue(amended);
    expect(
      await meeting.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);

    await button("Reset example").click();
    await expect(reminder).toHaveCount(0);
    await button("Follow-up").click();
    await expect(draft).toHaveValue(originalDraft);
    await meeting.getByRole("button", { name: /Tuesday, June 16/ }).click();
    await expect(reminder).toHaveValue(originalReminder);
  });
}
