// Goes from an old version to a new one with the button, by closing the app (only in a copy with
// another name) and by opening the new installer. Nobody answers anything on the way.
// It replaces the installed app: use a copy with another name, or a computer that is thrown away.
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const [old, latest, expected, name = "Bassup"] = process.argv.slice(2);
if (!old || !latest || !expected)
  throw new Error(
    "Usage: desktop-update-test.mjs <old installer> <new installer> <version> [name]",
  );
if (name === "Bassup" && !process.env.CI) throw new Error("It would replace your own Bassup");

const { chromium } = createRequire(resolve("apps/web/package.json"))("@playwright/test");
const APP = join(process.env.LOCALAPPDATA ?? "", name, "bassup.exe");
const PORT = 9777;

const powershell = (/** @type {string} */ command) =>
  execFileSync("powershell", ["-NoProfile", "-Command", `${command}; exit 0`], {
    encoding: "utf8",
  }).trim();
const installed = () => powershell(`(Get-Item '${APP}').VersionInfo.ProductVersion`);
const OURS = `Get-Process bassup -ErrorAction SilentlyContinue | Where-Object Path -eq '${APP}'`;
const running = () => powershell(`(${OURS}).Id`).split(/\s+/).filter(Boolean).map(Number);
const stop = () => powershell(`${OURS} | Stop-Process -Force`);

/**
 * @template T
 * @param {string} what @param {number} seconds @param {() => T | Promise<T>} check
 */
async function until(what, seconds, check) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
    try {
      const found = await check();
      if (found) return found;
    } catch {} // Not yet.
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`Timeout: ${what}`);
}

/** Installs the old version, opens it and waits until it offers the new one. */
async function start() {
  stop();
  execFileSync(resolve(String(old)), ["/S"]);
  if (installed().startsWith(String(expected))) throw new Error("The old version is the new one");
  const app = spawn(APP, {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
    },
  });
  const browser = await until("the window", 60, () =>
    chromium.connectOverCDP(`http://127.0.0.1:${PORT}`),
  );
  const page = await until("the page", 30, () => browser.contexts()[0]?.pages()[0]);
  const button = page.getByRole("button", { name: /^(actualizar|update)/i });
  await button.waitFor({ timeout: 60_000 }).catch(async (error) => {
    console.log(await page.locator("body").innerText());
    throw error;
  });
  return { button, id: Number(app.pid) };
}

/** @param {string} way @param {number} from @param {number} [id] the process that has to go */
async function updated(way, from, id = 0) {
  await until(`${way}: version ${expected}`, 60, () => installed().startsWith(String(expected)));
  if (way !== "closing")
    await until(`${way}: the app opens`, 30, () => running().some((each) => each !== id));
  console.log(`${way}: ${installed()} in ${((Date.now() - from) / 1000).toFixed(1)} s`);
}

const { button, id } = await start();
let from = Date.now();
await button.click();
await updated("button", from, id);

if (name !== "Bassup") {
  await start();
  from = Date.now();
  powershell(`(${OURS}).CloseMainWindow()`);
  await updated("closing", from);
  await new Promise((done) => setTimeout(done, 3000));
  if (running().length > 0) throw new Error("It opened again after closing it");
}

execFileSync(resolve(old), ["/S"]);
from = Date.now();
spawn(resolve(latest), { detached: true, stdio: "ignore" });
await updated("installer", from);
stop();
process.exit(0);
