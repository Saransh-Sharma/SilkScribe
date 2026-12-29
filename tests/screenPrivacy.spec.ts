import { test, expect } from "@playwright/test";

test("screen context is inspectable and reviewing redaction cannot itself change a meeting", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html");
  const meeting = page
    .getByText("Product design review", { exact: true })
    .first();
  await expect(meeting).toBeVisible();
  await page.evaluate(() => {
    const calls: string[] = [];
    Object.assign(window, { privacyCalls: calls });
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (cmd: string, args: { request: unknown }) => {
          if (cmd === "workspace_screen") {
            return JSON.stringify({
              evidence: [
                {
                  start: 2,
                  end: 8,
                  kind: "slide",
                  text: "Synthetic heading",
                  platform: "Meet",
                },
              ],
              matches: { p2: "Sam" },
              defaults: { p2: "Speaker 2" },
            });
          }
          if (cmd === "workspace_privacy") {
            const request = args.request as { action: string };
            calls.push(request.action);
            return {
              days: 0,
              expires: null,
              pending: false,
              redacted: request.action === "redact",
            };
          }
          return null;
        },
      },
    });
  });
  await meeting.click();
  await page.getByRole("button", { name: /Screen evidence/ }).click();
  await expect(
    page.getByText("Synthetic heading", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Restore Speaker 2" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Privacy", exact: true }).click();
  await page.getByRole("button", { name: /Review redaction/ }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Priya");
  await expect(dialog).toContainText("0:02");
  await expect(dialog).toContainText("0:08");
  await expect(dialog).toContainText("previous exports");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(
    await page.evaluate(() => Reflect.get(window, "privacyCalls")),
  ).not.toContain("redact");
  await page.getByRole("button", { name: /Review redaction/ }).click();
  await dialog.getByRole("button", { name: "Redact permanently" }).click();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "privacyCalls")))
    .toContain("redact");
});
