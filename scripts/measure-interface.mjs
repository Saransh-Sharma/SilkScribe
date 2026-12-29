// Start one Vite dev server, then run node scripts/measure-interface.mjs.
// Synthetic fixtures only. No native bridge, model, real audio device or network.
import { chromium } from "@playwright/test";
const base = new URL(
  process.env.SILKSCRIBE_FIXTURE_URL || "http://localhost:1420",
);
if (
  base.protocol !== "http:" ||
  !["127.0.0.1", "localhost"].includes(base.hostname)
)
  throw Error("Only a loopback development server is allowed");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 800 },
  });
  page.setDefaultTimeout(20000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === base.origin
      ? route.continue()
      : route.abort(),
  );
  const client = await page.context().newCDPSession(page);
  await client.send("Performance.enable");
  const measure = async () => {
    await page.waitForTimeout(400);
    await client.send("HeapProfiler.collectGarbage");
    const { metrics } = await client.send("Performance.getMetrics");
    const get = (name) => metrics.find((metric) => metric.name === name).value;
    return {
      heapMiB: +(get("JSHeapUsedSize") / 1048576).toFixed(2),
      nodes: get("Nodes"),
      listeners: get("JSEventListeners"),
    };
  };
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    window.frameRequests = 0;
    window.requestAnimationFrame = (cb) => {
      window.frameRequests++;
      return request(cb);
    };
  });
  await page.goto(
    new URL("/playwright/workspace-fixture.html?audio=wav", base).href,
  );
  const review = page.getByText("Product design review", { exact: true });
  await review.click();
  await page.waitForFunction(
    () => document.querySelector("audio")?.readyState >= 2,
  );
  const playback = await page.locator("audio").evaluate(async (audio) => {
    audio.muted = true;
    audio.loop = true;
    await audio.play();
    window.frameRequests = 0;
    let updates = 0;
    const tick = () => updates++;
    audio.addEventListener("timeupdate", tick);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const count = window.frameRequests;
    audio.pause();
    audio.removeEventListener("timeupdate", tick);
    return { frameRequests: count, timeUpdates: updates };
  });
  const home = page.getByRole("button", { name: "Home", exact: true });
  await home.click();
  const samples = [];
  const cycle = async () => {
    await review.click();
    await page.getByRole("tab", { name: "Notes", exact: true }).click();
    const ms = await home.evaluate(async (button) => {
      const start = performance.now();
      button.click();
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      return performance.now() - start;
    });
    await review.waitFor();
    return ms;
  };
  for (let i = 0; i < 4; i++) await cycle();
  const before = await measure();
  for (let i = 0; i < 10; i++) samples.push(await cycle());
  const middle = await measure();
  for (let i = 0; i < 10; i++) samples.push(await cycle());
  const after = await measure();
  console.log(
    JSON.stringify({
      playback,
      before,
      middle,
      after,
      homeTwoFrameP95ms: +samples.sort((a, b) => a - b)[18].toFixed(1),
    }),
  );
} finally {
  await browser.close();
}
