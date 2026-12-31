import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // Test the real Home and orb listeners without opening an external call.
  await page.addInitScript(() => {
    const calls: unknown[] = [];
    const events = new Map<string, number>();
    const callbacks = new Map<number, (message: unknown) => void>();
    const replies = new Map<string, (opened: boolean) => void>();
    const acks: unknown[] = [];
    let nonce = 0;
    function requestJoin(id: string, timeout = 15000, prepare_capture = false) {
      const ack = "calendar-note-ack-" + String(++nonce).padStart(43, "A");
      return new Promise<boolean>((resolve, reject) => {
        const callback = callbacks.get(events.get("workspace-join-note")!);
        if (!callback) {
          reject(new Error("Main editor is not listening for Join"));
          return;
        }
        replies.set(ack, resolve);
        const payload = {
          id,
          ack,
          prepare_capture,
          expires_at: Date.now() + timeout,
        };
        callback({ payload });
        if (prepare_capture) callback({ payload });
      });
    }
    Object.assign(window, {
      joinCalls: calls,
      joinAcks: acks,
      requestJoin,
      __TAURI_EVENT_PLUGIN_INTERNALS__: {
        unregisterListener: (_event: string, id: number) =>
          callbacks.delete(id),
      },
      __TAURI_INTERNALS__: {
        transformCallback(handler: (message: unknown) => void) {
          const id = Math.random();
          callbacks.set(id, handler);
          return id;
        },
        invoke: async (
          command: string,
          args: {
            event: string;
            handler: number;
            target?: { kind: string };
            payload?: { id: string; opened: boolean };
          },
        ) => {
          switch (command) {
            case "plugin:event|listen":
              events.set(args.event, args.handler);
              return args.handler;
            case "plugin:event|emit_to":
              if (
                args.target?.kind === "App" &&
                args.payload &&
                replies.has(args.event)
              ) {
                acks.push(args.payload);
                replies.get(args.event)?.(args.payload.opened);
                replies.delete(args.event);
              }
              return null;
            case "meeting_orb_snapshot":
              return {
                phase: "prompt",
                document_id: null,
                title: "",
                prompt: {
                  app: null,
                  choices: [
                    { id: "first", start: 100, title: null, join: true },
                    { id: "second", start: 100, title: null, join: true },
                  ],
                },
              };
            case "workspace_recording_status":
              return { document_id: null };
            case "calendar_prompt": {
              calls.push(args);
              if (calls.length === 1) throw "This meeting has changed.";
              const note = Object.keys(localStorage).find((key) =>
                key.startsWith("fixture-notes-"),
              );
              if (
                note &&
                !(await requestJoin(note.slice("fixture-notes-".length)))
              ) {
                throw "Couldn’t open the note.";
              }
              return null;
            }
            case "workspace_recording_start":
            case "meeting_orb_answer_prompt":
            case "plugin:opener|open_url":
              calls.push(command);
          }
          return null;
        },
      },
    });
  });
});

test("Home Join retries the occurrence and reopens prepared notes without recording", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?calendar");
  const agenda = page.getByRole("region", { name: "Coming up" });
  await expect(agenda.getByRole("button", { name: /Join Design/ })).toHaveCount(
    0,
  );
  await agenda
    .locator(".ss-open-event")
    .filter({ hasText: "Team standup" })
    .click();
  const draft = page.getByRole("textbox", { name: "Your notes" });
  await draft.fill("Prepared privately");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  const join = agenda.getByRole("button", { name: "Join Team standup" });
  await join.click();
  await expect(page.getByText("This meeting has changed.")).toBeVisible();
  await expect(join).toBeEnabled();
  await join.click();
  await expect(draft).toHaveValue("Prepared privately");
  await expect(
    page.getByRole("button", { name: "Record this meeting" }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "joinAcks")))
    .toEqual([{ id: expect.any(String), opened: true }]);
  const request = { action: "join-home", id: "standup@1" };
  expect(await page.evaluate(() => Reflect.get(window, "joinCalls"))).toEqual([
    request,
    request,
  ]);
});

test("orb Join needs an explicit choice and only sends the chosen occurrence", async ({
  page,
}) => {
  await page.goto("/src/meeting-orb/index.html");
  const join = page.getByRole("button", { name: "Join", exact: true });
  await expect(page.getByText("Which meeting?")).toBeVisible();
  await expect(join).toHaveCount(0);
  await page.getByRole("button", { name: /Meeting 2/ }).click();
  await join.click();
  await expect(page.getByRole("alert")).toHaveText("This meeting has changed.");
  await expect(join).toBeEnabled();
  await join.click();
  const request = { action: "join", id: "second" };
  expect(await page.evaluate(() => Reflect.get(window, "joinCalls"))).toEqual([
    request,
    request,
  ]);
});

test("a Join from the alert keeps the current note on a failed save and acknowledges a fresh retry", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?calendar");
  await page
    .getByRole("region", { name: "Coming up" })
    .locator(".ss-open-event")
    .filter({ hasText: "Team standup" })
    .click();
  const draft = page.getByRole("textbox", { name: "Your notes" });
  await expect(draft).toBeVisible();
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (
        key.startsWith("fixture-notes-") &&
        !Reflect.get(window, "allowDraftSave")
      )
        throw new Error("Test disk full");
      return save.call(this, key, value);
    };
  });
  await draft.fill("Keep this unsaved thought");
  const request = () =>
    page.evaluate(() => Reflect.get(window, "requestJoin")("one"));
  expect(await request()).toBe(false);
  await expect(draft).toHaveValue("Keep this unsaved thought");
  await expect(
    page.locator('input[value="Product design review"]'),
  ).toHaveCount(0);
  await page.evaluate(() => Reflect.set(window, "allowDraftSave", true));
  expect(await request()).toBe(true);
  await expect(
    page.locator('input[value="Product design review"]'),
  ).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "joinAcks"))).toEqual([
    { id: "one", opened: false },
    { id: "one", opened: true },
  ]);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).some(
        (key) =>
          key.startsWith("fixture-notes-") &&
          localStorage.getItem(key) === "Keep this unsaved thought",
      ),
    ),
  ).toBe(true);
});

test("an expired Join or a missing note never authorizes navigation", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?calendar");
  const agenda = page.getByRole("region", { name: "Coming up" });
  await expect(agenda).toBeVisible();
  expect(
    await page.evaluate(() => Reflect.get(window, "requestJoin")("one", -100)),
  ).toBe(false);
  expect(
    await page.evaluate(() => Reflect.get(window, "requestJoin")("missing")),
  ).toBe(false);
  await expect(agenda).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "joinAcks"))).toEqual([
    { id: "one", opened: false },
    { id: "missing", opened: false },
  ]);
});

test("a notification opens recording setup once, without starting capture", async ({
  page,
}) => {
  await page.goto("/playwright/workspace-fixture.html?calendar");
  await expect(page.getByRole("region", { name: "Coming up" })).toBeVisible();
  expect(
    await page.evaluate(() =>
      Reflect.get(window, "requestJoin")("one", 15000, true),
    ),
  ).toBe(true);
  await expect(page.locator(".ss-create-view")).toBeVisible();
  await expect(
    page.locator('.ss-create-view input[value="Product design review"]'),
  ).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, "joinAcks"))).toEqual([
    { id: "one", opened: true },
  ]);
  expect(await page.evaluate(() => Reflect.get(window, "joinCalls"))).toEqual(
    [],
  );
});
