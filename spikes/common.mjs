import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, extname, join, resolve } from "node:path";

export const here = import.meta.dirname;
export const out = join(here, "out");
mkdirSync(out, { recursive: true });

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
};
const wasm = join(here, "dsp/target/wasm32-unknown-unknown/release/spike_dsp.wasm");
export const cli = join(
  here,
  `dsp/target/release/spike-dsp-cli${process.platform === "win32" ? ".exe" : ""}`,
);
const sqliteDir = join(here, "node_modules/@sqlite.org/sqlite-wasm/dist");

function locate(path) {
  if (path === "/dsp.wasm") return wasm;
  if (path === "/signal.f32") return join(out, "signal.f32");
  if (path.startsWith("/latency/")) return join(here, "latency", basename(path));
  const [dir, rel] = path.startsWith("/sqlite/")
    ? [sqliteDir, path.slice(8)]
    : [join(here, "web"), path.slice(1)];
  const file = resolve(dir, rel);
  return file.startsWith(dir) ? file : null;
}

/** Local static server with the same isolation headers as production. */
export async function serve() {
  const server = createServer((req, res) => {
    const file = locate(new URL(req.url, "http://x").pathname);
    if (!file || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cache-Control": "no-store",
    });
    createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://localhost:${server.address().port}`, close: () => server.close() };
}

export function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

export const midiToHz = (midi) => 440 * 2 ** ((midi - 69) / 12);
export const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);

/** Plucked-string-like tone: decaying harmonics with slight inharmonicity. */
export function pluck(midi, seconds, rate = 48000) {
  const f0 = midiToHz(midi);
  const samples = new Float32Array(Math.round(seconds * rate));
  for (let h = 1; h <= 14; h++) {
    const f = h * f0 * Math.sqrt(1 + 5e-5 * h * h);
    const amp = 0.25 / h ** 0.8;
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate;
      const envelope = Math.min(1, t / 0.004) * Math.exp(-t * (0.6 + 0.35 * h));
      samples[i] += amp * envelope * Math.sin(2 * Math.PI * f * t + h);
    }
  }
  const fade = Math.round(0.02 * rate);
  for (let i = 0; i < fade; i++) samples[samples.length - 1 - i] *= i / fade;
  return samples;
}

export function sequence(notes, { note = 0.8, gap = 0.4, lead = 0.6 } = {}, rate = 48000) {
  const parts = [new Float32Array(lead * rate)];
  for (const midi of notes) parts.push(pluck(midi, note, rate), new Float32Array(gap * rate));
  const length = Math.ceil(parts.reduce((n, p) => n + p.length, 0) / 128) * 128;
  const all = new Float32Array(length);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

export function writeWav(file, samples, rate = 48000) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2);
  });
  writeFileSync(file, b);
}

export const micArgs = (wav, loop) => [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  `--use-file-for-fake-audio-capture=${wav}${loop ? "" : "%noloop"}`,
  "--autoplay-policy=no-user-gesture-required",
];
