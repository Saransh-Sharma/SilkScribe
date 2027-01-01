import { test, expect, type Page } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html?dictation=ready";
async function dictionary(page: Page, params = "") {
  await page.goto(fixture + params);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Dictionary", exact: true }).click();
}
test("spelling review is opt-in and saved words preserve punctuation", async ({
  page,
}) => {
  await dictionary(page);
  const learning = page.getByRole("switch", {
    name: "Suggest spellings from transcript edits",
  });
  await expect(learning).not.toBeChecked();
  const external = page.getByRole("switch", {
    name: "Include edits in other Mac apps",
  });
  await expect(external).toHaveCount(0);
  await learning.press("Space");
  await expect(external).not.toBeChecked();
  await external.press("Space");
  await expect(external).toBeChecked();
  await learning.press("Space");
  await expect(external).toHaveCount(0);
  const add = page.getByPlaceholder("Add a word or name");
  for (const word of ["AT&T", "O’Neil", "C#", "C++"]) {
    await add.fill(word);
    await add.press("Enter");
    await expect(
      page.getByRole("button", { name: "Remove " + word, exact: true }),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: "Edit O’Neil" }).click();
  const edit = page.getByLabel("New spelling");
  await edit.fill("C++");
  await edit.press("Enter");
  await expect(
    page.getByText("This spelling is already in Saved words."),
  ).toBeVisible();
  await expect(edit).toHaveValue("C++");
  await edit.press("Escape");
  await expect(page.getByRole("button", { name: "Edit O’Neil" })).toBeFocused();
});
test("editing a suggestion does not approve it, and removal returns focus", async ({
  page,
}) => {
  await dictionary(page, "&wordReview=1");
  await page.getByRole("button", { name: "Edit SilkScribe" }).press("Enter");
  const edit = page.getByLabel("New spelling");
  await expect(edit).toBeFocused();
  await edit.fill("SilkSCRIBE");
  await edit.press("Enter");
  await expect(
    page.getByRole("button", { name: "Remove SilkSCRIBE" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Approve" }).press("Enter");
  const remove = page.getByRole("button", { name: "Remove SilkSCRIBE" });
  await expect(remove).toBeVisible();
  await expect(page.getByText("Also heard as “Silk Scribe”")).toBeVisible();
  await expect(page.getByText("No suggestions to review.")).toBeVisible();
  await remove.press("Enter");
  await expect(page.getByPlaceholder("Add a word or name")).toBeFocused();
  await expect(remove).toHaveCount(0);
});
test("compact dark view supports dismissal, clearing and keyboard navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 850, height: 658 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await dictionary(page, "&wordReview=1&theme=dark");
  await expect(page.getByText("2 passages")).toBeVisible();
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await page.getByRole("button", { name: "Reset dismissals" }).press("Enter");
  await expect(
    page.getByRole("button", { name: "Reset dismissals" }),
  ).toHaveCount(0);
  await expect(page.getByPlaceholder("Add a word or name")).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Dictionary", exact: true }).click();
  await page.getByRole("button", { name: "Clear pending corrections" }).click();
  await expect(page.getByText("No suggestions to review.")).toBeVisible();
});
test("only a settled transcript edit is observed after a successful save", async ({
  page,
}) => {
  await page.goto(fixture + "&wordReview=1&delaySave=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  const segment = page.getByRole("textbox", { name: "Transcript at 0:02" });
  await segment.fill("Open Silk Scribe.");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-spelling-settled",
  );
  await segment.fill("Open SilkScribe.");
  await segment.press("Tab");
  await expect(page.locator("body")).toHaveAttribute(
    "data-spelling-settled",
    /\d+/,
  );
});

test("unavailable local storage pauses suggestions but leaves manual entry available", async ({
  page,
}) => {
  await dictionary(page, "&wordReview=1&wordLocked=1");
  await expect(page.getByText(/Spelling suggestions are paused/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  const add = page.getByPlaceholder("Add a word or name");
  await add.fill("OpenFGA");
  await add.press("Enter");
  await expect(
    page.getByRole("button", { name: "Remove OpenFGA" }),
  ).toBeVisible();
});
