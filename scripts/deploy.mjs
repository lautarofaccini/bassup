// Deploys apps/web/dist to Cloudflare Pages from CI and exposes the resulting URL.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PROJECT = "bassup";
const { BRANCH, COMMIT, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, GITHUB_OUTPUT } = process.env;
for (const [name, value] of Object.entries({
  BRANCH,
  COMMIT,
  CLOUDFLARE_ACCOUNT_ID,
  CLOUDFLARE_API_TOKEN,
  GITHUB_OUTPUT,
})) {
  if (!value) throw new Error(`Missing ${name}`);
}

const api = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/pages/projects/${PROJECT}`;
const project = await fetch(api, { headers: { Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` } });
if (!project.ok && project.status !== 404) {
  throw new Error(`Cloudflare answered ${project.status}: ${await project.text()}`);
}

const report = join(tmpdir(), "wrangler-output.ndjson");
function wrangler(...args) {
  const { status } = spawnSync("pnpm", ["exec", "wrangler", "pages", ...args], {
    stdio: "inherit",
    env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: report },
  });
  if (status !== 0) throw new Error(`wrangler pages ${args[0]} failed`);
}

if (project.status === 404) wrangler("project", "create", PROJECT, "--production-branch", "main");
wrangler(
  "deploy",
  "apps/web/dist",
  `--project-name=${PROJECT}`,
  `--branch=${BRANCH}`,
  `--commit-hash=${COMMIT}`,
);

const deployment = readFileSync(report, "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .find((entry) => entry.type.startsWith("pages-deploy") && entry.url);
if (!deployment) throw new Error("wrangler did not report a deployment URL");
appendFileSync(GITHUB_OUTPUT, `url=${deployment.url}\n`);
console.log(`Deployed: ${deployment.url}`);
