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

/** What the app learned from: recordings that are not in it, but ask to be named. */
const DATA = [
  "NSynth",
  "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
  "https://magenta.tensorflow.org/datasets/nsynth",
  "",
  'J. Engel, C. Resnick, A. Roberts, S. Dieleman, D. Eck, K. Simonyan, and M. Norouzi, "Neural',
  'Audio Synthesis of Musical Notes with WaveNet Autoencoders", 2017. The network that decides',
  "the notes of a bass was trained with it.",
  "",
  "GuitarSet",
  "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
  "https://zenodo.org/records/3371780",
  "",
  'Q. Xi, R. Bittner, J. Pauwels, X. Ye, and J. P. Bello, "GuitarSet: A Dataset for Guitar',
  'Transcription", ISMIR 2018. The networks that hear a guitar and a bass were trained with it.',
  "",
  "BabySlakh",
  "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
  "https://zenodo.org/records/4603870",
  "",
  'E. Manilow, G. Wichern, P. Seetharaman, and J. Le Roux, "Cutting Music Source Separation Some',
  'Slakh", WASPAA 2019. The networks that hear a bass were trained with it.',
].join("\n");
const RULE = `\n\n${"-".repeat(40)}\n\n`;

/** The licenses of what the app is made with, as they ask: a file next to it. */
function read(): string {
  const found = execSync("pnpm -r licenses list --prod --json", { encoding: "utf8" });
  const packages = (Object.values(JSON.parse(found)) as Package[][])
    .flat()
    .toSorted((a, b) => a.name.localeCompare(b.name));
  const texts = packages
    .map(({ name, versions, paths: [path = ""], license, homepage }) => {
      const file = readdirSync(path).find((each) => /^(licen[cs]e|copying)/i.test(each));
      const text = file ? readFileSync(join(path, file), "utf8").trim() : "";
      return [`${name} ${versions.join(", ")}`, license, homepage, "", text].join("\n");
    })
    .concat(DATA);
  return texts.join(RULE);
}

export const licenses = (): Plugin => ({
  name: "licenses",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "licenses.txt", source: read() });
  },
});
