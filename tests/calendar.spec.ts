import { test, expect } from "@playwright/test";
const fixture = "/playwright/calendar-fixture.html";
test("the urgent path opens a note without requesting calendar access", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Start a private note" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-open", "new");
});
test("a cancelled sign-in cannot advance the wizard and skip survives a restart", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Get started" }).click();
  await expect(
    page.getByRole("button", { name: /Connect Microsoft Outlook/ }),
  ).toBeDisabled();
  await page.getByRole("button", { name: /Connect Google Calendar/ }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Choose reminders" }),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Show meeting titles in reminders" }),
  ).not.toBeChecked();
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-notified",
    "yes",
  );
  await page.getByRole("button", { name: "Allow notifications" }).click();
  await expect(page.getByText("Meeting notifications are on")).toBeVisible();
  await page.getByRole("button", { name: "Open Home" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-open", "home");
});
test("only explicitly selected calendars reach sync and preview opens the occurrence", async ({
  page,
}) => {
  await page.setViewportSize({ width: 720, height: 640 });
  await page.goto(fixture);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: /Use Calendars on this Mac/ }).click();
  await expect(page.getByRole("checkbox", { name: /Work/ })).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Community" }),
  ).not.toBeChecked();
  await page.getByRole("checkbox", { name: /Work/ }).uncheck();
  await expect(
    page.getByRole("button", { name: "Confirm calendars" }),
  ).toBeDisabled();
  await page.getByRole("checkbox", { name: /Work/ }).check();
  await page.getByRole("button", { name: "Confirm calendars" }).click();
  await page.getByRole("button", { name: /Design check-in/ }).click();
  await expect(page.locator("body")).toHaveAttribute("data-open", "meeting");
});
for (const multiple of [false, true]) {
  test(`calendar preview shows ${multiple ? "a date range" : "one start time"}`, async ({
    page,
  }) => {
    await page.goto(fixture + (multiple ? "?multiple" : ""));
    await page.getByRole("button", { name: "Get started" }).click();
    await page.getByRole("button", { name: /Import or subscribe/ }).click();
    await page.getByRole("button", { name: "Choose file" }).click();
    const box = page
      .locator(".cal-box")
      .filter({ hasText: "Calendar snapshot" });
    await expect(box).toContainText(
      `Events ${multiple ? 2 : 1} · Skipped 0 · Duplicates 0`,
    );
    const dates = box.locator("small");
    await expect(dates).toBeVisible();
    expect((await dates.innerText()).split(" – ")).toHaveLength(
      multiple ? 2 : 1,
    );
  });
}

test("the first screen can go straight to meetings without voice setup", async ({
  page,
}) => {
  await page.goto(fixture);
  await expect(page.getByText("Set up voice typing")).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-notified",
    "yes",
  );
  await page.getByRole("button", { name: "Open Home" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-open", "home");
});
