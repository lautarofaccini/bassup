// Spike 3: SQLite over OPFS. Usage: node sqlite.mjs speed|kill [events|kills] [vfs[:journal]...]
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { percentile, serve } from "./common.mjs";

const [mode = "speed", amount, ...picked] = process.argv.slice(2);
const variants = picked.length ? picked : ["opfs-sahpool", "opfs-sahpool:wal", "opfs"];
const options = (v) => ({ vfs: v.split(":")[0], journal: v.split(":")[1] });
const server = await serve();
const round = (n) => Math.round(n * 100) / 100;
const summary = (t) => ({
  p50: round(percentile(t, 50)),
  p95: round(percentile(t, 95)),
  p99: round(percentile(t, 99)),
  max: round(percentile(t, 100)),
});
const profileDir = () => mkdtempSync(join(tmpdir(), "bassup-spike-"));
const removeDir = (dir) =>
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });

async function ready(page) {
  await page.goto(`${server.url}/db.html`);
  await page.waitForFunction(() => window.ready);
  return page;
}
const call = (page, op, args) => page.evaluate(([o, a]) => window.call(o, a), [op, args]);

async function speed(variant) {
  const dir = profileDir();
  const launch = () => chromium.launchPersistentContext(dir, { channel: "chrome", headless: true });
  const report = { variant };
  try {
    let ctx = await launch();
    let page = await ready(ctx.pages()[0]);
    const first = await call(page, "open", options(variant));
    report.version = first.version;
    report.journal = first.journal;
    report.bulkMs = round(await call(page, "bulk", { n: Number(amount ?? 100000) }));
    report.insertMs = summary(await call(page, "inserts", { n: 2000 }));
    const raw = await call(page, "stats", { n: 60 });
    report.statsRawMs = { ...summary(raw.times), rows: raw.rows };
    const derived = await call(page, "stats", { n: 60, derived: true });
    report.statsDerivedMs = { ...summary(derived.times), rows: derived.rows };
    report.rebuild = await call(page, "rebuild");
    report.appendOnly = await call(page, "immutable");
    await ctx.close();

    const opens = [];
    for (let i = 0; i < 10; i++) {
      ctx = await launch();
      page = await ready(ctx.pages()[0]);
      const o = await call(page, "open", options(variant));
      opens.push(o.totalMs);
      report.reopenedCount = o.count;
      if (i === 9) {
        report.firstTabLock = await page.evaluate(() => window.lock());
        const second = await ready(await ctx.newPage());
        report.secondTabLock = await second.evaluate(() => window.lock());
        report.secondTabOpen = await call(second, "open", options(variant)).then(
          (r) => `opened, ${r.count} events`,
          (e) => e.message.split("\n")[0].slice(0, 200),
        );
        report.firstTabAfter = await call(page, "check");
      }
      await ctx.close();
    }
    report.coldOpenMs = summary(opens);
    report.opens = opens.map(Math.round);
  } finally {
    removeDir(dir);
  }
  return report;
}

const chrome =
  process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : "/usr/bin/google-chrome";

/** Own browser process, so it can be killed abruptly by its pid. */
async function spawnChrome(dir) {
  const portFile = join(dir, "DevToolsActivePort");
  rmSync(portFile, { force: true });
  const child = spawn(
    chrome,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${dir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: "ignore", detached: process.platform !== "win32" },
  );
  const exited = new Promise((r) => child.once("exit", r));
  let port;
  for (let i = 0; i < 200 && !port; i++) {
    await new Promise((r) => setTimeout(r, 50));
    if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0];
  }
  if (!port) throw new Error("Chrome did not start");
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const kill = async () => {
    if (process.platform === "win32") {
      try {
        execFileSync("taskkill", ["/F", "/T", "/PID", String(child.pid)], { stdio: "ignore" });
      } catch {
        // Fails if a child process dies first; the exit is awaited below anyway.
        child.kill("SIGKILL");
      }
    } else process.kill(-child.pid, "SIGKILL");
    await exited;
  };
  return { page: browser.contexts()[0].pages()[0], kill };
}

async function killLoop(variant, kills) {
  const dir = profileDir();
  const result = { kills: 0, lost: 0, gaps: 0, corrupt: 0, events: 0, recovered: 0 };
  let acked = 0;
  try {
    for (let i = 0; i <= kills; i++) {
      const { page, kill } = await spawnChrome(dir);
      await page.exposeFunction("onAck", (seq) => {
        acked = Math.max(acked, seq);
      });
      await ready(page);
      await call(page, "open", options(variant));
      const c = await call(page, "check");
      if (c.max < acked) result.lost += acked - c.max;
      if (c.max > acked) result.recovered += c.max - acked;
      if (c.count !== c.max) result.gaps++;
      if (c.integrity !== "ok") result.corrupt++;
      result.events = c.count;
      acked = c.max;
      if (i < kills) {
        const before = acked;
        page.evaluate(() => void window.call("hammer")).catch(() => {});
        while (acked < before + 20) await new Promise((r) => setTimeout(r, 5));
        await new Promise((r) => setTimeout(r, 100 + Math.random() * 400));
        result.kills++;
      }
      await kill();
    }
  } finally {
    removeDir(dir);
  }
  return result;
}

try {
  for (const variant of variants) {
    if (mode === "speed") console.log(JSON.stringify(await speed(variant), null, 1));
    else {
      const lanes = 5;
      const each = Math.ceil(Number(amount ?? 50) / lanes);
      const all = await Promise.all(Array.from({ length: lanes }, () => killLoop(variant, each)));
      const total = all.reduce((a, b) =>
        Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])),
      );
      console.log(JSON.stringify({ variant, ...total }));
    }
  }
} finally {
  server.close();
}
process.exit(0);
