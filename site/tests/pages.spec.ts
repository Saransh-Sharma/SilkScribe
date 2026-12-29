import { test, expect } from "@playwright/test";
for (const width of [320, 375, 768, 1024, 1440]) {
  test("Explore a meeting and draft at " + width, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    await page.setViewportSize({ width, height: 880 });
    await page.goto("/");
    const check = async () => {
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      expect(
        await page.evaluate(
          () =>
            Array.from(document.querySelectorAll("a[href^='#']")).filter(
              (a) => !document.getElementById(a.getAttribute("href")!.slice(1)),
            ).length,
        ),
      ).toBe(0);
      await expect(page.locator("h1")).toHaveCount(1);
    };
    await check();
    await page.getByRole("button", { name: /Budget approval/ }).click();
    await expect(page.locator(".evidence blockquote")).toContainText(
      "hasn’t been approved",
    );
    await page.getByRole("button", { name: "Transcript", exact: true }).click();
    await page.getByRole("button", { name: /Sam.*revised plan/ }).click();
    await expect(page.locator(".speaker")).toContainText("Sam");
    await page.getByRole("button", { name: "Follow-up", exact: true }).click();
    await expect(page.locator(".passages")).toContainText("Thursday");
    await page.getByRole("button", { name: "Check the notes" }).click();
    await expect(
      page.getByRole("button", { name: /Sam will send/ }),
    ).toHaveAttribute("aria-pressed", "true");
    const recipes = page.locator(".choices button");
    for (const recipe of await recipes.all()) {
      await recipe.click();
      await expect(page.locator(".draft h3")).toHaveText(
        await recipe.innerText(),
      );
      await check();
    }
    await page.locator(".mast .compact").click();
    await expect(page).toHaveURL(/#get$/);
    await expect(
      page.getByRole("link", { name: "View Mac releases" }),
    ).toHaveAttribute("href", /\/releases\/latest$/);
    const openMenu = async () => {
      if (width <= 800)
        await page.getByRole("button", { name: "Open navigation" }).click();
    };
    await openMenu();
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByText("Support")
      .click();
    await expect(page.locator("#hinglish")).toBeVisible();
    await check();
    await openMenu();
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByText("Privacy")
      .click();
    await expect(page.locator("#screen")).toBeVisible();
    await check();
    await page.locator(".mast .brand").click();
    await expect(page.locator("#meeting")).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test("All three pages contain meaningful HTML without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
  for (const path of ["/", "/privacy/", "/support/"]) {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("main p").first()).toBeVisible();
    await expect(page.locator("footer a").first()).toBeVisible();
  }
  await page.close();
});

test("The example can be downloaded and imported intact", async ({ page }) => {
  await page.goto("/");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download the sample transcript" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("launch-review.vtt");
  const { readFile } = await import("node:fs/promises");
  expect(await readFile(await download.path(), "utf8")).toBe(
    await readFile("docs/product/examples/launch-review.vtt", "utf8"),
  );
});
test("Keyboard navigation on small screens", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 754 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByText("Meetings"),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
});
