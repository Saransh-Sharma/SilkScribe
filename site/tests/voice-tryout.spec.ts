import { expect, test, type Page } from "@playwright/test";

const line = "Thanks for staying on after everyone left. I needed that today.";

async function sample(
  page: Page,
  motion: "reduce" | "no-preference" = "reduce",
) {
  await page.emulateMedia({ reducedMotion: motion });
  await page.addInitScript(() => {
    // Fail closed if the scripted example ever attempts a real recording.
    if (navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async () => {
        document.documentElement.dataset.micRequested = "yes";
        throw new Error("This is a silent sample.");
      };
  });
  await page.goto("/#voice");
  const section = page.locator("#voice");
  const key = section.locator(".vt-trigger");
  await expect(section).toHaveCount(1);
  await expect(key).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  await section.scrollIntoViewIfNeeded();
  await expect(key).toBeInViewport();
  await expect(section.getByText("Your mic stays off.")).toBeVisible();
  return { section, key };
}

test.afterEach(async ({ page }) => {
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-mic-requested",
    "yes",
  );
});

test("Hold and release the sample key, select the complete reply, and replay", async ({
  page,
}) => {
  const { section, key } = await sample(page);
  const copy = section.getByRole("button", { name: "Select reply" });
  await expect(copy).toHaveCount(0);
  await key.focus();
  await page.keyboard.down("Space");
  await expect(section).toHaveAttribute("data-phase", "holding");
  await expect(key).toContainText("Release to write");
  await page.keyboard.up("Space");
  await expect(section).toHaveAttribute("data-phase", "written");
  await expect(section.getByRole("status")).toContainText(line);
  await copy.click();
  expect(
    await page.evaluate(() =>
      window.getSelection()?.toString().replace(/\s+/g, " ").trim(),
    ),
  ).toBe("Hi Mira, " + line + " Sam");
  await key.press("Enter");
  await expect(section).toHaveAttribute("data-phase", "written");
  await expect(section.locator(".vt-line")).toHaveText(line);
  await expect(copy).toHaveCount(1);
});

test("A cancelled hold keeps the prior state. Pausing settles an active reply.", async ({
  page,
}) => {
  const { section, key } = await sample(page, "no-preference");
  await key.focus();
  await page.keyboard.down("Space");
  await page.keyboard.press("Escape");
  await page.keyboard.up("Space");
  await expect(section).toHaveAttribute("data-phase", "idle");
  await key.click();
  await expect(section).toHaveAttribute("data-phase", "writing");
  await page
    .getByRole("button", { name: "Pause animations", exact: true })
    .click();
  await expect(section).toHaveAttribute("data-still", "true");
  await expect(section).toHaveAttribute("data-phase", "written");
  await key.hover();
  await page.mouse.down();
  await expect(section).toHaveAttribute("data-phase", "holding");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  await expect(section).toHaveAttribute("data-phase", "written");
  await expect(section.locator(".vt-line")).toHaveText(line);
  await page
    .getByRole("button", { name: "Resume animations", exact: true })
    .click();
  await key.click();
  await expect(section).toHaveAttribute("data-phase", "writing");
  await expect(section).toHaveAttribute("data-phase", "written");
});

test.describe("Touch reply", () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 740 } });
  test("The key stays put and the note fits a narrow phone", async ({
    page,
  }) => {
    const { section, key } = await sample(page);
    const before = await section.locator(".vt-key").boundingBox();
    await key.tap();
    await expect(section).toHaveAttribute("data-phase", "written");
    await expect(section.locator(".vt-line")).toHaveText(line);
    expect(await section.locator(".vt-key").boundingBox()).toEqual(before);
    await expect(
      section.getByRole("button", { name: "Select reply" }),
    ).toBeInViewport();
    expect(
      await section.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await key.tap();
    await expect(section).toHaveAttribute("data-phase", "written");
    await expect(section.locator(".vt-letter")).toHaveCount(1);
  });
});
