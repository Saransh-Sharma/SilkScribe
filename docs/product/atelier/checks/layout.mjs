/**
 * Layout and hit testing for the local gallery. Run after the gallery build.
 *   node checks/layout.mjs [stage ...]
 * Optional BROWSER=webkit, IDS="A1 B3", VIEWS="paired compact narrow wide",
 * GALLERY=http://127.0.0.1:4389, LAYOUT_REPORT=/tmp/atelier-layout.json
 * WORKERS=1 uses one page. Starts at most two isolated pages. Does not change the server or user data.
 */
import { chromium, webkit } from "@playwright/test";
import { transform } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
const { code } = await transform(
  await readFile(new URL("../src/model.ts", import.meta.url), "utf8"),
  { loader: "ts", format: "esm" },
);
const { ids, stages, start } = await import(
  "data:text/javascript," + encodeURIComponent(code)
);
const base = (process.env.GALLERY || "http://127.0.0.1:4389").replace(
  /\/$/,
  "",
);
const selected = process.env.IDS?.trim().split(/\s+/) ?? ids;
const steps =
  process.argv.length > 2 ? process.argv.slice(2) : Object.keys(stages);
const sizes = {
  paired: { width: 1150, height: 910, reduced: true },
  compact: { width: 820, height: 640, dark: true, reduced: true },
  narrow: { width: 555, height: 715, reduced: true },
  wide: { width: 1360, height: 920 },
};
const views = process.env.VIEWS?.trim().split(/\s+/) ?? Object.keys(sizes);
if (
  selected.some((id) => !ids.includes(id)) ||
  steps.some((k) => !Object.hasOwn(stages, k)) ||
  views.some((k) => !Object.hasOwn(sizes, k))
)
  throw Error("Unrecognized design, view or stage.");
const browser = await (
  process.env.BROWSER === "webkit" ? webkit : chromium
).launch();
const rows = [],
  issues = [],
  bars = [];
