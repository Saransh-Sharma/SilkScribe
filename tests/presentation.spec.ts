import { expect, test } from "@playwright/test";

const fixture = (query: string) =>
  `/playwright/presentation-fixture.html?${query}`;

test.describe("presentation system", () => {
  test("onboarding lets people pick a shortcut and how it behaves", async ({
    page,
  }) => {
    await page.goto(fixture("view=shortcut"));
    await expect(page.getByText("Option + Space")).toBeVisible();
    const hold = page.getByRole("radio", { name: /Hold to talk/ });
    const toggle = page.getByRole("radio", { name: /Press to start and stop/ });
    await expect(hold).toBeChecked();
    await expect(toggle).not.toBeChecked();
    await expect(page.getByText("Step 5 of 6")).toBeVisible();
  });

  test("the welcome screen lists every setup step on one row", async ({
    page,
  }) => {
    await page.goto(fixture("view=welcome"));
    await expect(page.getByText("Pick a shortcut")).toBeVisible();
    const steps = page.locator("ol[aria-label] > li");
    await expect(steps).toHaveCount(6);
    const tops = await steps.evaluateAll((items) =>
      items.map((item) => Math.round(item.getBoundingClientRect().top)),
    );
    expect(new Set(tops).size).toBe(1);
  });

  test("keeps the native shell composed at the minimum viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto(fixture("view=system"));

    await expect(page.getByText("SilkScribe", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Keep SilkScribe ready to record" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Studio Display/ }),
    ).toBeVisible();
    await expect(page.locator("main")).toHaveCSS("overflow-y", "auto");
  });

  test("preserves logical layout and controls in RTL", async ({ page }) => {
    await page.goto(fixture("view=system&dir=rtl"));

    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(
      page.getByRole("switch", { name: "Audio feedback" }),
    ).toBeChecked();
    await page.getByRole("switch", { name: "Audio feedback" }).focus();
    await page.keyboard.press("Space");
    await expect(
      page.getByRole("switch", { name: "Audio feedback" }),
    ).not.toBeChecked();
  });

  test("uses near-instant transitions when reduced motion is requested", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(fixture("view=system"));

    await expect(page.getByRole("button", { name: "⌘ ⇧ Space" })).toHaveCSS(
      "transition-duration",
      "0.001s",
    );
  });

  test("recomposes without horizontal clipping at 200 percent zoom", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto(fixture("view=system"));
    await page.evaluate(() => {
      document.documentElement.style.zoom = "2";
    });

    await expect(
      page.getByRole("heading", { name: "Keep SilkScribe ready to record" }),
    ).toBeVisible();
    const horizontalOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(horizontalOverflow).toBeLessThanOrEqual(1);
  });
});

