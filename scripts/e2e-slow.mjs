// Runs the e2e tests with little processor, like the CI server. It finds the
// errors that only a slow computer shows. Run `pnpm build` first.
//
// The tests go in groups. Each one has its own two threads, so they do not slow
// each other down. With arguments for Playwright, it is a single group.
import { execFileSync, spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { setTimeout as wait } from "node:timers/promises";

const URL = "http://localhost:4173";
const THREADS = 2;
const [mode, first, ...rest] = process.argv.slice(2);

const run = (command, args, options) =>
  spawn(command, args, { stdio: "inherit", shell: process.platform === "win32", ...options });
const ended = (child) => new Promise((resolve) => child.on("exit", (code) => resolve(code ?? 1)));

/** What this process starts inherits its threads. */
function useThreads(from) {
  const threads = Array.from({ length: THREADS }, (_, i) => from + i);
  if (process.platform === "win32") {
    const mask = threads.reduce((sum, thread) => sum + 2 ** thread, 0);
    const command = `(Get-Process -Id ${process.pid}).ProcessorAffinity = ${mask}`;
    execFileSync("powershell", ["-NoProfile", "-Command", command]);
  } else if (process.platform === "linux") {
    execFileSync("taskset", ["-cp", threads.join(","), String(process.pid)]);
  }
}

if (mode === "--group") {
  useThreads(Number(first));
  const args = ["--filter", "@bassup/web", "exec", "playwright", "test", "--workers=2", ...rest];
  process.exit(await ended(run("pnpm", args, { env: { ...process.env, E2E_BASE_URL: URL } })));
}

const isUp = () =>
  fetch(URL).then(
    () => true,
    () => false,
  );
if (await isUp()) throw new Error(`Something else is using ${URL}`);
const vite = new globalThis.URL("../apps/web/node_modules/vite/bin/vite.js", import.meta.url);
const server = spawn(
  process.execPath,
  [vite.pathname.replace(/^\/(\w:)/, "$1"), "preview", "--port", "4173", "--strictPort"],
  {
    cwd: new globalThis.URL("../apps/web", import.meta.url),
    stdio: "ignore",
  },
);
try {
  for (let i = 0; i < 60 && !(await isUp()); i++) await wait(500);
  const chosen = process.argv.slice(2);
  // Half of the computer stays free.
  const groups =
    chosen.length > 0 ? 1 : Math.max(1, Math.floor(availableParallelism() / 2 / THREADS));
  const codes = await Promise.all(
    Array.from({ length: groups }, (_, i) => {
      const which =
        groups > 1 ? [`--shard=${i + 1}/${groups}`, `--output=test-results/${i}`] : chosen;
      const args = [process.argv[1], "--group", String(i * THREADS), ...which];
      return ended(spawn(process.execPath, args, { stdio: "inherit" }));
    }),
  );
  process.exitCode = Math.max(...codes);
} finally {
  server.kill();
}
