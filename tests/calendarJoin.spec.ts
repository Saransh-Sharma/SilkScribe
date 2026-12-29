import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // Test the real Home and orb listeners without opening an external call.
  await page.addInitScript(() => {
    const calls: unknown[] = [];
    const events = new Map<string, number>();
    const callbacks = new Map<number, (message: unknown) => void>();
    Object.assign(window, {
      joinCalls: calls,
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
          args: { event: string; handler: number },
        ) => {
          switch (command) {
            case "plugin:event|listen":
              events.set(args.event, args.handler);
              return args.handler;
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
              if (note) {
                const callback = events.get("workspace-open-document")!;
                callbacks.get(callback)?.({
                  payload: note.slice("fixture-notes-".length),
                });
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
  await agenda.getByText("Team standup").click();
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
