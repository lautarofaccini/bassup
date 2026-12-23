// Creates the key that signs the updates of the desktop app. The private half goes
// straight to the secrets of the repository, and a copy stays in the home of the owner.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const CONFIG = "apps/desktop/src-tauri/tauri.conf.json";
const dir = join(homedir(), ".tauri");
const key = join(dir, "bassup.key");

function run(command, input) {
  const { status } = spawnSync(command, {
    shell: true,
    input,
    stdio: ["pipe", "ignore", "inherit"],
  });
  if (status !== 0) throw new Error(`Failed: ${command.split(" ").slice(0, 4).join(" ")}`);
}

mkdirSync(dir, { recursive: true });
// Never replaced: installed apps only trust the first one.
if (!existsSync(key)) {
  run(`pnpm --filter @bassup/desktop tauri signer generate --ci --password "" -w "${key}"`);
}
run("gh secret set TAURI_SIGNING_PRIVATE_KEY", readFileSync(key));
const config = readFileSync(CONFIG, "utf8");
const pubkey = readFileSync(`${key}.pub`, "utf8").trim();
writeFileSync(CONFIG, config.replace(/"pubkey": "[^"]*"/, `"pubkey": "${pubkey}"`));
console.log(`Listo. La clave privada está en ${key}: guardá una copia, no se puede recuperar.`);
