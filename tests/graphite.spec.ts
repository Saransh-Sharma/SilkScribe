import { expect, test } from "@playwright/test";

for (const theme of ["dark", "light"]) {
  test(`Field Notes ${theme} opens saved meetings and keeps the voice workspace reachable`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1220, height: 820 });
    await page.emulateMedia({ colorScheme: theme as "dark" | "light" });
    await page.goto(
      "/playwright/workspace-fixture.html?calendar&dictation=ready&theme=" +
        theme,
    );
    const pin = page.getByRole("button", {
      name: "Pinned note · Product design review",
    });
    await expect(pin).toBeVisible();
    await expect(page.locator(".ws-shell")).toHaveCSS(
      "background-color",
      theme === "dark" ? "rgb(16, 30, 50)" : "rgb(255, 251, 243)",
    );
    await expect(page.locator(".ss-agenda-event").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "artifacts/graphite-" + theme + ".png",
      animations: "disabled",
    });
    await pin.click();
    await expect(page.locator(".ws-transcript")).toBeVisible();
    await page.getByRole("tab", { name: "Transcript", exact: true }).click();
    await expect(page.locator(".ws-segment").first()).toBeVisible();
    await page.screenshot({
      path: "artifacts/graphite-transcript-" + theme + ".png",
      animations: "disabled",
    });
    await page.getByRole("button", { name: "Toggle sidebar" }).click();
    await page
      .getByRole("button", { name: "Voice typing", exact: true })
      .click();
    await expect(page.locator(".voice-panel")).toBeVisible();
    await page.screenshot({
      path: "artifacts/graphite-voice-" + theme + ".png",
      animations: "disabled",
    });
    await page.setViewportSize({ width: 820, height: 640 });
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "New note", exact: true }),
    ).toBeVisible();
    for (const selector of [".ws-sidebar", ".ws-main"])
      expect(
        await page
          .locator(selector)
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: "artifacts/graphite-compact-" + theme + ".png",
      animations: "disabled",
    });
  });
  test(`Signal ${theme} renders the measured waveform without a GPU canvas`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 400, height: 116 });
    await page.emulateMedia({
      reducedMotion: "no-preference",
      colorScheme: theme as "dark" | "light",
    });
    await page.goto(
      "/playwright/presentation-fixture.html?view=overlay&state=recording&theme=" +
        theme,
    );
    await expect(page.locator(".overlay-signal path")).toBeVisible();
    await expect(page.locator(".overlay-clock, time")).toHaveCount(0);
    await expect(page.locator(".overlay-record-dot")).toBeVisible();
    await expect(page.locator(".fn-face, .ss-glow")).toHaveCount(0);
    await expect(page.locator("canvas")).toHaveCount(0);
    await page.screenshot({
      path: "artifacts/signal-" + theme + ".png",
      animations: "disabled",
    });
  });
}

test("a newly filed folder opens a scoped library from the sidebar", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html");
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Product design review" }).check();
  await page.getByLabel("Folder name").fill("Product");
  await page.getByRole("button", { name: "Add to folder" }).click();
  const folder = page.getByRole("button", { name: "Open folder · Product" });
  await expect(folder).toBeVisible();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await folder.click();
  await expect(page.locator(".ws-document-row")).toHaveCount(1);
  await expect(page.locator(".ws-document-row")).toContainText(
    "Product design review",
  );
});

test("Signal clears stale audio, releases its waveform and starts the next session quiet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 400, height: 116 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(
    "/playwright/presentation-fixture.html?view=overlay&interactive&theme=dark",
  );
  const signal = (state: string, level?: number) =>
    page.evaluate(
      ([name, value]) =>
        (
          window as unknown as {
            fixtureSignal: (state: string, level?: number) => Promise<void>;
          }
        ).fixtureSignal(name, value),
      [state, level] as const,
    );
  const path = page.locator(".overlay-signal path");
  await expect(page.locator(".overlay-pill")).toBeAttached();
  await expect(async () => {
    await signal("recording");
    await expect(path).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 3000 });
  const quiet = await path.getAttribute("d");
  expect(quiet?.match(/M/g)).toHaveLength(30);
  for (const level of [
    0.1, 0.2, 0.4, 0.1, 0.02, 0.25, 0.6, 0.9, 0.6, 0.2, 0.05, 0.03, 0.5, 0.7,
    0.8, 0.3, 0.1, 0.08, 0.05, 0.25, 0.3, 0.1, 0.15, 0.08, 0.01, 0.2, 0.4, 0.25,
    0.07, 0.01,
  ]) {
    await signal("level", level);
    await page.waitForTimeout(50);
  }
  expect(await path.getAttribute("d")).not.toBe(quiet);
  await page.screenshot({ path: "artifacts/signal-active.png" });
  await expect(path).toHaveAttribute("d", quiet!);
  await signal("transcribing");
  await expect(path).toHaveCount(0);
  await expect(page.locator(".overlay-writing")).toBeVisible();
  await expect(page.getByRole("status")).toHaveAccessibleName("Transcribing");
  await signal("success");
  await expect(page.getByRole("status")).toHaveText(
    "Let’s take the long way home.",
  );
  await expect(page.locator(".overlay-writing, .fn-face")).toHaveCount(0);
  await signal("recording");
  await expect(path).toHaveAttribute("d", quiet!);
  await expect(
    page.locator(".overlay-clock, time, .overlay-result"),
  ).toHaveCount(0);
  await signal("hide");
  await expect(path).toHaveCount(0);
});