test.describe("portalled interactions", () => {
  test("keeps dropdowns in view and restores trigger focus", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 740, height: 520 });
    await page.goto(fixture("view=dropdown"));

    const trigger = page.getByRole("button", { name: "Native Keys" });
    await trigger.click();

    const listbox = page.getByRole("listbox");
    await expect(listbox).toBeVisible();
    const bounds = await listbox.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(740);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(520);

    await page.keyboard.press("ArrowUp");
    await expect(
      page.getByRole("option", { name: "Tauri global shortcut" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(listbox).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("traps dialog focus, closes on Escape, and restores focus", async ({
    page,
  }) => {
    await page.goto(fixture("view=dialog"));

    const dialog = page.getByRole("alertdialog", {
      name: "Delete this local model?",
    });
    // Use the keyboard to give the trigger focus in Safari as well.
    const trigger = page.getByRole("button", { name: "Open dialog" });
    await trigger.focus();
    await trigger.press("Enter");
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Open dialog" }),
    ).toBeFocused();
  });
});

test.describe("deterministic product states", () => {
  for (const state of [
    "active",
    "installed",
    "downloadable",
    "downloading",
    "extracting",
    "switching",
    "error",
  ]) {
    test(`renders the ${state} model state`, async ({ page }) => {
      await page.goto(fixture(`view=model&state=${state}`));
      await expect(page.getByText("Parakeet V3")).toBeVisible();
      await expect(page.locator("body")).not.toContainText("undefined");
    });
  }

  test("keeps copied feedback inside the history row geometry", async ({
    page,
  }) => {
    await page.goto(fixture("view=history"));
    const row = page.getByTestId("history-row");
    const before = await row.boundingBox();

    const copy = page.getByTestId("history-copy-button");
    await copy.click();
    await expect(copy).toHaveAccessibleName(/copied/i);
    const after = await row.boundingBox();
    expect(after?.height).toBe(before?.height);
  });

  test("keeps onboarding action reachable at minimum height", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 640 });
    await page.goto(fixture("view=onboarding"));

    await expect(
      page.getByRole("button", { name: "Open System Settings" }),
    ).toBeVisible();
    await expect(page.locator('li[aria-current="step"]')).toContainText(
      "Accessibility",
    );
  });

  const OVERLAY_STATES = [
    "recording",
    "transcribing",
    "processing",
    "success",
    "error",
    "cancelled",
    "empty",
  ] as const;

  const STATE_LABELS: Record<string, string> = {
    recording: "Listening",
    transcribing: "Transcribing",
    processing: "Cleaning up",
    success: "Let’s take the long way home.",
    error: "Didn’t work",
    cancelled: "Cancelled",
    empty: "Didn’t catch that",
  };

  /** Perceived brightness, for the light/dark ink assertion below. */
  const luminance = (rgb: string) => {
    const [r, g, b] = (rgb.match(/\d+(\.\d+)?/g) ?? ["0", "0", "0"]).map(
      Number,
    );
    const channel = (value: number) => {
      const v = value / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };

  for (const theme of ["light", "dark"] as const) {
    for (const state of OVERLAY_STATES) {
      test(`announces the ${state} overlay state (${theme})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 460, height: 180 });
        await page.goto(
          fixture(`view=overlay&state=${state}&theme=${theme}&detail=1`),
        );

        const status = page.getByRole("status");
        await expect(status).toBeVisible();
        // Announce the delivered words on success, the state for every other phase.
        await expect(status).toHaveAttribute(
          "aria-label",
          new RegExp(STATE_LABELS[state]),
        );
        if (state !== "recording" && state !== "transcribing") {
          await expect(status).toContainText(/\S+/);
        }
      });
    }

    test(`inverts the overlay ink for the ${theme} pill`, async ({ page }) => {
      await page.setViewportSize({ width: 460, height: 180 });
      // `cancelled` renders its label in plain ink; `error` is deliberately red
      // in both themes, so it cannot carry this assertion.
      await page.goto(fixture(`view=overlay&state=cancelled&theme=${theme}`));

      // "It renders" would not catch a light variant that forgot to flip its
      // ink, which is the most likely theming regression here.
      const ink = await page
        .locator(".overlay-label")
        .evaluate((el) => getComputedStyle(el).color);
      const expectsDarkInk = theme === "light";
      expect(luminance(ink) < 0.5).toBe(expectsDarkInk);
    });
  }

  for (const theme of ["light", "dark"]) {
    test(`directs uncertain speech to the dictation list (${theme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 320, height: 120 });
      await page.goto(
        fixture(
          `view=overlay&state=error&code=backgroundReview&theme=${theme}`,
        ),
      );
      const status = page.getByRole("status");
      await expect(status).toHaveAccessibleName(
        "Possible background voice. Review in All dictations",
      );
      await expect(status).not.toContainText("Didn’t work");
      await expect(status.locator(".overlay-detail")).toBeVisible();
      expect(
        await status.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight,
        ),
      ).toBe(true);
    });
  }

  test("names the app and style while cleanup writes for it", async ({
    page,
  }) => {
    await page.goto(fixture("view=overlay&state=processing&detail=1"));
    await expect(page.getByRole("status")).toContainText(
      "Slack · Casual · Nearby text",
    );
  });

  test("marks a spoken command apart from dictation", async ({ page }) => {
    await page.setViewportSize({ width: 460, height: 180 });
    await page.goto(fixture("view=overlay&state=recording&mode=command"));
    const status = page.getByRole("status");
    await expect(status).toHaveAttribute(
      "aria-label",
      "Listening for a command",
    );
    await expect(page.locator(".overlay-mode")).toHaveText("Command");

    // While it runs, the label says what it's doing and the detail quotes
    // what was heard.
    await page.goto(fixture("view=overlay&state=processing&mode=edit"));
    await expect(page.locator(".overlay-label")).toHaveText("Editing");
    await expect(page.locator(".overlay-detail")).toHaveText(
      "make this sound friendlier",
    );
    await page.goto(fixture("view=overlay&state=processing&mode=write"));
    await expect(page.locator(".overlay-label")).toHaveText("Writing");
  });

  test("shows live text under the waveform without announcing it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 460, height: 180 });
    const words =
      "so the plan for next week is to finish the onboarding screens and then review them with Priya";
    await page.goto(
      fixture(
        `view=overlay&state=recording&partial=${encodeURIComponent(words)}`,
      ),
    );
    const line = page.locator(".overlay-partial");
    await expect(line).toHaveAttribute("aria-hidden", "true");
    // The newest words are the ones kept.
    await expect(line).toContainText("review them with Priya");
    await expect(line).toHaveText(/^…/);
    await expect(page.getByRole("status")).toHaveAttribute(
      "aria-label",
      "Listening",
    );
    const fits = await line.evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(fits).toBe(true);
  });

  test("says when the mic hears nothing", async ({ page }) => {
    await page.setViewportSize({ width: 460, height: 180 });
    await page.goto(fixture("view=overlay&state=recording&silent=1"));
    const line = page.locator(".overlay-silence");
    await expect(line).toHaveText("Can’t hear anything. Check your mic.");
    const fits = await line.evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(fits).toBe(true);
    // Read out once through the indicator's status, not as live text.
    await expect(page.getByRole("status")).toHaveAttribute(
      "aria-label",
      /Can’t hear anything/,
    );
  });

  test("shows when a tap made the recording hands-free", async ({ page }) => {
    await page.setViewportSize({ width: 460, height: 180 });
    await page.goto(fixture("view=overlay&state=recording&locked=1"));
    await expect(page.getByRole("status")).toHaveAttribute(
      "aria-label",
      /hands-free.*Esc to cancel/,
    );
    await expect(page.locator(".overlay-mode")).toHaveText("Hands-free");
    await page.goto(
      fixture("view=overlay&state=recording&locked=1&mode=command"),
    );
    await expect(page.locator(".overlay-mode")).toHaveText(
      "Command · Hands-free",
    );
  });

  test("explains a command that couldn't run without overflowing", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 460, height: 180 });
    for (const code of [
      "commandNeedsSetup",
      "commandTimedOut",
      "commandPassword",
    ]) {
      await page.goto(
        fixture(`view=overlay&state=error&mode=write&code=${code}`),
      );
      const detail = page.locator(".overlay-detail");
      await expect(detail).toBeVisible();
      const fits = await detail.evaluate(
        (el) => el.scrollWidth <= el.clientWidth,
      );
      expect(fits, code).toBe(true);
    }
  });

  test("the small signal honors paused motion without a timer or avatar", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 400, height: 116 });
    await page.goto(fixture("view=overlay&state=recording&paused"));
    await expect(page.locator(".fn-face, .ss-glow")).toHaveCount(0);
    await expect(page.locator(".overlay-record-dot")).toBeVisible();
    await expect(page.locator(".overlay-lightweight-label")).toHaveText(
      "Listening",
    );
    await expect(
      page.locator("time, .overlay-signal, .overlay-clock"),
    ).toHaveCount(0);
  });

  test("success shows only the delivered words and preserves formatted lines", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 400, height: 116 });
    const words = "• Send the brief.\n• Review at noon.";
    await page.goto(
      fixture("view=overlay&state=success&text=" + encodeURIComponent(words)),
    );
    const status = page.getByRole("status");
    await expect(status).toHaveAccessibleName(words.replace("\n", " "));
    expect(await status.innerText()).toBe(words);
    await expect(status.locator("svg, .overlay-label, time")).toHaveCount(0);
    await expect(status.locator(".overlay-result")).toHaveCSS(
      "white-space",
      "pre-wrap",
    );
  });

  test("notice and multilingual results share the native window without hiding the words", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 400, height: 116 });
    for (const words of [
      "明日の会議で話しましょう。".repeat(9),
      "غدًا في المكتب",
      "hi".repeat(60),
    ]) {
      await page.goto(
        fixture(
          "view=overlay&state=success&code=cleanupSkipped&text=" +
            encodeURIComponent(words),
        ),
      );
      const status = page.getByRole("status");
      await expect(status.locator(".overlay-result")).toHaveText(words);
      await expect(status.locator(".overlay-detail")).toHaveText(
        "Pasted without AI cleanup",
      );
      const box = (await status.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(116);
      expect(box.width).toBeLessThanOrEqual(368);
    }
  });

  test("keeps the pill inside the native overlay window", async ({ page }) => {
    // There is no shared source of truth between the CSS pill size and
    // OVERLAY_WIDTH/OVERLAY_HEIGHT in src-tauri/src/overlay.rs, so pin both
    // here and let this fail loudly if either drifts.
    const OVERLAY_WINDOW = { width: 400, height: 116 };

    await page.setViewportSize(OVERLAY_WINDOW);
    await page.goto(fixture("view=overlay&state=success&detail=1"));

    const box = await page.getByRole("status").boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(OVERLAY_WINDOW.width);
    expect(box!.height).toBeLessThanOrEqual(OVERLAY_WINDOW.height);
  });

  test("keeps the overlay legible under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 460, height: 180 });
    await page.goto(fixture("view=overlay&state=transcribing"));

    const node = page.locator(".overlay-node-lead");
    await expect(node).toHaveCSS("animation-name", "none");

    // ...but the pill must keep a real transition so states stay readable.
    // This is what proves the overlay opts out of theme.css's blanket
    // `*{transition-duration:1ms!important}` reduced-motion rule.
    const duration = await page
      .locator(".overlay-pill")
      .evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(duration).not.toMatch(/^0\.001s/);
  });
});

