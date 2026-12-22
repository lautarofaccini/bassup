const PULSES = 100;
const EVERY = 0.4; // seconds between pulses
const SEARCH = 0.38; // longest delay we look for
const MIN_SCORE = 0.35; // normalized correlation to accept a pulse
const $ = (id) => document.getElementById(id);
const test = new URLSearchParams(location.search).get("selftest"); // simulated delay in ms

/** Short 1 to 6 kHz sweep: small speakers play it and it is easy to locate. */
function makePulse(rate) {
  const n = Math.round(0.008 * rate);
  return Float32Array.from({ length: n }, (_, i) => {
    const t = i / rate;
    const window = Math.sin((Math.PI * i) / n) ** 2;
    return 0.8 * window * Math.sin(2 * Math.PI * (1000 * t + (5000 * t * t) / (2 * 0.008)));
  });
}

/** Best match of the pulse inside a recording: delay in frames and score. */
function locate(recording, pulse) {
  const energy = pulse.reduce((sum, x) => sum + x * x, 0);
  let window = 0;
  for (let i = 0; i < pulse.length; i++) window += recording[i] ** 2;
  let best = { frames: 0, score: 0 };
  for (let at = 0; at + pulse.length < recording.length; at++) {
    let dot = 0;
    for (let i = 0; i < pulse.length; i++) dot += recording[at + i] * pulse[i];
    const score = Math.abs(dot) / Math.sqrt(energy * window + 1e-12);
    if (score > best.score) best = { frames: at, score };
    window += recording[at + pulse.length] ** 2 - recording[at] ** 2;
  }
  return best;
}

const percentile = (sorted, p) => sorted[Math.ceil((p / 100) * sorted.length) - 1];
const round = (x) => Math.round(x * 10) / 10;

async function measure() {
  const ctx = new AudioContext({ latencyHint: "interactive" });
  await ctx.audioWorklet.addModule("./recorder.js");
  const recorder = new AudioWorkletNode(ctx, "recorder", {
    channelCount: 1,
    channelCountMode: "explicit",
  });
  recorder.connect(ctx.destination); // outputs silence, keeps it running
  let settings = {};
  let speaker = ctx.destination;
  if (test) {
    speaker = new DelayNode(ctx, { delayTime: Number(test) / 1000 });
    speaker.connect(recorder);
  } else {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    settings = stream.getAudioTracks()[0].getSettings();
    ctx.createMediaStreamSource(stream).connect(recorder);
  }
  await ctx.resume();

  const rate = ctx.sampleRate;
  const total = Math.ceil((PULSES * EVERY + 3) * rate);
  const recording = new Float32Array(total);
  const pulse = makePulse(rate);
  const buffer = new AudioBuffer({ length: pulse.length, sampleRate: rate });
  buffer.copyToChannel(pulse, 0);
  const first = Math.ceil((ctx.currentTime + 1.5) * rate);
  const origin = first - Math.round(0.5 * rate);
  let gaps = 0;
  let next = null;
  recorder.port.onmessage = ({ data: { frame, samples } }) => {
    if (next !== null && frame !== next) gaps++;
    next = frame + samples.length;
    const at = frame - origin;
    if (at >= 0 && at + samples.length <= total) recording.set(samples, at);
  };
  const sent = Array.from({ length: PULSES }, (_, i) => first + Math.round(i * EVERY * rate));
  for (const frame of sent) {
    const source = new AudioBufferSourceNode(ctx, { buffer });
    source.connect(speaker);
    source.start(frame / rate);
  }
  const wall = performance.now();
  const audio = ctx.currentTime;
  const end = sent.at(-1) / rate + SEARCH + 0.3;
  while (ctx.currentTime < end) {
    $("progress").value = sent.filter((f) => f / rate < ctx.currentTime).length;
    await new Promise((r) => setTimeout(r, 200));
    if (document.hidden) throw new Error("Se cambió de pestaña durante la prueba.");
  }
  const audioLostMs = performance.now() - wall - (ctx.currentTime - audio) * 1000;
  const latency = { base: ctx.baseLatency, output: ctx.outputLatency };
  await ctx.close();

  const found = sent
    .map((f) =>
      locate(recording.subarray(f - origin, f - origin + Math.round(SEARCH * rate)), pulse),
    )
    .filter((r) => r.score >= MIN_SCORE);
  const ms = found.map((r) => (r.frames / rate) * 1000).sort((a, b) => a - b);
  const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
  const peak = recording.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  return {
    detected: `${ms.length}/${PULSES}`,
    ...(ms.length > 0 && {
      p50: round(percentile(ms, 50)),
      p95: round(percentile(ms, 95)),
      min: round(ms[0]),
      max: round(ms.at(-1)),
      stdDev: round(Math.sqrt(ms.reduce((s, x) => s + (x - mean) ** 2, 0) / ms.length)),
      score: round(found.reduce((s, r) => s + r.score, 0) / found.length),
    }),
    peak: Math.round(peak * 1000) / 1000,
    gaps,
    audioLostMs: round(audioLostMs),
    baseLatencyMs: round(latency.base * 1000),
    outputLatencyMs: round((latency.output ?? 0) * 1000),
    contextRate: rate,
    micRate: settings.sampleRate,
    micChannels: settings.channelCount,
    processing: [settings.echoCancellation, settings.noiseSuppression, settings.autoGainControl],
    userAgent: navigator.userAgent,
  };
}

$("start").onclick = async () => {
  $("start").disabled = true;
  $("progress").hidden = false;
  $("status").textContent = "Midiendo. Hacé silencio.";
  try {
    const result = await measure();
    const detected = Number.parseInt(result.detected, 10);
    $("status").textContent =
      detected >= 90
        ? `Listo: ${result.p50} ms de ida y vuelta (p95: ${result.p95} ms).`
        : `Solo se oyeron ${result.detected} chasquidos. Subí un poco el volumen y repetí la prueba.`;
    $("result").textContent = JSON.stringify(result, null, 1);
    $("result").hidden = false;
    $("copy").hidden = false;
  } catch (error) {
    $("status").textContent =
      error.name === "NotAllowedError"
        ? "Falta el permiso del micrófono. Aceptalo y volvé a empezar."
        : `No se pudo medir: ${error.message}`;
  }
  $("start").disabled = false;
};
$("copy").onclick = async () => {
  await navigator.clipboard.writeText($("result").textContent);
  $("copy").textContent = "Copiado";
};
