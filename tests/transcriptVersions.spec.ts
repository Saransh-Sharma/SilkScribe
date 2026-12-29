import { test, expect } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html";
test("compare another engine while keeping a manual edit and supporting undo and reapply", async ({
  page,
}) => {
  await page.goto(fixture + "?comparison=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page
    .getByRole("button", { name: "Edit transcript", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Transcript at 0:09" })
    .fill("My correction");
  await page.getByRole("button", { name: "Try another engine" }).click();
  await page
    .getByRole("combobox", { name: "Comparison engine" })
    .selectOption("maya");
  await page.getByRole("button", { name: "Create comparison" }).click();
  await expect(
    page.getByText("Compare transcript · Maya Transcribe"),
  ).toBeVisible();
  await expect(
    page.getByText("My correction", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText(/Unmatched correction kept/)).toBeVisible();
  await page
    .getByRole("checkbox", { name: "Show only protected and unmatched lines" })
    .check();
  await expect(
    page
      .locator(".ws-version-diff")
      .getByText("Simplify the recording setup.", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Apply matched changes" }).click();
  await expect(
    page
      .locator("#panel-transcript")
      .getByText("Simplify the recording setup.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo transcript changes" }).click();
  await expect(
    page
      .locator("#panel-transcript")
      .getByText("Let’s make the first recording easier to start.", {
        exact: true,
      }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Reapply transcript changes" })
    .click();
  await page
    .getByRole("button", { name: "Finish and clear comparison history" })
    .click();
  await expect(page.getByText("My correction", { exact: true })).toBeVisible();
  await expect(
    page
      .locator("#panel-transcript")
      .getByText("Simplify the recording setup.", { exact: true }),
  ).toBeVisible();
});
test("the replacement comparison and reversible swap preserve the other sections", async ({
  page,
}) => {
  await page.goto(fixture + "?candidate=1");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByText("Compare with current Summary").click();
  await expect(
    page
      .locator(".ws-notes-candidate")
      .getByText("The team discussed simplifying the first recording.", {
        exact: true,
      }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Replace this section only: Summary" })
    .click();
  const summary = page.getByRole("textbox", { name: "Summary", exact: true });
  await expect(summary).toHaveValue("A fresh summary to review.");
  await page.getByRole("button", { name: "Undo notes replacement" }).click();
  await expect(summary).toHaveValue(
    "The team discussed simplifying the first recording.",
  );
  await page.getByRole("button", { name: "Reapply notes replacement" }).click();
  await expect(summary).toHaveValue("A fresh summary to review.");
  await expect(
    page.getByRole("textbox", { name: "Action item", exact: true }),
  ).toHaveValue("Bring revised screens to the next review.");
});

test("memory recovery keeps the import and rechecks without changing engines", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.evaluate(() => {
    localStorage.setItem(
      "workspace-pending-files",
      JSON.stringify(["/fixtures/retry.wav"]),
    );
    sessionStorage.setItem("fixture-memory", "low");
  });
  await page.reload();
  await page.getByRole("button", { name: "Import audio", exact: true }).click();
  const submit = page.getByRole("button", { name: "Transcribe", exact: true });
  await expect(page.getByText(/Not enough free memory for Maya/)).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.evaluate(() => sessionStorage.removeItem("fixture-memory"));
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(submit).toBeEnabled();
  await expect(page.getByText("retry.wav", { exact: false })).toBeVisible();
});

test("review uncertain claims separately and correct only the selected translation", async ({
  page,
}) => {
  await page.goto(fixture + "?reviewSources=1");
  await page.getByText("Product design review", { exact: true }).click();
  const review = page.locator(".ws-source-review");
  await review.locator("summary").click();
  await expect(review.locator("li")).toHaveCount(2);
  await review.getByRole("button", { name: "Keep transcript" }).click();
  await expect(review.locator("li")).toHaveCount(1);
  await review.getByRole("button", { name: "Edit transcript" }).click();
  const field = page.getByRole("textbox", { name: "Transcript at 0:09" });
  await expect(field).toBeFocused();
  await field.fill("The demo is conditional on security approval.");
  await expect(review).toHaveCount(0);
});
