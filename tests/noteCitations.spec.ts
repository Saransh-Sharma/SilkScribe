import { test, expect } from "@playwright/test";

const fixture = "/playwright/workspace-fixture.html";
test("spoken sources and overlapping screen context have distinct keyboard previews and timestamps", async ({
  page,
}) => {
  await page.goto(fixture);
  const meeting = page
    .getByText("Product design review", { exact: true })
    .first();
  await expect(meeting).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (cmd: string) =>
          cmd === "workspace_screen"
            ? JSON.stringify({
                evidence: [
                  {
                    start: 1,
                    end: 2,
                    kind: "slide",
                    text: "Previous presentation",
                    platform: "Meet",
                  },
                  {
                    start: 3,
                    end: 6,
                    kind: "slide",
                    text: "Earlier deadline Friday",
                    platform: "Meet",
                  },
                  {
                    start: 5,
                    end: 6,
                    kind: "visual",
                    text: "Line chart",
                    platform: "Meet",
                  },
                  {
                    start: 6,
                    end: 7,
                    kind: "visible",
                    text: "Unconfirmed person",
                    platform: "Meet",
                  },
                  {
                    start: 8,
                    end: 9,
                    kind: "slide",
                    text: "Outside this turn",
                    platform: "Meet",
                  },
                ],
              })
            : null,
      },
    });
  });
  await meeting.click();
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  const source = page.getByRole("button", { name: "0:02", exact: true });
  const slide = page.getByRole("button", { name: "Shared text 0:03" });
  await expect(slide).toBeVisible();
  await expect(page.locator(".ws-screen-citation")).toHaveCount(2);
  await source.hover();
  await expect(page.getByRole("tooltip")).toContainText("first recording");
  await page.mouse.move(0, 0);
  await slide.focus();
  await expect(page.getByRole("tooltip")).toContainText(
    "Earlier deadline Friday",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toBeHidden();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("complementary", { name: "Shared text" });
  await expect(panel).toBeFocused();
  await expect(panel).toContainText("Meet · 0:03 – 0:06");
  await expect(panel).toContainText("Earlier deadline Friday");
  await expect(panel).not.toContainText("Unconfirmed person");
  await page.keyboard.press("Escape");
  await expect(slide).toBeFocused();
  await page.getByRole("button", { name: "Possible visual 0:05" }).click();
  await expect(
    page.getByRole("complementary", { name: "Possible visual" }),
  ).toContainText("Line chart");
});

test("a local meeting date can be changed and reset after navigation", async ({
  page,
}) => {
  await page.goto(fixture);
  const meeting = page
    .getByText("Product design review", { exact: true })
    .first();
  await meeting.click();
  const edit = page.getByRole("button", { name: /Edit meeting date/ });
  const before = await edit.innerText();
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Edit meeting date" });
  await dialog.getByLabel("Meeting date").fill("2026-04-07");
  await dialog.getByRole("button", { name: "Save date" }).click();
  await expect(dialog).toBeHidden();
  await expect(edit).not.toHaveText(before);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await meeting.click();
  await edit.click();
  await expect(dialog.getByLabel("Meeting date")).toHaveValue("2026-04-07");
  await dialog.getByRole("button", { name: /Use original date/ }).click();
  await dialog.getByRole("button", { name: "Save date" }).click();
  await expect(edit).toHaveText(before);
});
