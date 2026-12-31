import { expect, test, type Page } from "@playwright/test";

async function library(page: Page, options = "") {
  await page.goto("/playwright/workspace-fixture.html" + options);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await expect(page.locator(".ws-document-row").first()).toBeVisible();
}

test("date range includes the entire local day and restores hidden results", async ({
  page,
}) => {
  await library(page);
  const day = await page.evaluate(() => {
    const local = new Date(1788900000 * 1000);
    return [
      local.getFullYear(),
      String(local.getMonth() + 1).padStart(2, "0"),
      String(local.getDate()).padStart(2, "0"),
    ].join("-");
  });
  await page.getByRole("button", { name: "Date range" }).click();
  await page.getByLabel("From date").fill(day);
  await page.getByLabel("Through date").fill(day);
  await expect(page.locator(".ws-document-row")).toHaveCount(1);
  await expect(page.locator(".ws-document-row")).toContainText(
    "Product design review",
  );
  await page.getByRole("button", { name: "Date range" }).click();
  await expect(page.locator(".ws-document-row")).toHaveCount(2);
});

test("Library search opens the exact hit on a later page with no audio", async ({
  page,
}) => {
  await library(page, "?long");
  await page
    .getByRole("textbox", { name: "Search transcripts" })
    .fill("Turn 4508:");
  const hit = page.locator(".ws-match-excerpt");
  await expect(hit).toContainText("Turn 4508:");
  await hit.click();
  const segment = page.locator("#one-long-4507");
  await expect(segment).toBeInViewport();
  await expect(segment).toBeFocused();
  await expect(segment).toHaveAttribute("data-library-match", "true");
  await expect(segment).toContainText("Turn 4508:");
});

test("file two meetings then move one out, clearing selections across scopes", async ({
  page,
}) => {
  await library(page);
  const select = page.getByRole("button", { name: "Select", exact: true });
  await select.click();
  await page.getByLabel("Select first 2").check();
  await page.getByLabel("Folder name").fill("Product");
  await page.getByRole("button", { name: "Add to folder" }).click();
  await expect(page.locator(".ws-pick-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Folder", exact: true }).click();
  await page.getByRole("option", { name: "Product", exact: true }).click();
  await select.click();
  await page.getByRole("checkbox", { name: "Product design review" }).check();
  await page.getByLabel("Folder name").fill("Planning");
  await page.getByRole("button", { name: "Move to folder" }).click();
  await expect(page.locator(".ws-document-row")).toHaveCount(1);
  await expect(page.locator(".ws-document-row")).toContainText("Elena");
  await select.click();
  await page.getByRole("checkbox", { name: /Elena/ }).check();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.locator(".ws-pick-row")).toHaveCount(0);
});

test("Library separates personal meetings from voice typing", async ({
  page,
}) => {
  await library(page, "?dictation=ready");
  const rows = page.locator(".ws-document-row");
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Dictations", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Note to Sam");
  await expect(
    page.getByRole("button", { name: "Select", exact: true }),
  ).toBeDisabled();
});

test("Hinglish setup deducts staged and already installed bytes", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?resuming");
  await page
    .getByRole("button", { name: "Record meeting", exact: true })
    .click();
  await page.locator(".capture-options > summary").click();
  await page.getByRole("button", { name: "Hinglish · Flex" }).click();
  const info = page.locator(".mixed-setup");
  await expect(info.getByRole("button", { name: /900\s*MB/i })).toBeVisible();
  await expect(info).toContainText(/10\s*GB/i);
});

test("Paused engines can be resumed or discarded after restart", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?resuming");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Engines", exact: true }).click();
  const pack = page.locator(".ws-pack").filter({ hasText: "indic-flex" });
  await expect(pack).toContainText(/400\s*MB/i);
  await expect(
    pack.getByRole("button", { name: "Resume", exact: true }),
  ).toBeEnabled();
  await pack.getByRole("button", { name: "Remove engine" }).click();
  await expect(
    page.getByText("Remove indic-flex?", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    pack.getByRole("button", { name: "Resume", exact: true }),
  ).toBeEnabled();
});

