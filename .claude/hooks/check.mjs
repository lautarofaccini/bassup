// Stop hook: a task is not finished while lint, types or tests fail.
import { execSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

process.chdir(process.env.CLAUDE_PROJECT_DIR ?? ".");
const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const changed = execSync("git status --porcelain", { encoding: "utf8" }).trim();
// stop_hook_active: Claude already got one failure report; do not loop forever.
if (input.stop_hook_active || !changed) process.exit(0);

const checks = ["check:lint", "check:types", "check:test"];
if (/\.rs$|Cargo\./m.test(changed)) checks.push("check:rust");
const { error, status, stdout, stderr } = spawnSync("pnpm", ["run", `/^(${checks.join("|")})$/`], {
  encoding: "utf8",
  shell: false,
});
if (error) {
  // Not a code problem, so warn without blocking (exit 1).
  console.error(
    `No se corrieron los controles: ${error.message}. Si pnpm está recién instalado, reiniciá la app.`,
  );
  process.exit(1);
}
if (status !== 0) {
  console.error(`Fallan los controles del proyecto:\n${`${stdout}\n${stderr}`.slice(-4000)}`);
  process.exit(2);
}
