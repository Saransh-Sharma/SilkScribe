import { test, expect, type Page } from "@playwright/test";
const workspace = "/playwright/workspace-fixture.html?noMac&screen=";
const requests = (page: Page) =>
  page.evaluate(() => Reflect.get(window, "meetingScreenCalls") as string[]);
const options = (page: Page) =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem("fixture-start")!).screen,
  );
const setup = async (page: Page, mode: string) => {
  await page.goto(workspace + mode);
  await page.getByRole("button", { name: "New note" }).click();
  await page
    .getByRole("textbox", { name: "Your notes" })
    .fill("Keep this private.");
  await page.locator("#capture-mode").click();
};
for (const mode of ["slow", "failed", "denied"]) {
  test(
    "optional screen " +
      mode +
      " does not block a private note or mic-only capture",
    async ({ page }) => {
      await setup(page, mode);
      const toggle = page.getByRole("checkbox", {
        name: "Use screen context for this meeting",
      });
      await expect(toggle).not.toBeChecked();
      expect(await requests(page)).not.toContain("request");
      if (mode === "denied") {
        await toggle.click();
        await expect(page.getByText(/Allow Screen Recording/)).toBeVisible();
        await expect(toggle).not.toBeChecked();
      }
      await page.getByRole("button", { name: "Record mic only" }).click();
      await expect(page.locator(".ws-recording-bar")).toHaveAttribute(
        "data-state",
        "recording",
      );
      await expect(
        page.getByRole("textbox", { name: "Your notes" }),
      ).toHaveValue("Keep this private.");
      expect(await options(page)).toMatchObject({
        enabled: false,
        snapshots: false,
      });
      expect(await requests(page)).not.toContain("enable");
    },
  );
}
test("a selected call and explicitly saved slide stay local to this meeting", async ({
  page,
}) => {
  await page.setViewportSize({ width: 860, height: 680 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await setup(page, "enabled");
  const checkbox = (name: string) => page.getByRole("checkbox", { name });
  await expect(checkbox("Identify speakers")).toBeChecked();
  await expect(checkbox("Save selected slides")).not.toBeChecked();
  await checkbox("Save selected slides").check();
  await checkbox("Understand shared content").uncheck();
  await expect(checkbox("Save selected slides")).not.toBeChecked();
  await expect(checkbox("Save selected slides")).toBeDisabled();
  await checkbox("Understand shared content").check();
  await checkbox("Save selected slides").check();
  await checkbox("Identify speakers").uncheck();
  await page.getByRole("button", { name: "Call window" }).click();
  await page.getByRole("button", { name: "Meet · Design review" }).click();
  await page.getByRole("button", { name: "Record mic only" }).click();
  const bar = page.locator(".ws-recording-bar");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const save = button("Save current slide");
  await expect(save).toBeEnabled();
  expect(await options(page)).toEqual({
    enabled: true,
    speakers: false,
    presentations: true,
    snapshots: true,
    token: "call-1",
  });
  expect(await requests(page)).not.toContain("enable");
  expect(await requests(page)).not.toContain("saveSlide");
  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(save).toBeDisabled();
  await bar.getByRole("button", { name: "Resume" }).click();
  await save.click();
  await expect(button("View slide")).toBeVisible();
  expect(await requests(page)).not.toContain("readSlide");
  await button("View slide").click();
  await expect(
    page.getByRole("img", { name: "Saved slide at 0:11" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button("Stop screen").click();
  await expect(bar).toHaveAttribute("data-state", "recording");
  await expect(button("Save current slide")).toHaveCount(0);
  await button("Delete slide").click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Cancel" })
    .click();
  expect(await requests(page)).not.toContain("deleteSlide");
  await button("Delete slide").click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete slide" })
    .click();
  await expect(button("View slide")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Your notes" })).toHaveValue(
    "Keep this private.",
  );
});
test("review timestamped speaker evidence, confirm, restore, undo, and clear deliberately", async ({
  page,
}) => {
  await page.goto(workspace + "enabled");
  await page
    .getByText("Product design review", { exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Review speaker names" }).click();
  await page.getByText("Why this name?").click();
  await expect(
    page.getByText("Meet highlighted Sam during 3 speaking turns (0:13)."),
  ).toBeVisible();
  await expect(page.locator(".ws-screen-name").getByText("0:43")).toBeVisible();
  await page.getByRole("button", { name: "Confirm Sam" }).click();
  await expect(page.getByText("Sam · Confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Restore Speaker 2" }).click();
  await expect(page.getByText("Sam · Dismissed")).toBeVisible();
  await page.getByRole("button", { name: "Undo dismissal" }).click();
  await expect(page.getByText("Sam · From screen cues")).toBeVisible();
  await page.getByRole("button", { name: "Remove screen context" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Cancel" })
    .click();
  expect(await requests(page)).not.toContain("clear");
  await page.getByRole("button", { name: "Remove screen context" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove permanently" })
    .click();
  await expect(
    page.getByRole("button", { name: /Screen evidence/ }),
  ).toHaveCount(0);
  expect((await requests(page)).filter((s) => s === "speaker")).toHaveLength(3);
  expect(await requests(page)).toContain("clear");
});
test("the collapsed orb signals screen use and Stop screen leaves audio running", async ({
  page,
}) => {
  await page.goto(
    "/playwright/presentation-fixture.html?view=meeting-orb&interactive&screen",
  );
  await expect(page.locator(".orb")).toHaveAccessibleName(/Reading Meet/);
  await page.locator(".orb").click();
  await page.getByRole("button", { name: "Stop screen" }).click();
  await expect(page.locator(".orb-screen")).toHaveCount(0);
  await expect(page.locator(".orb-stage")).toHaveAttribute(
    "data-state",
    "recording",
  );
});

test("a manual speaker correction stays authoritative and has a scoped undo", async ({
  page,
}) => {
  await page.goto(workspace + "enabled");
  await page
    .getByText("Product design review", { exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Review speaker names" }).click();
  await page
    .getByRole("button", { name: "Rename speaker", exact: true })
    .click();
  await page.getByRole("textbox", { name: "Rename speaker" }).fill("Samar");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("button", { name: "Undo rename" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm Sam" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Undo rename" }).click();
  await expect(page.getByRole("button", { name: "Undo rename" })).toHaveCount(
    0,
  );
  expect(await requests(page)).not.toContain("speaker");
});

test("speaker timestamps are playable only with a local playback source", async ({
  page,
}) => {
  await page.goto(workspace + "enabled&audio=wav");
  await page
    .getByText("Product design review", { exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Review speaker names" }).click();
  await page.getByText("Why this name?").click();
  const panel = page.locator(".ws-screen-name");
  await expect(
    panel.getByRole("button", { name: "Play audio at 0:09" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: /Play audio at/ }),
  ).toHaveCount(3);
  await page.goto(workspace + "enabled");
  await page
    .getByText("Product design review", { exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Review speaker names" }).click();
  await page.getByText("Why this name?").click();
  await expect(
    panel.getByRole("button", { name: /Play audio at/ }),
  ).toHaveCount(0);
});
