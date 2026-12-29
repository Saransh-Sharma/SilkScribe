import { expect, test, type Page } from "@playwright/test";

async function askLive(page: Page, options = "") {
  await page.goto("/playwright/workspace-fixture.html?captions" + options);
  await page.getByRole("button", { name: "Record meeting" }).first().click();
  await page.getByLabel("Title").fill("Design sync");
  await page
    .getByRole("button", { name: "Start recording", exact: true })
    .click();
  const panel = page.getByRole("region", { name: "Ask this meeting" });
  await panel.getByRole("textbox").fill("What about screens?");
  await panel.getByRole("button", { name: "Ask live" }).click();
  return panel;
}

test("live question uses only current captions, opens a citation and leaves no chat history", async ({
  page,
}) => {
  const panel = await askLive(page, "&slowAnswer");
  await expect(panel.getByRole("progressbar")).toBeVisible();
  await expect(
    panel.getByText("Sam brings the revised screens", { exact: false }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: /Copy|Save|Browse/ }),
  ).toHaveCount(0);
  await panel.locator(".ws-ask-cite").click();
  await expect(page.locator('[data-live-start="9"]')).toBeFocused();
  expect(
    await page.evaluate(() => localStorage.getItem("fixture-recipe")),
  ).toEqual('["live_question",["live-meeting"]]');
  expect(
    await page.evaluate(() =>
      localStorage.getItem("silkscribe.privateChats.v1"),
    ),
  ).toBeNull();
});

for (const [flag, reason] of [
  ["lowMemory", "Keeping memory available"],
  ["askNoEngine", "Install the smaller local notes model"],
  ["unsupported", "No supported answer yet"],
]) {
  test("live captions remain available on " + flag, async ({ page }) => {
    const panel = await askLive(page, "&" + flag);
    await expect(panel.getByText(reason, { exact: false })).toBeVisible();
    await expect(
      panel.getByText("I’ll bring revised screens to the next review."),
    ).toBeVisible();
    await expect(panel.getByText("Unsupported")).toHaveCount(0);
    await expect(panel.getByRole("textbox")).toBeEnabled();
  });
}

test("stopping a live answer suppresses late results", async ({ page }) => {
  const panel = await askLive(page, "&slowAnswer");
  await panel.getByRole("button", { name: "Stop", exact: true }).click();
  await page.waitForTimeout(850);
  await expect(panel.getByRole("progressbar")).toHaveCount(0);
  await expect(
    panel.getByText("Sam brings the revised screens", { exact: false }),
  ).toHaveCount(0);
});

test("a concurrent change to a private note invalidates the in-flight answer", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?slowPrivate");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await notes.fill("Private original");
  const panel = page.getByRole("region", { name: "Write from this meeting" });
  await panel.getByLabel("Include my private notes").check();
  await panel
    .getByRole("textbox", { name: "Ask this meeting" })
    .fill("What were my notes?");
  await panel.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(panel.getByRole("progressbar")).toBeVisible();
  await notes.fill("New version");
  await expect(
    panel.getByText("Your private writing changed.", { exact: false }),
  ).toBeVisible();
  await page.waitForTimeout(800);
  await expect(panel.getByRole("article")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("silkscribe.privateChats.v1"),
    ),
  ).toBeNull();
});

test("a 151-meeting request shows bounded pages while sending every selected ID", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?largeLibrary");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByRole("button", { name: /All meetings · 151/ }).click();
  const list = page.locator(".rc-source-list");
  await expect(list.getByRole("checkbox")).toHaveCount(50);
  for (let i = 0; i < 3; i++)
    await page
      .getByRole("button", { name: "Next meetings", exact: true })
      .click();
  await expect(list.getByRole("checkbox")).toHaveCount(1);
  await expect(list).toContainText("Design 150");
  const question = page.getByLabel("Ask about your meetings");
  await question.fill("Summarize all meetings");
  await question.press("Enter");
  await expect(
    page.getByText("Sam brings the revised screens", { exact: false }),
  ).toBeVisible();
  const [recipe, ids] = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("fixture-recipe") || "[]"),
  );
  expect(recipe).toBe("scoped_question");
  expect(ids).toHaveLength(151);
  expect(new Set(ids).size).toBe(151);
});
