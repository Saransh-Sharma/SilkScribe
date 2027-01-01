import { test, expect } from "@playwright/test";
const installer =
  "https://github.com/Saransh-Sharma/SilkScribe/releases/download/v1.6.0/SilkScribe_1.6.0_aarch64.dmg";
const releaseNotes =
  "https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.6.0";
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
    const downloads = page.getByRole("link", { name: "Download for Mac" });
    await expect(downloads).toHaveCount(2);
    for (const link of await downloads.all()) {
      await expect(link).toHaveAttribute("href", installer);
    }
    await expect(page.locator(".hero .release-line")).toContainText(
      "Apple silicon",
    );
    await expect(page.locator(".hero .release-line a")).toHaveAttribute(
      "href",
      releaseNotes,
    );
    const preview = page.locator(".desktop-preview");
    await preview.scrollIntoViewIfNeeded();
    for (const theme of ["Dark", "Light"]) {
      const button = preview.getByRole("button", { name: theme });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      const img = preview.locator("img");
      await expect(img).toHaveAttribute(
        "src",
        "./home-" + theme.toLowerCase() + ".png",
      );
      for (const [label, file] of [
        ["Welcome", "welcome"],
        ["Setup", "setup"],
        ["Voice", "voice"],
        ["Recording", "record"],
        ["Search", "find"],
        ["Home", "home"],
      ]) {
        const view = preview.getByRole("button", { name: label, exact: true });
        await view.click();
        await expect(view).toHaveAttribute("aria-pressed", "true");
        await expect(img).toHaveAttribute(
          "src",
          `./${file}-${theme.toLowerCase()}.png`,
        );
        await expect(img).toHaveAttribute("alt", /.+/);
        await img.evaluate((el: HTMLImageElement) => el.decode());
        await check();
      }
    }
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
    await expect(page.locator("#install")).toContainText("Apple M-series chip");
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
    if (path === "/") {
      const downloads = page.getByRole("link", { name: "Download for Mac" });
      await expect(downloads).toHaveCount(2);
      for (const link of await downloads.all())
        await expect(link).toHaveAttribute("href", installer);
      await expect(
        page.getByRole("link", { name: "Compare models and Mac test results" }),
      ).toHaveAttribute(
        "href",
        "https://github.com/Saransh-Sharma/SilkScribe/blob/main/docs/product/model-guide.md",
      );
      await expect(
        page.getByRole("link", { name: "What’s new in 1.6.0" }),
      ).toHaveAttribute("href", releaseNotes);
      await expect(page.locator("#get .release-line a")).toHaveAttribute(
        "href",
        releaseNotes,
      );
    }
    await expect(
      page.locator("footer").getByRole("link", { name: "Release notes" }),
    ).toHaveAttribute("href", releaseNotes);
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
test("Keyboard navigation on small screens", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 375, height: 754 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Open navigation" });
  await expect(menu).toBeEnabled();
  await menu.focus();
  await page.keyboard.press("Enter");
  // Safari uses Option-Tab to include links when keyboard navigation is off.
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByText("Meetings"),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
});

