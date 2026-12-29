import { expect, test } from "@playwright/test";

const fixture = "/playwright/workspace-fixture.html";

test("Ruido renders offline to native stereo PCM and a capture cancels pending feedback", async ({
  page,
}) => {
  await page.goto(fixture);
  await expect(page.getByText("Product design review").first()).toBeVisible();
  const results = await page.evaluate(async () => {
    const calls: (string | null)[] = [];
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (command: string, args: { pcm: string | null }) => {
          if (command === "workspace_cue") calls.push(args.pcm);
        },
      },
    });
    // A real-time Web Audio path would bypass the selected native route.
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: class {
        constructor() {
          throw Error("Real-time context is forbidden");
        }
      },
    });
    const modulePath = "/src/components/workspace/meetingCues.ts";
    const cues = await import(modulePath);
    const waitForCall = async (count: number) => {
      for (let i = 0; i < 200 && calls.length < count; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    cues.play("open");
    cues.stopAll();
    cues.play("select");
    await waitForCall(2);
    cues.play("open");
    await waitForCall(3);
    return calls.map((pcm) => {
      if (pcm === null) return null;
      const bytes = atob(pcm);
      return {
        audible: /[^\x00]/.test(bytes),
        stereo: bytes.length % 4 === 0,
        bounded: bytes.length <= 192000,
      };
    });
  });
  const valid = { audible: true, stereo: true, bounded: true };
  expect(results).toEqual([null, valid, valid]);
});

test("screen consent loss clears the picker and requires explicit recovery", async ({
  page,
}) => {
  await page.goto(fixture);
  await page.getByRole("button", { name: "Record meeting" }).first().click();
  await page.getByLabel("Title").fill("Screen permission check");
  await page.evaluate(() => {
    let enabled = true;
    let revoked = false;
    Object.assign(window, {
      revokeScreen: () => {
        revoked = true;
      },
    });
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (command: string, args: { request: string }) => {
          if (command !== "workspace_screen") return null;
          const { action } = JSON.parse(args.request);
          if (action === "windows") {
            return JSON.stringify({
              windows: [{ label: "Synthetic call", token: "one" }],
            });
          }
          if (action === "resume") {
            revoked = false;
            enabled = true;
          }
          if (revoked) enabled = false;
          return JSON.stringify({
            enabled,
            consent: true,
            issue: revoked ? "Screen access suspended" : "",
            platform: enabled ? "Meet" : "",
            vision: enabled ? "Loading SmolVLM…" : "",
            visionSeconds: enabled ? 73 : undefined,
          });
        },
      },
    });
  });
  await page
    .getByRole("button", { name: "Start recording", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Reading Meet" }),
  ).toBeVisible();
  const progress = page.getByRole("progressbar", { name: "Loading SmolVLM…" });
  await expect(progress).toBeVisible();
  await expect(page.locator(".ws-screen").getByText("1:13")).toBeVisible();
  const trigger = page.getByRole("button", {
    name: "Call window",
    exact: true,
  });
  await trigger.focus();
  await trigger.press("Enter");
  const picker = page.getByRole("group", {
    name: "Choose your current meeting window.",
  });
  await expect(picker.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(picker).toBeHidden();
  await trigger.press("Enter");
  const row = page.getByRole("button", { name: "Synthetic call" });
  await expect(row).toBeVisible();
  await page.evaluate(() => Reflect.get(window, "revokeScreen")());
  await expect(page.getByText("Screen access suspended")).toBeVisible();
  await expect(row).toBeHidden();
  await expect(progress).toBeHidden();
  await page.getByRole("button", { name: "Resume screen" }).click();
  await expect(
    page.getByRole("button", { name: "Reading Meet" }),
  ).toBeVisible();
});
