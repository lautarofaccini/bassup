// Puts the installer next to the web app, with the file that the desktop app reads to update itself.
//   desktop-release.mjs <installer dir> <output dir>   the one that was just built
//   desktop-release.mjs keep <output dir>              the one that is published now
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SITE = "https://bassup.pages.dev/desktop";
const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error("Usage: desktop-release.mjs <installer dir | keep> <output dir>");
mkdirSync(to, { recursive: true });

/** With the version in its name, an old copy in a cache never matches a new signature. */
const nameOf = (/** @type {string} */ version) => `Bassup_${version}_x64-setup.exe`;

async function download(/** @type {string} */ file) {
  const answer = await fetch(`${SITE}/${file}`, { signal: AbortSignal.timeout(120_000) });
  if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
  return Buffer.from(await answer.arrayBuffer());
}

if (from === "keep") {
  const latest = await download("latest.json");
  const { version } = JSON.parse(latest.toString("utf8"));
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a version: ${version}`);
  const installer = await download(nameOf(version));
  // For a file that is not there, the site answers with the app.
  if (installer.toString("latin1", 0, 2) !== "MZ") throw new Error("That is not an installer");
  writeFileSync(join(to, nameOf(version)), installer);
  writeFileSync(join(to, "Bassup-setup.exe"), installer);
  writeFileSync(join(to, "latest.json"), latest);
  console.log(`Desktop ${version}, the same as before`);
} else {
  const name = readdirSync(from).find((file) => file.endsWith(".exe"));
  const version = name?.match(/_(\d+\.\d+\.\d+)_/)?.[1];
  if (!name || !version) throw new Error(`No installer in ${from}`);
  const signature = readFileSync(join(from, `${name}.sig`), "utf8");
  copyFileSync(join(from, name), join(to, nameOf(version)));
  copyFileSync(join(from, name), join(to, "Bassup-setup.exe"));
  const platform = { signature, url: `${SITE}/${nameOf(version)}` };
  writeFileSync(
    join(to, "latest.json"),
    JSON.stringify({ version, platforms: { "windows-x86_64": platform } }, null, 2),
  );
  console.log(`Desktop ${version}`);
}
