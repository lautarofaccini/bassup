// Goes from an old version to a new one with the button, by closing the app (only in a copy with
// another name) and by opening the new installer. Nobody answers anything on the way.
// It replaces the installed app: use a copy with another name, or a computer that is thrown away.
import { execFileSync, spawn } from "node:child_process";
import { join, resolve } from "node:path";

const [old, latest, expected, name = "Bassup"] = process.argv.slice(2);
if (!old || !latest || !expected)
  throw new Error(
    "Usage: desktop-update-test.mjs <old installer> <new installer> <version> [name]",
  );
if (name === "Bassup" && !process.env.CI) throw new Error("It would replace your own Bassup");

const APP = join(process.env.LOCALAPPDATA ?? "", name, "bassup.exe");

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

/**
 * Finds a button by how its name starts, like a screen reader does: with the rights of an administrator,
 * like in CI, the window cannot be debugged.
 * @param {number} id @param {string} name @param {boolean} press
 */
const button = (id, name, press) =>
  powershell(`
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $A = [Windows.Automation.AutomationElement]
    function Get-Is($property, $value) { New-Object Windows.Automation.PropertyCondition $property, $value }
    $window = $A::RootElement.FindFirst('Children', (Get-Is $A::ProcessIdProperty ${id}))
    $button = $window.FindAll('Descendants', (Get-Is $A::ControlTypeProperty ([Windows.Automation.ControlType]::Button))) |
      Where-Object { $_.Current.Name -match '^(${name})' } | Select-Object -First 1
    if ($button) { $button.Current.Name }
    if ($button -and ${press ? "$true" : "$false"}) {
      $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    }`);

const UPDATE = "Actualizar y|Update and";
const FIRST_USE = "Empezar de cero|Start from zero";

/** The first time, the app asks for the bass before anything else. */
const offersUpdate = (/** @type {number} */ id) => {
  button(id, FIRST_USE, true);
  return button(id, UPDATE, false);
};

/** Installs the old version, opens it and waits until it offers the new one. */
async function start() {
  stop();
  execFileSync(resolve(String(old)), ["/S"]);
  if (installed().startsWith(String(expected))) throw new Error("The old version is the new one");
  console.log(`Installed ${installed()}`);
  const id = Number(spawn(APP).pid);
  await until("the button to update", 90, () => offersUpdate(id));
  return id;
}

/** @param {string} way @param {number} from @param {number} [id] the process that has to go */
async function updated(way, from, id = 0) {
  await until(`${way}: version ${expected}`, 60, () => installed().startsWith(String(expected)));
  if (way !== "closing")
    await until(`${way}: the app opens`, 30, () => running().some((each) => each !== id));
  console.log(`${way}: ${installed()} in ${((Date.now() - from) / 1000).toFixed(1)} s`);
}

const id = await start();
let from = Date.now();
button(id, UPDATE, true);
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
