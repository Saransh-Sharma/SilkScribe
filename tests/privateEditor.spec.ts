import { test, expect } from "@playwright/test";
test("private tasks survive preview, tab changes and undo", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html");
  await page.getByText("Product design review", { exact: true }).click();
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await notes.fill("Send summary");
  await page.getByRole("button", { name: "Checklist", exact: true }).click();
  await expect(notes).toHaveValue("- [ ] Send summary");
  await notes.press("End");
  await notes.press("Enter");
  await notes.press("Tab");
  await notes.pressSequentially("Review with Pat");
  await expect(notes).toHaveValue(
    "- [ ] Send summary\n  - [ ] Review with Pat",
  );
  await page.getByRole("button", { name: "Preview your notes" }).click();
  await page.getByRole("checkbox", { name: "Review with Pat" }).check();
  await page.getByRole("button", { name: "Edit your notes" }).click();
  await expect(notes).toHaveValue(
    "- [ ] Send summary\n  - [x] Review with Pat",
  );
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page.getByRole("tab", { name: "Notes" }).click();
  await notes.press("Control+z");
  await expect(notes).toHaveValue(
    "- [ ] Send summary\n  - [ ] Review with Pat",
  );
  await notes.press("Control+Shift+z");
  await expect(notes).toHaveValue(
    "- [ ] Send summary\n  - [x] Review with Pat",
  );
});
test("an explicitly pasted image stays separate from private text and can be removed", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html");
  await page.getByText("Product design review", { exact: true }).click();
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await notes.fill("Private thought");
  await notes.evaluate(async (element) => {
    const clipboardData = new DataTransfer();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 10;
    canvas.getContext("2d")!.fillRect(1, 1, 5, 5);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), "image/png"),
    );
    clipboardData.items.add(
      new File([blob], "personal-title.png", { type: "image/png" }),
    );
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.getByText("Private image 1", { exact: true }).click();
  await expect(
    page.getByRole("img", { name: "Private image 1" }),
  ).toBeVisible();
  await expect(notes).toHaveValue("Private thought");
  await page.getByRole("button", { name: "Remove private image" }).click();
  await expect(page.getByText("Private image 1", { exact: true })).toHaveCount(
    0,
  );
});

test("personal archives require a fresh opt-in and show pending notes before saving", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html");
  await page.getByText("Product design review", { exact: true }).click();
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await notes.fill("Private sentinel");
  const dialog = page.getByRole("dialog", { name: "Export personal archive" });
  for (const format of ["TXT", "MD", "JSON"]) {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("option", { name: format, exact: true }).click();
    const include = dialog.getByRole("checkbox", {
      name: "Notes",
      exact: true,
    });
    await expect(include).not.toBeChecked();
    await expect(dialog.locator("pre")).toContainText("revised screens");
    await expect(dialog.locator("pre")).not.toContainText("Private sentinel");
    await include.check();
    await expect(dialog.locator("pre")).toContainText("Private sentinel");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  }
});
