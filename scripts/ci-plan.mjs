// Tells CI what has to run. When in doubt, everything.
//   app:    something of the app changed, not only the documentation.
//   native: something in Rust changed.
//   test:   in main, false when these same files already passed in their pull request.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const REQUIRED = ["lint", "types", "test", "rust", "web"];
const { GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_OUTPUT } = process.env;

const run = (/** @type {string} */ command, /** @type {string[]} */ ...args) =>
  execFileSync(command, args, { encoding: "utf8" }).trim();
const api = (/** @type {string} */ path) =>
  JSON.parse(run("gh", "api", `repos/${GITHUB_REPOSITORY}/${path}`));

/** Main joins the commits of a pull request in one: what matters is that the files are the same. */
function wasTested() {
  const [pull] = api(`commits/${GITHUB_SHA}/pulls`);
  const head = pull?.head.sha;
  if (!head) return false;
  if (api(`git/commits/${head}`).tree.sha !== run("git", "rev-parse", "HEAD^{tree}")) return false;
  const runs = api(`commits/${head}/check-runs?per_page=100`).check_runs;
  return REQUIRED.every((name) => {
    const results = runs.filter(
      (/** @type {{ name: string; app: { slug: string } }} */ each) =>
        each.name === name && each.app.slug === "github-actions",
    );
    const passed = (/** @type {{ conclusion: string }} */ { conclusion }) =>
      conclusion === "success" || (conclusion === "skipped" && name !== "web");
    return results.length > 0 && results.every(passed);
  });
}

// In a pull request it is a merge commit, and its first parent is main.
const files = run("git", "diff", "--name-only", "HEAD^1", "HEAD").split("\n").filter(Boolean);
const isCi = files.some((file) => /^(\.github|scripts)\//.test(file));
const app = isCi || files.some((file) => !/(\.md$)|^(docs|\.claude)\//.test(file));
const native =
  isCi ||
  files.some((file) => /^(crates|fixtures|apps\/desktop)\/|^Cargo\.|^rust-toolchain/.test(file));
let tested = false;
if (GITHUB_EVENT_NAME === "push") {
  try {
    tested = wasTested();
  } catch (error) {
    console.warn(error);
  }
}
const plan = { app, native, test: !tested };
console.log(plan);
if (GITHUB_OUTPUT) {
  const lines = Object.entries(plan).map(([name, value]) => `${name}=${value}\n`);
  appendFileSync(GITHUB_OUTPUT, lines.join(""));
}
