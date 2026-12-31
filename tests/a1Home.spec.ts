import { expect, test, type Page } from "@playwright/test";

const fixture = "/playwright/workspace-fixture.html?";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const localTime = async (page: Page, hour: number) => {
  const date = await page.evaluate(
    (h) => new Date(2030, 1, 14, h, 30).getTime(),
    hour,
  );
  await page.clock.setFixedTime(date);
};

for (const { width, height, theme, hour, greeting } of [
  {
    width: 820,
    height: 640,
    theme: "dark",
    hour: 19,
    greeting: "Good evening.",
  },
  {
    width: 1360,
    height: 920,
    theme: "light",
    hour: 9,
    greeting: "Good morning.",
  },
]) {
  test(
    "A1 Home keeps calendar controls and the next call in view · " + theme,
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await localTime(page, hour);
      await page.goto(fixture + "calendar&theme=" + theme);
      await expect(page.locator(".a1-greeting")).toHaveText(greeting);
      await expect(page.locator(".a1-horizon time")).toHaveAttribute(
        "datetime",
        "2030-02-14",
      );
      await expect(page.locator(".a1-horizon .fn-sky")).toHaveClass(/fn-still/);
      await expect(page.locator(".ss-week button")).toHaveCount(7);
      await expect(button(page, "Week")).toHaveCSS("opacity", "1");
      await expect(button(page, "Join Team standup")).toBeInViewport({
        ratio: 1,
      });
      await expect(button(page, "New note")).toBeInViewport({ ratio: 1 });
      const week = page.locator('.ss-week button[aria-pressed="true"]');
      expect(await week.evaluate((el) => getComputedStyle(el).color)).toBe(
        await button(page, "New note").evaluate(
          (el) => getComputedStyle(el).color,
        ),
      );
      for (const expanded of [false, true]) {
        await button(page, "Toggle sidebar").click();
        await expect(button(page, "Toggle sidebar")).toHaveAttribute(
          "aria-expanded",
          String(expanded),
        );
        await expect(button(page, "Join Team standup")).toBeInViewport({
          ratio: 1,
        });
        await expect(button(page, "New note")).toBeInViewport({ ratio: 1 });
        for (const selector of [".ws-main", ".personal-agenda", ".a1-tools"]) {
          expect(
            await page
              .locator(selector)
              .evaluate((el) => el.scrollWidth - el.clientWidth),
          ).toBeLessThanOrEqual(1);
        }
      }
    },
  );
}

test("A1 offers writing without setup or a calendar and reopens the private note", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto(fixture + "startup=returning&empty&dictation=setup");
  await expect(button(page, "Add calendar")).toBeVisible();
  await expect(page.locator(".ws-document-main")).toHaveCount(0);
  await button(page, "New note").press("Enter");
  const note = page.getByRole("textbox", { name: "Your notes" });
  await note.fill("Check the mock launch date.");
  await button(page, "Back").click();
  const recent = page.locator(
    ".ws-document-row[data-history] .ws-document-main",
  );
  await expect(recent).toHaveCount(1);
  await recent.press("Enter");
  await expect(note).toHaveValue("Check the mock launch date.");
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-requested",
    "yes",
  );
});

test("Home reflects the saved shortcut and stops advertising it after a revoked grant", async ({
  page,
}) => {
  await page.goto(fixture + "dictation=ready&startup=returning");
  const shortcut = page.locator(".a1-tools kbd");
  await expect(
    page.locator(".fn-hint").filter({ hasText: "Accessibility" }),
  ).toBeVisible();
  await expect(shortcut).toHaveCount(0);
  const grant = async (allowed: boolean) =>
    page.evaluate((value) => {
      document.body.dataset.granted = value ? "yes" : "";
      window.dispatchEvent(new Event("focus"));
    }, allowed);
  await grant(true);
  await expect(shortcut).toHaveText(/Option.*Space/);
  await grant(false);
  await expect(shortcut).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-privacy",
    "opened",
  );
});

test("An empty search across a filtered library has one route back to all recent work", async ({
  page,
}) => {
  await page.goto(fixture + "dictation=ready");
  await button(page, "Library").click();
  const search = page.locator(".ws-search input");
  await search.fill("A phrase outside the fictional library");
  await button(page, "Files").click();
  await button(page, "Clear search and filters").press("Enter");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(button(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(
    page
      .locator(".ws-document-row")
      .filter({ hasText: "Product design review" }),
  ).toBeVisible();
});

test("Library readers replace the local-only claim until access is revoked", async ({
  page,
}) => {
  await page.goto(fixture + "dictation=ready");
  await button(page, "Settings").click();
  await page.getByRole("tab", { name: "Privacy & storage" }).click();
  const reader = page.getByRole("switch", {
    name: "Let AI apps read your library",
  });
  const status = page.locator(".ws-sidebar-bottom > p");
  await reader.press("Space");
  await expect(status).toContainText("AI apps can read your library");
  await expect(status).not.toContainText("Everything stays");
  await reader.press("Space");
  await expect(status).toContainText("Everything stays");
});

test("Compact dark Home reaches settings, Trash, filtered results and the original agenda", async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto(fixture + "calendar&theme=dark&dictation=ready");
  const sidebar = page.locator(".ws-sidebar");
  await button(page, "Settings").click();
  await expect(
    page.getByRole("tab", { name: "Privacy & storage" }),
  ).toBeVisible();
  await button(page, "Trash").click();
  await expect(
    page.getByRole("heading", { name: "Trash", exact: true }),
  ).toBeVisible();
  await button(page, "Library").click();
  await button(page, "Files").click();
  const rows = page.locator(".ss-library-view .ws-document-row");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Research interview");
  await button(page, "All").click();
  await expect(rows.filter({ hasText: "Product design review" })).toBeVisible();
  await button(page, "Home").click();
  await expect(button(page, "Join Team standup")).toBeInViewport();
  await expect(
    sidebar.getByRole("button", { name: "Home", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});