test("the replay uses fictional signals, keeps the draft local and resets", async ({
  page,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (req) => {
    if (new URL(req.url()).origin !== baseURL) errors.push(req.url());
  });
  await page.addInitScript(() => {
    const forbidden = () => {
      throw new Error("The website must not request capture or notifications");
    };
    for (const [target, key] of [
      [navigator.mediaDevices, "getUserMedia"],
      [navigator.mediaDevices, "getDisplayMedia"],
      [window.Notification, "requestPermission"],
    ] as const) {
      if (target) Object.defineProperty(target, key, { value: forbidden });
    }
  });
  await page.goto("/");
  const meeting = page.locator("#meeting");
  const button = (name: string) =>
    meeting.getByRole("button", { name, exact: true });
  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(page.locator(".ss-reveal [role=status]")).toContainText("09:05");
  await button("Replay example").click();
  await expect(page.locator(".ss-reveal [role=status]")).toBeEmpty();
  await meeting.getByRole("button", { name: /Mon, June 15/ }).click();
  await expect(meeting).toContainText("No meetings on June 15");
  await meeting.getByRole("button", { name: /Tue, June 16/ }).click();
  await expect(meeting.locator(".day-event")).toContainText("Launch review");
  await button("Start example recording").click();
  await expect(meeting.locator(".ss-glow")).toHaveAttribute(
    "data-state",
    "recording",
  );
  await button("Pause example").click();
  await expect(meeting.locator(".ss-glow")).toHaveAttribute(
    "data-state",
    "paused",
  );
  await button("Resume example").click();
  await button("Review the sample").click();
  await expect(meeting.locator(".ss-glow")).toHaveCount(0);
  await expect(meeting.locator(".sample-status")).toContainText(
    "Separating speakers",
  );
  await button("Next stage").click();
  await button("Next stage").click();
  await expect(meeting.locator(".sample-status")).toContainText(
    "English notes",
  );
  await button("Open draft").click();
  await expect(meeting.locator(".ss-letter")).toContainText(
    "Budget approval is still pending.",
  );
  await meeting.getByRole("checkbox").first().check();
  await expect(meeting.getByRole("checkbox").first()).toBeChecked();
  await button("Reset example").click();
  await expect(meeting.locator(".speaker")).toContainText("Mira");
  await expect(
    meeting.getByRole("button", { name: "Notes", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("input[type=email],audio,video")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the selected source follows the same focused passage on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  for (const who of ["Dev", "Sam", "Mira"]) {
    const button = page.getByRole("button", {
      name:
        who === "Dev"
          ? /Budget approval/
          : who === "Sam"
            ? /Sam will send/
            : /Move the launch/,
    });
    await button.focus();
    await button.press("Enter");
    await expect(button).toBeFocused();
    await expect(page.locator(".speaker")).toContainText(who);
    await expect(page.locator(".evidence")).toHaveCount(1);
    const gap = await button.evaluate(
      (el) =>
        el.nextElementSibling!.getBoundingClientRect().top -
        el.getBoundingClientRect().bottom,
    );
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(15);
  }
});

test("guide history, mobile contents and FAQ deep links", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/support/#hinglish");
  const question = page.locator("#hinglish summary");
  await expect(question).toBeFocused();
  await expect(page.locator("#hinglish p").first()).toBeVisible();
  await page.getByRole("button", { name: "On this page" }).click();
  await page.locator('#guide-nav a[href="#calendar"]').click();
  await expect(page.locator("#calendar p").first()).toBeVisible();
  await expect(page.locator("#calendar summary")).toBeFocused();
  await page.goBack();
  await expect(question).toBeFocused();
  await page.goto("/privacy/#library");
  await expect(page.locator("#library p").first()).toBeVisible();
  await expect(page.locator(".guide-faq")).toHaveCount(0);
});

test("a recipe can be chosen with arrow keys and checked against the sample", async ({
  page,
}) => {
  await page.goto("/");
  const first = page.locator(".choices button").first();
  await first.focus();
  await first.press("ArrowDown");
  await expect(page.locator(".choices button").nth(1)).toBeFocused();
  await expect(page.locator(".draft h3")).toHaveText("List outstanding items");
  await page.getByRole("link", { name: "Check Dev at 06:42" }).click();
  await expect(page.locator(".evidence blockquote")).toContainText(
    "hasn’t been approved",
  );
  await page.getByRole("button", { name: "Hindi + English" }).click();
  await page.getByRole("button", { name: "Show English notes" }).click();
  await expect(page.locator("#english")).toContainText(
    "Budget approval is pending.",
  );
});

test.describe("motion and touch", () => {
  test.use({
    contextOptions: { reducedMotion: "no-preference" },
    hasTouch: true,
    viewport: { width: 320, height: 740 },
  });
  test("replay and scratch offer direct touch alternatives", async ({
    page,
  }) => {
    await page.goto("/");
    for (const name of [
      "Replay example",
      "Record",
      "Review",
      "Draft",
      "Reset example",
    ]) {
      await page.getByRole("button", { name, exact: true }).tap();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(320);
    }
    const reveal = page.getByRole("button", { name: "Show answer" });
    await reveal.tap();
    await expect(page.locator(".ss-reveal [role=status]")).toContainText(
      "Thursday",
    );
    await expect(page.locator(".ss-reveal canvas")).toHaveCount(0);
  });
  test("scratching reveals the cited answer without reading pixels", async ({
    page,
  }) => {
    await page.goto("/");
    const canvas = page.locator(".ss-reveal canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + 20, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator(".ss-reveal [role=status]")).toContainText(
      "09:05",
    );
  });
});

test("multilingual examples reset the note and preserve speaker identity", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/#use-cases");
  const sample = page.locator(".translation");
  await expect(page.locator(".pairs [aria-pressed=true]")).toHaveText(
    "English + Spanish",
  );
  for (const [pair, passage, result, person] of [
    ["English + Spanish", "lo pasamos", "Monday", "Dev"],
    ["English + French", "Pas encore", "pending", "Dev"],
    ["Hindi + English", "Abhi nahi", "pending", "Dev"],
    ["Spanish + Portuguese", "até quinta-feira", "Thursday", "Sam"],
  ]) {
    await page.getByRole("button", { name: pair }).click();
    await expect(sample).toContainText(passage);
    await expect(sample.locator("#english")).toBeHidden();
    await expect(sample.locator(".face").last()).toHaveAttribute(
      "data-person",
      person,
    );
    await sample.getByRole("button", { name: "Show English notes" }).click();
    await expect(sample.locator("#english")).toContainText(result);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  }
  await expect(page.locator("audio,video")).toHaveCount(0);
});

test("sample answer returns to the correct source and private text stays out of drafts", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#ask");
  await page.getByRole("button", { name: "Is the budget approved?" }).click();
  await page.locator(".answer a").click();
  await expect(page.locator(".speaker")).toContainText("Dev");
  await page.getByRole("button", { name: "Replay example" }).click();
  await page
    .getByRole("textbox", { name: "Private reminder" })
    .fill("Private test phrase");
  await page.getByRole("button", { name: "Draft", exact: true }).click();
  await expect(page.locator(".ss-letter")).not.toContainText(
    "Private test phrase",
  );
  await expect(page.locator(".checklist [data-person=Sam]")).toBeVisible();
  await expect(page.locator(".face[data-moving=true]")).toHaveCount(0);
  await expect(page.locator(".story-notes")).toBeHidden();
});

