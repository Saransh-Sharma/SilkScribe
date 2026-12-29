import { test, expect } from "@playwright/test";

const before =
  "- Unrelated sentinel\n  - [x] I will send the budget on Friday\n- Final private thought";
const target = "  - [x] I will send the budget on Friday";

test.beforeEach(async ({ page }) => {
  await page.goto("/playwright/workspace-fixture.html");
  await page.getByText("Product design review", { exact: true }).click();
  await page.getByRole("textbox", { name: "Your notes" }).fill(before);
  await page.evaluate(() => {
    const requests: unknown[] = [];
    let respond: () => void;
    Object.assign(window, {
      requests,
      finishRewrite: () => respond(),
      __TAURI_INTERNALS__: {
        invoke: async (command: string, args: unknown) => {
          if (command === "workspace_cancel_ask") requests.push("cancel");
          if (command !== "workspace_run_recipe") return null;
          requests.push(args);
          await new Promise<void>((resolve) => {
            respond = resolve;
          });
          return {
            answer: "Send the budget on Friday.",
            sources: [],
            truncated: false,
          };
        },
      },
    });
  });
});

test("private chat revises one selected task with review and undo", async ({
  page,
}) => {
  const notes = page.getByRole("textbox", { name: "Your notes" });
  await notes.press("ArrowUp");
  await page
    .getByRole("button", { name: "Ask chat to rewrite this bullet" })
    .click();
  await page.getByLabel("Ask for a change").fill("Shorter please");
  await page.getByRole("button", { name: "Suggest rewrite" }).click();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "requests").length))
    .toBe(1);
  const [request] = await page.evaluate(() => Reflect.get(window, "requests"));
  expect(request.recipe).toBe("rewrite_bullet");
  expect(request.documentIds).toEqual(["one"]);
  expect(JSON.parse(request.instruction)).toEqual({
    line: 1,
    original: target,
    instruction: "Shorter please",
    revision: 0,
  });
  await page.evaluate(() => Reflect.get(window, "finishRewrite")());
  const draft = page.getByLabel("Suggested replacement");
  await expect(draft).toHaveValue("Send the budget on Friday.");
  await expect(notes).toHaveValue(before);
  await draft.fill("Send budget Friday.");
  await page.getByRole("button", { name: "Replace bullet" }).click();
  const after = before.replace(target, "  - [x] Send budget Friday.");
  await expect(notes).toHaveValue(after);
  await notes.press("Control+z");
  await expect(notes).toHaveValue(before);
  await notes.press("Control+Shift+z");
  await expect(notes).toHaveValue(after);
  await page.getByRole("button", { name: "Preview your notes" }).click();
  await expect(page.getByText("Edited from chat")).toBeVisible();
  expect(
    await page.evaluate(() =>
      JSON.stringify(localStorage).includes("Shorter please"),
    ),
  ).toBe(false);
});

test("multi-line selection, cancellation and stale edits cannot replace a bullet", async ({
  page,
}) => {
  const notes = page.getByRole("textbox", { name: "Your notes" });
  const button = page.getByRole("button", {
    name: "Ask chat to rewrite this bullet",
  });
  await notes.selectText();
  await button.click();
  await expect(page.getByText(/Place the cursor in one bullet/)).toBeVisible();
  await expect(page.getByLabel("Ask for a change")).toHaveCount(0);
  for (const [index, reason] of ["cancel", "edit"].entries()) {
    await notes.press("ArrowRight");
    await button.click();
    await page.getByLabel("Ask for a change").fill("Shorter");
    await page.getByRole("button", { name: "Suggest rewrite" }).click();
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, "requests").length))
      .toBe(1 + index * 2);
    if (reason === "cancel")
      await page.getByRole("button", { name: "Stop rewrite" }).click();
    else await notes.fill("- Fresh manual wording");
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, "requests").length))
      .toBe(2 + index * 2);
    await page.evaluate(() => Reflect.get(window, "finishRewrite")());
    await expect(page.getByLabel("Suggested replacement")).toHaveCount(0);
    await expect(notes).toHaveValue(
      reason === "cancel" ? before : "- Fresh manual wording",
    );
  }
});
