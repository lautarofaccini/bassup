// Puts the installer next to the web app, with the file that the desktop app reads to update itself.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const SITE = "https://bassup.pages.dev/desktop";
const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error("Usage: desktop-release.mjs <installer dir> <output dir>");

const name = readdirSync(from).find((file) => file.endsWith(".exe"));
const version = name?.match(/_(\d+\.\d+\.\d+)_/)?.[1];
if (!name || !version) throw new Error(`No installer in ${from}`);
mkdirSync(to, { recursive: true });
copyFileSync(join(from, name), join(to, "Bassup-setup.exe"));

const signature = join(from, `${name}.sig`);
if (existsSync(signature)) {
  // With the version in its name, an old copy in a cache never matches a new signature.
  copyFileSync(join(from, name), join(to, name));
  const platform = { signature: readFileSync(signature, "utf8"), url: `${SITE}/${name}` };
  writeFileSync(
    join(to, "latest.json"),
    JSON.stringify({ version, platforms: { "windows-x86_64": platform } }, null, 2),
  );
} else console.warn("Without a signature the desktop app cannot update itself: see README.md");
console.log(`Desktop ${version}`);
