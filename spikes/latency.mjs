// Checks the latency page against known delays, without speaker or microphone.
import { chromium } from "@playwright/test";
import { serve } from "./common.mjs";

const server = await serve();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const results = await Promise.all(
  [20, 73.5, 240].map(async (delay) => {
    const page = await browser.newPage();
    await page.goto(`${server.url}/latency/index.html?selftest=${delay}`);
    await page.click("#start");
    await page.waitForSelector("#result:not([hidden])", { timeout: 90000 });
    return { delay, ...JSON.parse(await page.textContent("#result")) };
  }),
);
await browser.close();
server.close();
for (const r of results) {
  const ok = r.detected === "100/100" && Math.abs(r.p50 - r.delay) < 0.5 && r.stdDev < 0.5;
  console.log(`${ok ? "ok" : "FAIL"} ${r.delay} ms -> p50 ${r.p50}, p95 ${r.p95}, ${r.detected}`);
  if (!ok) process.exitCode = 1;
}