test.describe("meeting orb", () => {
  const ORB_STATES = [
    "recording",
    "paused",
    "gated",
    "silent",
    "empty",
    "unavailable",
    "behind",
    "error",
  ] as const;

  const expectInsidePanel = async (
    page: import("@playwright/test").Page,
    selector: string,
  ) => {
    const panel = await page.getByTestId("orb-panel").boundingBox();
    const box = await page.locator(selector).boundingBox();
    expect(panel).not.toBeNull();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(panel!.x);
    expect(box!.y).toBeGreaterThanOrEqual(panel!.y);
    expect(box!.x + box!.width).toBeLessThanOrEqual(panel!.x + panel!.width);
    expect(box!.y + box!.height).toBeLessThanOrEqual(panel!.y + panel!.height);
  };

  for (const theme of ["light", "dark"] as const) {
    test(`fits the collapsed orb in its panel (${theme})`, async ({ page }) => {
      await page.goto(
        fixture(`view=meeting-orb&mode=collapsed&theme=${theme}`),
      );
      await expect(
        page.getByRole("button", { name: /Meeting recording, Recording/ }),
      ).toBeVisible();
      await expectInsidePanel(page, ".orb");
    });

    for (const state of ORB_STATES) {
      test(`fits the expanded ${state} card in its panel (${theme})`, async ({
        page,
      }) => {
        await page.goto(
          fixture(
            `view=meeting-orb&mode=expanded&state=${state}&theme=${theme}`,
          ),
        );
        await expect(page.locator(".orb-card")).toBeVisible();
        await expectInsidePanel(page, ".orb-card");
        await expectInsidePanel(page, ".orb");
      });
    }
  }

  test("labels who is speaking", async ({ page }) => {
    await page.goto(fixture("view=meeting-orb&mode=expanded&state=recording"));
    const transcript = page.getByRole("list", { name: "Transcript so far" });
    await expect(transcript.getByText("You", { exact: true })).toBeVisible();
    await expect(transcript.getByText("Others", { exact: true })).toHaveCount(
      2,
    );
  });

  test("says when dictation is left out of the meeting", async ({ page }) => {
    await page.goto(fixture("view=meeting-orb&mode=expanded&state=gated"));
    await expect(page.getByRole("status").first()).toContainText(
      "left out of the meeting",
    );
    await expect(
      page.getByRole("button", { name: /Meeting recording/ }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("names the paused state on the orb", async ({ page }) => {
    await page.goto(fixture("view=meeting-orb&mode=collapsed&state=paused"));
    await expect(
      page.getByRole("button", { name: "Meeting recording, Paused" }),
    ).toBeVisible();
  });

  test("offers to take notes when a call starts", async ({ page }) => {
    await page.goto(fixture("view=meeting-orb&mode=expanded&state=prompt"));
    await expect(
      page.getByText("Take notes for this Zoom call?"),
    ).toBeVisible();
    for (const name of ["Start notes", "Not now"]) {
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    }
  });

  test("reminds about a calendar meeting by name", async ({ page }) => {
    await page.goto(fixture("view=meeting-orb&mode=expanded&state=reminder"));
    await expect(
      page.getByText("Take notes for “Design review”?"),
    ).toBeVisible();
    await expect(
      page.getByText(
        "SilkScribe records your mic and computer audio on this Mac. Nothing is uploaded.",
      ),
    ).toBeVisible();
  });

  test("offers the controls a live meeting needs", async ({ page }) => {
    await page.goto(fixture("view=meeting-orb&mode=expanded&state=recording"));
    for (const name of [
      "Pause",
      "Stop and transcribe",
      "Open notes",
      "Let people know",
    ]) {
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    }
  });
});

test.describe("recording signal", () => {
  for (const [fixtureState, state, level] of [
    ["recording", "recording", "0.63"],
    ["gated", "recording", "0.4"],
    ["quiet", "recording", "0"],
    ["stale", "idle", "0"],
    ["paused", "paused", "0"],
    ["finishing", "saving", "0"],
    ["error", "error", "0"],
  ] as const) {
    test(
      "shows a measured, decorative indicator for " + fixtureState,
      async ({ page }) => {
        await page.goto(
          fixture("view=meeting-orb&mode=expanded&state=" + fixtureState),
        );
        const orb = page.locator("button.orb .ss-glow");
        await expect(orb).toHaveAttribute("aria-hidden", "true");
        await expect(orb).toHaveAttribute("data-state", state);
        expect(
          await orb.evaluate((el) =>
            getComputedStyle(el).getPropertyValue("--ss-signal").trim(),
          ),
        ).toBe(level);
        expect(await orb.locator('[role="status"]').count()).toBe(0);
        if (fixtureState === "gated") {
          await expect(page.getByRole("meter").first()).toHaveAttribute(
            "aria-valuenow",
            "0",
          );
          await expect(page.getByRole("meter").last()).toHaveAttribute(
            "aria-valuenow",
            "40",
          );
        }
        if (fixtureState === "stale")
          await expect(
            page.getByRole("button", { name: "Pause", exact: true }),
          ).toBeEnabled();
        if (fixtureState === "finishing")
          await expect(
            page.getByRole("button", { name: "Pause", exact: true }),
          ).toHaveCount(0);
      },
    );
  }

  test("prompt and hidden phases never paint active capture", async ({
    page,
  }) => {
    for (const state of ["prompt", "hidden"]) {
      await page.goto(fixture("view=meeting-orb&state=" + state));
      await expect(page.getByTestId("orb-panel")).toBeVisible();
      await expect(page.locator(".ss-glow")).toHaveCount(0);
    }
  });

  test("voice typing uses no waveform renderer under reduced motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 400, height: 116 });
    await page.goto(fixture("view=overlay&state=recording&locked=1&silent=1"));
    await expect(page.locator(".overlay-node-lead svg")).toBeVisible();
    await expect(page.locator(".overlay-lightweight-label")).toHaveText(
      "Listening",
    );
    await expect(page.locator(".overlay-silence")).toBeVisible();
    await expect(page.locator(".overlay-mode")).toContainText("Hands-free");
    await expect(page.locator("canvas,.gpu-waveform-mount")).toHaveCount(0);
  });
});

for (const finish of ["Stop and transcribe", "Stop and save audio"]) {
  test(
    "recording bar supports pause, resume and " + finish,
    async ({ page }) => {
      await page.setViewportSize({ width: 830, height: 850 });
      await page.goto("/playwright/workspace-fixture.html?captions");
      await page
        .getByRole("button", { name: "Record meeting" })
        .first()
        .click();
      await page.getByLabel("Title").fill("Status review");
      await page
        .getByRole("button", { name: "Start recording", exact: true })
        .click();
      const bar = page.locator(".ws-recording-bar");
      const button = (name: string) =>
        bar.getByRole("button", { name, exact: true });
      await expect(bar.getByRole("meter")).toHaveCount(2);
      await button("Pause").click();
      await expect(bar.locator(".ss-glow")).toHaveAttribute(
        "data-state",
        "paused",
      );
      await button("Resume").click();
      await expect(bar.locator(".ss-glow")).toHaveAttribute(
        "data-state",
        "recording",
      );
      await button(finish).click();
      await expect(bar).toHaveCount(0);
    },
  );
}

test("the recording panel distinguishes drag, pin, hover exit and a hidden meeting", async ({
  page,
}) => {
  await page.goto(fixture("view=meeting-orb&interactive"));
  const orb = page.locator(".orb");
  const stage = page.locator(".orb-stage");
  const panel = page.getByTestId("orb-panel");
  const pointer = (inside: boolean) =>
    page.evaluate(
      (value) =>
        (
          window as unknown as {
            fixturePointer: (value: boolean) => Promise<void>;
          }
        ).fixturePointer(value),
      inside,
    );
  const phase = (state: string) =>
    page.evaluate(
      (value) =>
        (
          window as unknown as {
            fixturePhase: (value: string) => Promise<void>;
          }
        ).fixturePhase(value),
      state,
    );
  await expect(stage).toHaveAttribute("data-state", "recording");
  const box = await orb.boundingBox();
  if (!box) throw Error("Missing orb");
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 40, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator("body")).toHaveAttribute("data-drag", "ended");
  await expect(stage).toHaveAttribute("data-mode", "collapsed");
  await orb.click();
  await expect(orb).toHaveAttribute("aria-pressed", "true");
  await expect(panel).toHaveCSS("height", "520px");
  await pointer(true);
  await pointer(false);
  await orb.press("Space");
  await expect(orb).toHaveAttribute("aria-pressed", "false");
  await expect(stage).toHaveAttribute("data-mode", "collapsed");
  await expect(panel).toHaveCSS("width", "64px");
  await pointer(true);
  await expect(stage).toHaveAttribute("data-mode", "expanded");
  await pointer(false);
  await pointer(true);
  await phase("finishing");
  await expect(stage).toHaveAttribute("data-state", "saving");
  await pointer(false);
  await expect(stage).toHaveAttribute("data-mode", "collapsed");
  await phase("hidden");
  await expect(orb).toHaveCount(0);
});
