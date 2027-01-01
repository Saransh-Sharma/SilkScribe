import { test, expect, type Page } from "@playwright/test";

const fixture = "/playwright/workspace-fixture.html?meetingModels&noMac";
async function setup(page: Page) {
  await page
    .getByRole("button", { name: "Record meeting", exact: true })
    .click();
  await page.locator(".capture-options > summary").click();
}
const choices = (page: Page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("workspace-workflow-options")!),
  );
const recorded = (page: Page) =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem("fixture-start")!).options,
  );

test("automatic meetings use a ready mixed backup while leaving the primary in place", async ({
  page,
}) => {
  await page.goto(fixture + "&blocked=trelis");
  await setup(page);
  await expect(page.locator(".ws-engine-route")).toContainText(
    "Automatic · Trelis",
  );
  await expect(page.locator(".ws-engine-route")).toContainText(
    "Using a ready backup · Maya",
  );
  await page.getByRole("button", { name: "Record mic only" }).click();
  await expect
    .poll(() => recorded(page))
    .toMatchObject({
      model: "maya",
      language: "hi",
      speakers: true,
      speaker_model: "nemotron-3",
      notes_model: null,
    });
  expect((await choices(page)).meeting.model).toBe("trelis");
});

test("pinned model and speaker choice survive a one-off backup and preserve import settings", async ({
  page,
}) => {
  await page.goto(fixture);
  await setup(page);
  await page.getByRole("button", { name: "Hinglish · Trelis" }).click();
  await page.locator("details.ws-processing-details summary").click();
  await page.getByRole("button", { name: "Speaker separation" }).click();
  await page.getByRole("option", { name: /Nemotron 3 · Offline/ }).click();
  await expect
    .poll(async () => (await choices(page)).meeting.speaker_model)
    .toBe("nemotron-3-offline");
  const saved = await choices(page);
  expect(saved.import.speaker_model).toBe("nemotron-3");
  await page.goto(fixture + "&blocked=trelis");
  await setup(page);
  await expect(page.locator(".ws-engine-route")).toContainText(
    "Your choice · Trelis",
  );
  await page.getByRole("button", { name: "Use once" }).click();
  await page.getByRole("button", { name: "Record mic only" }).click();
  await expect
    .poll(() => recorded(page))
    .toMatchObject({ model: "maya", speaker_model: "nemotron-3-offline" });
  expect(await choices(page)).toEqual(saved);
});