test.describe("illustrated story", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });
  for (const width of [390, 1440]) {
    test(
      "speaker follows scroll, pause and rewind at " + width,
      async ({ page }) => {
        await page.setViewportSize({ width, height: 850 });
        await page.goto("/");
        await page.evaluate(() => document.fonts.ready);
        const stage = page.locator(".cast-row");
        const speaker = stage.locator("[data-pose=speaking]");
        await expect(page.locator(".valley")).toHaveClass(/entered/);
        await expect(page.locator(".valley .stem img").first()).toHaveCSS(
          "animation-name",
          "breeze",
        );
        const turn = async (index: number) => {
          await page.evaluate((i) => {
            const track = document.getElementById("story")!,
              frame = track.firstElementChild!;
            if (innerWidth < 1050)
              track
                .querySelectorAll(".scene-line")
                [i].scrollIntoView({ block: "center", behavior: "instant" });
            else
              window.scrollBy({
                top:
                  track.getBoundingClientRect().top -
                  parseFloat(getComputedStyle(frame).top) +
                  ((track.offsetHeight - frame.clientHeight) * (i + 0.5)) / 3,
                behavior: "instant",
              });
          }, index);
          await expect(speaker).toHaveAttribute(
            "data-person",
            ["Mira", "Dev", "Sam"][index],
          );
        };
        await turn(1);
        await expect(speaker).toHaveAttribute("data-moving", "true");
        const markup = await speaker.innerHTML();
        await expect
          .poll(async () => (await speaker.innerHTML()) !== markup)
          .toBe(true);
        await page.getByRole("button", { name: "Pause animations" }).click();
        await expect(speaker).toHaveAttribute("data-moving", "false");
        await expect(page.locator(".valley .stem img").first()).toHaveCSS(
          "animation-play-state",
          "paused",
        );
        await turn(2);
        await expect(page.locator("#sample-source .speaker")).toContainText(
          "Sam",
        );
        await turn(0);
        await expect(page.locator("#sample-source .speaker")).toContainText(
          "Mira",
        );
        await turn(1);
        await page.getByRole("button", { name: "Resume animations" }).click();
        await expect(speaker).toHaveAttribute("data-moving", "true");
        await turn(1);
        await page
          .locator(width === 390 ? ".scene-line" : ".story-speech")
          .getByRole("link", { name: /Budget pending/ })
          .click();
        await expect(page.locator(".evidence .speaker")).toContainText("Dev");
        await expect(page.locator(".evidence blockquote")).toContainText(
          "hasn’t been approved",
        );
        await expect(page).toHaveURL(/#meeting$/);
        await expect(page.locator("#meeting .speaker")).toBeInViewport();
        await expect(page.locator("#meeting .speaker")).toContainText("Dev");
      },
    );
  }
});

