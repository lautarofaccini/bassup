const sab = (bytes) => new SharedArrayBuffer(bytes);
const module = await WebAssembly.compileStreaming(fetch("/dsp.wasm"));

async function createNode(ctx, seconds, timed) {
  await ctx.audioWorklet.addModule("/processor.js");
  const blocks = Math.ceil((seconds * ctx.sampleRate) / 128);
  const o = { module, estimates: sab((blocks / 4 + 1) * 32), counters: sab(16) };
  if (timed) {
    o.clock = sab(4);
    o.costs = sab(blocks * 4);
    new Worker("/clock.js").postMessage(o.clock);
    await new Promise((r) => setTimeout(r, 200));
  }
  const node = new AudioWorkletNode(ctx, "spike", { processorOptions: o });
  const failed = new Promise((_, reject) => {
    node.onprocessorerror = () => reject(new Error("processor error"));
  });
  const globals = await Promise.race([
    new Promise((r) => {
      node.port.onmessage = (e) => r(e.data);
    }),
    failed,
  ]);
  const read = () => {
    const [blocksDone, n, jumps, growths] = new Int32Array(o.counters);
    const costs = timed ? [...new Float32Array(o.costs, 0, Math.min(blocks, blocksDone))] : [];
    return {
      blocks: blocksDone,
      jumps,
      growths,
      globals,
      costs,
      estimates: [...new Float64Array(o.estimates, 0, n * 4)],
    };
  };
  return { node, read };
}

/** Deterministic run, to compare with the native build. */
window.offline = async () => {
  const samples = new Float32Array(await (await fetch("/signal.f32")).arrayBuffer());
  const ctx = new OfflineAudioContext(1, samples.length, 48000);
  const { node, read } = await createNode(ctx, samples.length / 48000, false);
  const buffer = new AudioBuffer({ length: samples.length, sampleRate: 48000 });
  buffer.copyToChannel(samples, 0);
  const source = new AudioBufferSourceNode(ctx, { buffer });
  source.connect(node).connect(ctx.destination);
  source.start();
  await ctx.startRendering();
  return read();
};

function loadUi() {
  const canvas = document.querySelector("canvas");
  const g = canvas.getContext("2d");
  let garbage = [];
  const draw = (t) => {
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < 600; i++) {
      g.fillStyle = `hsl(${(i + t / 10) % 360} 80% 50%)`;
      g.fillRect((i * 37 + t / 5) % canvas.width, (i * 53) % canvas.height, 20, 20);
    }
    garbage = Array.from({ length: 20000 }, (_, i) => ({ i }));
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  setInterval(() => {
    const end = performance.now() + 40;
    while (performance.now() < end) garbage.length;
  }, 200);
}

/** Real-time run from the (fake) microphone. */
window.live = async ({ seconds, timed, busy }) => {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
  const { node, read } = await createNode(ctx, seconds + 2, timed);
  ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
  if (busy) loadUi();
  await ctx.resume();
  const stats = () => {
    const s = ctx.playbackStats;
    return s ? { underrunEvents: s.underrunEvents, underrunDuration: s.underrunDuration } : null;
  };
  await new Promise((r) => setTimeout(r, 1000));
  const before = { wall: performance.now(), audio: ctx.currentTime, stats: stats() };
  // Once a second: how far the audio clock is behind the wall clock.
  const drift = [];
  for (let i = 0; i < seconds; i++) {
    await new Promise((r) => setTimeout(r, before.wall + (i + 1) * 1000 - performance.now()));
    const wall = performance.now() - before.wall;
    drift.push((ctx.currentTime - before.audio) * 1000 - wall);
  }
  const after = { wall: performance.now(), audio: ctx.currentTime, stats: stats() };
  const settings = stream.getAudioTracks()[0].getSettings();
  return {
    ...read(),
    before,
    after,
    drift,
    settings,
    baseLatency: ctx.baseLatency,
    outputLatency: ctx.outputLatency,
  };
};
window.ready = true;
