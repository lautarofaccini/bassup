import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

interface Package {
  name: string;
  versions: string[];
  paths: string[];
  license: string;
  homepage?: string;
}

/** The licenses of what the app is made with, as they ask: a file next to it. */
function read(): string {
  const found = execSync("pnpm -r licenses list --prod --json", { encoding: "utf8" });
  const packages = (Object.values(JSON.parse(found)) as Package[][])
    .flat()
    .toSorted((a, b) => a.name.localeCompare(b.name));
  return packages
    .map(({ name, versions, paths: [path = ""], license, homepage }) => {
      const file = readdirSync(path).find((each) => /^(licen[cs]e|copying)/i.test(each));
      const text = file ? readFileSync(join(path, file), "utf8").trim() : "";
      return [`${name} ${versions.join(", ")}`, license, homepage, "", text].join("\n");
    })
    .join(`\n\n${"-".repeat(40)}\n\n`);
}

export const licenses = (): Plugin => ({
  name: "licenses",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "licenses.txt", source: read() });
  },
});
