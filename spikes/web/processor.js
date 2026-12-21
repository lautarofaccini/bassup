const FIELDS = 4; // frame, hz, clarity, rms

class SpikeProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions: o }) {
    super();
    const { exports } = new WebAssembly.Instance(o.module, {});
    this.wasm = exports;
    this.dsp = exports.dsp_new(sampleRate);
    this.input = new Float32Array(exports.memory.buffer, exports.dsp_input(this.dsp), 128);
    this.memoryBytes = exports.memory.buffer.byteLength;
    this.clock = o.clock && new Int32Array(o.clock);
    this.costs = o.costs && new Float32Array(o.costs);
    this.estimates = new Float64Array(o.estimates);
    this.counters = new Int32Array(o.counters); // blocks, estimates, frame jumps, memory growths
    this.nextFrame = -1;
    this.port.postMessage({
      performance: typeof performance,
      TextDecoder: typeof TextDecoder,
      fetch: typeof fetch,
    });
  }

  process([input]) {
    const c = this.counters;
    const start = this.clock ? Atomics.load(this.clock, 0) : 0;
    if (this.nextFrame >= 0 && currentFrame !== this.nextFrame) Atomics.add(c, 2, 1);
    this.nextFrame = currentFrame + 128;
    if (input[0]) this.input.set(input[0]);
    else this.input.fill(0);
    if (this.wasm.dsp_push(this.dsp)) {
      const n = Atomics.load(c, 1);
      const at = n * FIELDS;
      if (at < this.estimates.length) {
        this.estimates[at] = currentFrame;
        this.estimates[at + 1] = this.wasm.dsp_hz(this.dsp);
        this.estimates[at + 2] = this.wasm.dsp_clarity(this.dsp);
        this.estimates[at + 3] = this.wasm.dsp_rms(this.dsp);
        Atomics.store(c, 1, n + 1);
      }
    }
    if (this.wasm.memory.buffer.byteLength !== this.memoryBytes) Atomics.store(c, 3, 1);
    const block = Atomics.load(c, 0);
    if (this.costs && block < this.costs.length) {
      this.costs[block] = Atomics.load(this.clock, 0) - start;
    }
    Atomics.store(c, 0, block + 1);
    return true;
  }
}

registerProcessor("spike", SpikeProcessor);