function record(view, id, step, issue) {
  const item = { view, id, step, issue };
  issues.push(item);
  if (issues.length <= 15) console.error(JSON.stringify(item));
}
async function inspect({ ids, paired, menu }) {
  await document.fonts.ready;
  // Only wait for finite entrance animations. The voice meter may loop.
  const animations = document
    .getAnimations()
    .filter((a) => a.effect?.getComputedTiming().endTime < 650);
  await Promise.all(animations.map((a) => a.finished.catch(() => {})));
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  const text = document.createElement("canvas").getContext("2d");
  const results = [],
    root = document.documentElement;
  const controls = "button,input,textarea,select,a[href],summary,[role=button]";
  const label = (el) =>
    (
      el.getAttribute("aria-label") ||
      el.getAttribute("title") ||
      el.innerText ||
      el.tagName
    )
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 55);
  function collect(scope, id) {
    const warnings = new Set();
    let checked = 0;
    const stage = scope.querySelector(".stage");
    const outer = id === "shell";
    const rect = scope.getBoundingClientRect();
    if (outer) {
      if (root.scrollWidth > innerWidth + 1)
        warnings.add(
          "Page overflow +" + (root.scrollWidth - innerWidth) + "px",
        );
      if (
        document.querySelector(".g-play,.g-compare") &&
        root.scrollHeight > innerHeight + 1
      )
        warnings.add(
          "Page height +" + (root.scrollHeight - innerHeight) + "px",
        );
    } else if (
      paired &&
      (Math.abs(rect.width - 555) > 1 || Math.abs(rect.height - 715) > 1)
    )
      warnings.add("Pair size " + rect.width + "×" + rect.height);
    const frames = outer
      ? ".g-top,.g-bar,.g-pair-tools,.sync-bar,.g-pop"
      : ".stage,.proto-nav";
    for (const node of scope.querySelectorAll(frames)) {
      const delta = node.scrollWidth - node.clientWidth;
      if (delta > 1)
        warnings.add(node.classList[0] + " overflow +" + delta + "px");
    }
    // The floating controls may cover a participant name without blocking a button.
    if (!outer)
      for (const name of scope.querySelectorAll(
        ".n-tiles > div > span:last-child",
      )) {
        const r = name.getBoundingClientRect();
        const top = document.elementFromPoint(
          r.x + r.width / 2,
          r.y + r.height / 2,
        );
        if (top?.closest(".n-floating"))
          warnings.add("Floating controls cover " + name.innerText);
      }
    const visibleAt = (el, x, y) =>
      el.contains(document.elementFromPoint(x, y));
    const outside = (a, b) =>
      a.left < b.left - 1 ||
      a.right > b.right + 1 ||
      a.top < b.top - 1 ||
      a.bottom > b.bottom + 1;
    const viewport = {
      left: 0,
      top: 0,
      right: innerWidth,
      bottom: innerHeight,
    };
    for (const el of scope.querySelectorAll(controls)) {
      if (
        outer &&
        (el.closest(".sim") ||
          el.closest(".g-framed") ||
          (menu && !el.closest(".g-pop")))
      )
        continue;
      if (
        el.closest("[hidden],[inert],[aria-hidden=true]") ||
        el.matches(".test-scrim,input[type=hidden]")
      )
        continue;
      const css = getComputedStyle(el);
      if (
        css.visibility !== "visible" ||
        !el.getClientRects().length ||
        !Number(css.opacity)
      )
        continue;
      const name = label(el);
      let box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) {
        warnings.add("Collapsed control · " + name);
        continue;
      }
      checked++;
      if (outer && el.matches(".pick select") && el.selectedOptions.length) {
        text.font = css.font;
        const usable =
          el.clientWidth -
          parseFloat(css.paddingLeft) -
          parseFloat(css.paddingRight);
        const title = el.selectedOptions[0].text;
        if (text.measureText(title).width > usable + 1)
          warnings.add("Truncated selection · " + title);
      }
      const hit = () =>
        visibleAt(el, box.x + box.width * 0.5, box.y + box.height * 0.5);
      const clipped = () => {
        if (outside(box, viewport)) return "viewport";
        for (
          let node = el.parentElement;
          node && node !== document.body;
          node = node.parentElement
        ) {
          const style = getComputedStyle(node);
          const r = node.getBoundingClientRect();
          const horizontal =
            style.overflowX !== "visible" &&
            (box.left < r.left - 1 || box.right > r.right + 1);
          const vertical =
            style.overflowY !== "visible" &&
            (box.top < r.top - 1 || box.bottom > r.bottom + 1);
          if (horizontal || vertical)
            return (
              (node.classList[0] || node.tagName) + (horizontal ? " x" : " y")
            );
        }
        return "";
      };
      // Scrolling is intentional. Flag only controls which remain cut off
      // after scrolling the nearest available region to the control.
      if (!hit() || clipped()) {
        el.scrollIntoView({
          block: "center",
          inline: "nearest",
          behavior: "instant",
        });
        box = el.getBoundingClientRect();
      }
      const crop = clipped();
      if (crop) warnings.add("Clipped by " + crop + " · " + name);
      if (!el.matches(":disabled") && css.pointerEvents !== "none" && !hit()) {
        const corners = [
          [0.2, 0.2],
          [0.2, 0.8],
          [0.8, 0.2],
          [0.8, 0.8],
        ];
        if (
          !corners.some(([x, y]) =>
            visibleAt(el, box.x + box.width * x, box.y + box.height * y),
          )
        ) {
          const cover = document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2,
          );
          warnings.add(
            "Blocked by " +
              (cover?.classList[0] || cover?.tagName || "edge") +
              " · " +
              name,
          );
        }
      }
      if (
        el.matches("button,summary") &&
        el.scrollWidth > el.clientWidth + 2 &&
        css.overflowX !== "visible"
      )
        warnings.add("Truncated button · " + name);
    }
    results.push({
      id,
      checked,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      scroll: !outer && stage.scrollHeight > stage.clientHeight + 1,
      scrollPixels: outer
        ? 0
        : Math.max(0, stage.scrollHeight - stage.clientHeight),
      issues: [...warnings],
    });
  }
  collect(root, "shell");
  if (!menu)
    for (const id of ids)
      collect(document.querySelector('.sim[data-id="' + id + '"]'), id);
  return results;
}
async function run(view) {
  const { width, height, dark, reduced } = sizes[view],
    paired = view === "paired";
  const page = await browser.newPage({
    viewport: { width, height },
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  page.setDefaultTimeout(5000);
  let current = "",
    step = "";
  page.on("pageerror", (e) => record(view, current, step, e.message));
  const report = async (targets, menu = false) => {
    const infos = await page.evaluate(inspect, { ids: targets, paired, menu });
    for (const info of infos) {
      const row = { view, step: menu ? step + "-menu" : step, ...info };
      if (info.id === "shell") bars.push(row);
      else rows.push(row);
      for (const issue of info.issues)
        record(view, info.id === "shell" ? current : info.id, row.step, issue);
    }
  };
  try {
    if (dark)
      await page.addInitScript(() =>
        localStorage.setItem("atelier.2.dark", "true"),
      );
    await page.goto(base + "/#/");
    await page.locator(".g-main").waitFor();
    current = "gallery";
    step = "gallery";
    await report([]);
    if (paired) {
      // Derive the outer size from the live toolbar heights and panel gutters.
      await page.goto(base + "/#/compare/A1/A2/welcome");
      const first = page.locator(".g-pair .sim").first();
      await first.waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (let i = 0; i < 3; i++) {
        await page.evaluate(() => new Promise(requestAnimationFrame));
        const box = await first.boundingBox();
        const deltaWidth = 555 - Math.round(box.width);
        const deltaHeight = 715 - Math.round(box.height);
        if (!deltaWidth && !deltaHeight) break;
        const previous = page.viewportSize();
        await page.setViewportSize({
          width: previous.width + 2 * deltaWidth,
          height: previous.height + deltaHeight,
        });
      }
    }
    for (let i = 0; i < selected.length; i += paired ? 2 : 1) {
      const targets = selected.slice(i, i + (paired ? 2 : 1));
      const path = paired
        ? "compare/" +
          targets[0] +
          "/" +
          (targets[1] ?? ids.find((id) => id !== targets[0]))
        : targets[0];
      current = targets.join("+");
      for (step of steps) {
        try {
          await page.goto(base + "/#/" + path + "/" + step);
          await page.waitForFunction(
            ({ ids, step, route, dark, paired }) => {
              const bar = document.querySelector(
                paired
                  ? ".sync-bar select"
                  : '.g-bar [aria-label="Jump to scenario"]',
              );
              return (
                bar?.value === step &&
                ids.every(
                  (id) =>
                    document.querySelector(
                      '.sim[data-id="' +
                        id +
                        '"][data-route="' +
                        route +
                        '"][data-dark="' +
                        dark +
                        '"] .stage',
                    )?.childElementCount,
                )
              );
            },
            {
              ids: targets,
              step,
              route: start(step).route,
              dark: !!dark,
              paired,
            },
          );
          await report(targets);
          if (view === "narrow" && step === steps[0]) {
            for (const name of ["Simulation options", "Simulate conditions"]) {
              const button = page.getByRole("button", { name, exact: true });
              await button.click();
              await page.locator(".g-pop").waitFor();
              await report([], true);
              await button.press("Escape");
              await page.locator(".g-pop").waitFor({ state: "hidden" });
            }
          }
        } catch (e) {
          record(view, current, step, String(e).slice(0, 170));
        }
      }
    }
    console.log(
      view,
      rows.filter((r) => r.view === view).length,
      "screens,",
      issues.filter((r) => r.view === view).length,
      "warnings",
    );
  } finally {
    await page.close();
  }
}
try {
  const queue = [...views];
  const worker = async () => {
    while (queue.length) await run(queue.shift());
  };
  if (process.env.WORKERS === "1") await worker();
  else await Promise.all([worker(), worker()]);
} finally {
  await browser.close();
}
const summary = {
  engine: browser.browserType().name(),
  screens: rows.length,
  expected: views.length * selected.length * steps.length,
  controls: rows.reduce((n, r) => n + r.checked, 0),
  shellChecks: bars.length,
  issues: issues.length,
};
console.log(summary);
if (process.env.LAYOUT_REPORT)
  await writeFile(
    process.env.LAYOUT_REPORT,
    JSON.stringify({ summary, issues, rows, bars }, null, 2) + "\n",
  );
if (issues.length || summary.screens !== summary.expected) process.exitCode = 1;