test("Botijo responds to speaker selection and keyboard activation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await page
    .locator("#story")
    .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  const cast = page.locator(".cast-row");
  await expect(cast.locator("[data-moving=true]")).toHaveCount(3);
  await expect(cast.locator("[data-finish=plush]")).toHaveCount(2);
  await expect(cast.locator("[data-finish=gloss]")).toHaveCount(1);
  // Observe calls while keeping the library's real gesture and rendering active.
  await cast.locator(".face").evaluateAll((els) =>
    els.forEach((el) => {
      const bot = el as SVGSVGElement & { play: (gesture: string) => void };
      const play = bot.play;
      bot.play = (gesture) => {
        bot.dataset.lastGesture = gesture;
        play(gesture);
      };
    }),
  );
  for (const [who, gesture] of [
    ["Mira", "spin"],
    ["Dev", "nod"],
    ["Sam", "cheer"],
  ]) {
    const button = cast.getByRole("button", { name: who });
    await button.click();
    await expect(button.locator("svg")).toHaveAttribute(
      "data-last-gesture",
      gesture,
    );
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
  await page
    .locator("#ask")
    .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  const curious = page.getByRole("button", { name: "Make Mira spin" });
  await expect(curious.locator(".face")).toHaveAttribute("data-moving", "true");
  await curious.focus();
  await page.keyboard.press("Enter");
  await expect(curious.locator(".face")).toHaveAttribute("data-pose", "happy");
  await expect(curious.locator(".face")).toHaveAttribute("data-pose", "idle");
});

test("empty dates cannot record and Review reveals one stage at a time", async ({
  page,
}) => {
  await page.goto("/");
  const meeting = page.locator("#meeting");
  const click = (name: string) =>
    meeting.getByRole("button", { name, exact: true }).click();
  await click("Replay example");
  await meeting.getByRole("button", { name: /Mon, June 15/ }).click();
  await expect(
    meeting.getByRole("button", { name: "Record", exact: true }),
  ).toBeDisabled();
  await expect(meeting.getByText("Start example recording")).toHaveCount(0);
  await click("Return to June 16");
  await click("Start example recording");
  await click("Review the sample");
  await expect(meeting.locator(".stage-turn")).toHaveCount(3);
  await expect(meeting.locator(".passage")).toHaveCount(0);
  await click("Next stage");
  await expect(meeting.locator(".stage-turn").last()).toContainText(
    "by Thursday",
  );
  await click("Skip to notes");
  await expect(meeting.locator(".passage")).toHaveCount(3);
});

for (const width of [320, 490, 1280]) {
  test(
    "revealing a translation keeps the controls still at " + width,
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.setViewportSize({ width, height: 820 });
      await page.goto("/");
      await page.evaluate(() => document.fonts.ready);
      const toggle = page.locator(".english-toggle");
      for (const pair of await page.locator(".pairs button").all()) {
        await pair.click();
        await toggle.evaluate((el) =>
          el.scrollIntoView({ block: "center", behavior: "instant" }),
        );
        await expect(toggle).toBeInViewport({ ratio: 1 });
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        const rect = (await toggle.boundingBox())!;
        const before = (await pair.boundingBox())!.y;
        // Use a pointer at the displayed position, avoiding locator auto-scroll.
        await page.mouse.click(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
        );
        await expect(page.locator("#english mark")).toBeVisible();
        expect(Math.abs((await pair.boundingBox())!.y - before)).toBeLessThan(
          2,
        );
      }
    },
  );
}

