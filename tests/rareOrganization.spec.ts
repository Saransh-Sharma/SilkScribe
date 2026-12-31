import { expect, test } from "@playwright/test";
const fixture = "/playwright/workspace-fixture.html";

test("Week filters the existing agenda, survives focus refresh, and offers Today and reminders", async ({
  page,
}) => {
  await page.goto(fixture + "?calendar");
  const agenda = page.getByRole("region", { name: "Coming up" });
  await expect(
    agenda.locator(".ss-open-event").filter({ hasText: "Team standup" }),
  ).toBeVisible();
  const toggle = agenda.getByRole("button", { name: "Week", exact: true });
  await toggle.click();
  const dates = agenda.locator(".ss-week button");
  await expect(dates).toHaveCount(7);
  await expect(agenda.locator('[aria-current="date"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const next = agenda.getByRole("button", { name: "Next week" });
  const previous = agenda.getByRole("button", { name: "Previous week" });
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(
    agenda.locator(".ss-open-event").filter({ hasText: "Team standup" }),
  ).toHaveCount(0);
  await dates.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(dates.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  const choice = await dates.nth(1).getAttribute("aria-label");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(agenda.locator(".ss-week [aria-pressed=true]")).toHaveAttribute(
    "aria-label",
    choice!,
  );
  for (let i = 0; i < 5 && (await next.isEnabled()); i++) await next.click();
  await expect(next).toBeDisabled();
  await agenda.getByRole("button", { name: "Today", exact: true }).click();
  await expect(
    agenda.getByRole("button", { name: "Join Team standup" }),
  ).toBeVisible();
  await toggle.click();
  await expect(dates).toHaveCount(0);
  await agenda.getByRole("button", { name: /Manage reminders/ }).click();
  await expect(
    page.getByRole("tab", { name: "Meetings & notes" }),
  ).toHaveAttribute("aria-selected", "true");
});

test("engine choices expose real pack metadata while keyboard preview does not install anything", async ({
  page,
}) => {
  await page.goto(fixture + "?resuming");
  await page
    .getByRole("button", { name: "Record meeting", exact: true })
    .click();
  await page.locator(".capture-options > summary").click();
  await page.getByRole("button", { name: "Hinglish · Flex" }).click();
  await page.locator("details.ws-processing-details summary").click();
  const engine = page.getByRole("button", { name: "Engine", exact: true });
  await engine.click();
  const flex = page.getByRole("option", { name: /Indic-Transcribe Flex/ });
  await expect(flex).toHaveAccessibleDescription(/500\s*MB.*Nemotron 3/i);
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("option", { name: "Maya Transcribe" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(engine).toContainText("Indic-Transcribe Flex");
  await expect(
    page.locator(".mixed-setup").getByRole("button", { name: /900\s*MB/i }),
  ).toBeEnabled();
});

test("the onboarding sample is inert and Skip shows a shortened reminder path", async ({
  page,
}) => {
  await page.goto("/playwright/calendar-fixture.html");
  await expect(page.locator(".ss-week button:disabled")).toHaveCount(7);
  await page.getByRole("button", { name: "Get started" }).click();
  await expect(page.locator(".ss-week")).toHaveCount(0);
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.locator(".ss-steps > span")).toHaveCount(3);
  await expect(page.locator(".ss-steps [aria-current=step]")).toHaveAttribute(
    "title",
    "Choose reminders",
  );
});

test("keyboard navigation in Theme changes the stored choice and current palette", async ({
  page,
}) => {
  await page.goto(fixture + "?dictation=ready");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const general = page.getByRole("tab", { name: "General", exact: true });
  await general.click();
  const theme = page.getByRole("radiogroup", { name: "Theme" });
  const system = theme.getByRole("radio", { name: "System" });
  await expect(system).toBeChecked();
  await system.focus();
  await page.keyboard.press("ArrowRight");
  await expect(theme.getByRole("radio", { name: "Light" })).toBeChecked();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("tab", { name: "Dictation", exact: true }).click();
  await general.click();
  await expect(theme.getByRole("radio", { name: "Dark" })).toBeChecked();
});