test("the primary picker and Organize show the same folders after a bulk move", async ({
  page,
}) => {
  await library(page);
  const row = page.getByText("Product design review", { exact: true });
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Product design review" }).check();
  await page.getByLabel("Folder name").fill("Planning");
  await page.getByRole("button", { name: "Add to folder" }).click();
  await expect(page.locator(".ws-pick-row")).toHaveCount(0);
  await row.click();
  const picker = page.getByRole("button", { name: "Folder", exact: true });
  const organizer = page.locator(".personal-tags");
  await expect(picker).toContainText("Planning");
  await organizer.locator("summary").click();
  await organizer.getByRole("button", { name: "Remove Planning" }).click();
  await expect(picker).toContainText("No folder");
  for (const name of ["Product", "Ongoing"]) {
    await organizer.getByLabel("Add name").fill(name);
    await organizer.getByRole("button", { name: "Add", exact: true }).click();
    await expect(
      organizer.getByRole("button", { name: "Remove " + name }),
    ).toBeVisible();
  }
  await expect(picker).toContainText("No primary folder");
  await picker.click();
  await page.getByRole("option", { name: "Product", exact: true }).click();
  await expect(picker).toContainText("Product");
  await expect(
    organizer.getByRole("button", { name: "Remove Product" }),
  ).toHaveCount(1);
  await picker.click();
  await page
    .getByRole("option", { name: "No primary folder", exact: true })
    .click();
  await expect(
    organizer.getByRole("button", { name: "Remove Product" }),
  ).toHaveCount(0);
  await expect(
    organizer.getByRole("button", { name: "Remove Ongoing" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  const updated = page
    .locator(".ws-document-row")
    .filter({ hasText: "Product design review" });
  await expect(updated).toContainText("Ongoing");
  await expect(updated).not.toContainText("· Product");
});

test("a pending move protects its selection across filter changes and Library remounts", async ({
  page,
}) => {
  await library(page, "?pauseMove");
  const select = page.getByRole("button", { name: "Select", exact: true });
  const first = page.getByRole("checkbox", { name: "Product design review" });
  const second = page.getByRole("checkbox", { name: /Elena/ });
  await select.click();
  await first.check();
  await page.getByLabel("Folder name").fill("Planning");
  await page.getByRole("button", { name: "Add to folder" }).click();
  await expect(first).toBeDisabled();
  await expect(second).toBeDisabled();
  await expect(page.getByRole("button", { name: "Date range" })).toBeDisabled();
  await page.getByRole("button", { name: "Files", exact: true }).click();
  await expect(page.locator(".ws-document-row")).toHaveCount(1);
  await expect(select).toBeDisabled();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(select).toBeHidden();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await expect(page.locator(".ws-document-row")).toHaveCount(2);
  await expect(select).toBeDisabled();
  await page.evaluate(() =>
    window.dispatchEvent(new Event("fixture:finish-move")),
  );
  await expect(
    page
      .locator(".ws-document-row")
      .filter({ hasText: "Product design review" }),
  ).toContainText("Planning");
  await expect(
    page.locator(".ws-document-row").filter({ hasText: "Elena" }),
  ).not.toContainText("Planning");
  await select.click();
  await second.check();
  await expect(second).toBeChecked();
  await expect(first).not.toBeChecked();
});

test("folder input counts Unicode code points and never submits an overlong name", async ({
  page,
}) => {
  await library(page);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Product design review" }).check();
  const input = page.getByLabel("Folder name");
  const add = page.getByRole("button", { name: "Add to folder" });
  const rule = page.locator(".ws-bulk-file").getByRole("alert");
  const valid = "📁".repeat(80);
  await input.fill(valid + "a");
  await expect(rule).toContainText("1–80");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(add).toBeDisabled();
  await input.press("Enter");
  await expect(input).toHaveValue(valid + "a");
  await input.fill("  " + valid + "  ");
  await expect(rule).toBeHidden();
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.locator(".ws-document-row").first()).toContainText(valid);
});