test("examples protect private notes, reveal sources in place and reset the recipe quiz", async ({
  page,
}) => {
  await page.goto("/");
  const demo = page.locator(".sampler");
  await demo.getByText("Sharing", { exact: true }).click();
  await demo.getByText("Preview shared notes").click();
  await expect(demo).not.toContainText("staffing");
  await demo.getByText("Screen", { exact: true }).click();
  await demo.getByText("Read the date").click();
  await expect(demo).toContainText("Found in the shared presentation");
  await demo.getByText("Dictation", { exact: true }).click();
  await expect(demo.getByText(/Suggested after 2 corrections/)).toBeVisible();
  await expect(demo.locator("mark")).toHaveCount(0);
  await expect(demo.getByText(/Next dictation/)).toContainText("Silk Scribe");
  await demo.getByText("Approve sample spelling").click();
  await expect(demo.locator("mark")).toHaveText("SilkScribe");
  await expect(demo.locator("blockquote")).toContainText("Silk Scribe");
  await demo.getByText("Reset spelling example").click();
  await expect(demo.locator("mark")).toHaveCount(0);
  await expect(demo.getByText(/Next dictation/)).toContainText("Silk Scribe");
  await page.getByText("Is the budget approved?").click();
  await page.getByText("Read Dev’s words").click();
  await expect(page.locator("#inline-quote")).toContainText(
    "hasn’t been approved",
  );
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.locator(".choices button").last().click();
  await expect(page.locator(".ss-reveal [role=status]")).toBeEmpty();
  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(page.locator(".ss-reveal [role=status]")).toContainText("04:18");
  await page.getByRole("button", { name: "Uses the network" }).click();
  await expect(page.locator(".boundary p")).toContainText("your provider");
});

test("app viewer opens from both locations and returns focus", async ({
  page,
}) => {
  await page.goto("/");
  for (const selector of [".peek", ".enlarge"]) {
    const button = page.locator(selector);
    await button.focus();
    await button.press("Enter");
    const viewer = page.getByRole("dialog");
    await viewer.getByText("Search", { exact: true }).click();
    await viewer.getByText("Dark", { exact: true }).click();
    await expect(viewer.locator("img")).toHaveAttribute(
      "src",
      "./find-dark.png",
    );
    await viewer.locator("img").evaluate((im: HTMLImageElement) => im.decode());
    await viewer.getByLabel("Zoom preview").click();
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(button).toBeFocused();
  }
});

test("mobile navigation is enabled only once the support page can open it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let resume!: () => void;
  const hold = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/assets/support-*.js", async (route) => {
    await hold;
    await route.continue();
  });
  await page.goto("/support/", { waitUntil: "commit" });
  const menu = page.getByRole("button", { name: "Open navigation" });
  try {
    await expect(menu).toBeVisible();
    await expect(menu).toBeDisabled();
  } finally {
    resume();
  }
  await expect(menu).toBeEnabled({ timeout: 15000 });
  await menu.click();
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
});

test("dictionary guides explain consent, review and clearing evidence", async ({
  page,
}) => {
  await page.goto("/support/#dictionary");
  await expect(page.locator("#dictionary details")).toHaveAttribute("open", "");
  await expect(page.locator("#dictionary")).toContainText(
    "two different passages",
  );
  await page.goto("/privacy/#dictionary");
  const explanation = page.locator("#dictionary");
  await expect(explanation).toContainText("separate opt-in");
  await expect(explanation).toContainText(
    "Spelling suggestions do not use the Keychain",
  );
  await expect(explanation).toContainText("up to 30 days");
  await expect(explanation).toContainText("reset dismissals");
});

test("the model guide distinguishes static scores, background controls and the signed download",async({page})=>{
  await page.setViewportSize({width:340,height:795});
  await page.goto("/#models");
  const guide=page.locator("#models");
  await expect(guide.getByRole("heading",{name:"What do you hear?"})).toBeVisible();
  await expect(guide).toContainText("308 of 416");
  await expect(guide.locator("aside")).toContainText("22 background clips");
  await expect(guide.locator("aside")).toContainText("1.6.0");
  await guide.locator("summary").filter({hasText:"Voice typing with less memory"}).click();
  await expect(guide.getByText(/43.03% word error/)).toBeVisible();
  const speakers=guide.locator("summary").filter({hasText:"Who said what?"});
  await speakers.focus();await page.keyboard.press("Enter");
  await expect(guide.getByText(/Across 16 AMI meetings/)).toBeVisible();
  await expect(guide).toContainText("9.53%");
  await expect(guide).toContainText("11.56%");
  await guide.locator("summary").filter({hasText:"Voice typing around other voices"}).click();
  await expect(guide.getByText(/119 word edits/)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(340);
  await expect(page.getByRole("link",{name:"Download for Mac"}).first()).toHaveAttribute("href",installer);
  await page.goto("/privacy/#screen");
  await expect(page.locator("#screen")).toContainText("Save current slide");
});
