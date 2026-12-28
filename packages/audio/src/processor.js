// Runs in the audio thread: feeds the detector and reports what it finds.
const BLOCK = 128;
const REPORT_BLOCKS = 16; // one level report every 43 ms at 48 kHz

class BassupProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions: { module, minHz, maxHz, isBass, recording } }) {
    super();
    const { exports } = new WebAssembly.Instance(module);
    this.dsp = exports;
    this.stream = exports.bassup_new(sampleRate, minHz, maxHz, isBass);
    if (!this.stream) throw new Error("Invalid detection range");
    this.input = new Float32Array(exports.memory.buffer, exports.bassup_input(this.stream), BLOCK);
    this.recording = recording ? new Float32Array(recording.samples) : null;
    this.recorded = recording ? new Int32Array(recording.length) : null;
    this.loops = recording?.loops ?? false;
    this.isRecording = true;
    this.at = 0;
    this.blocks = 0;
    this.level = 0;
    this.previousLevel = 0;
    this.nextFrame = currentFrame;
    this.gaps = 0;
    this.port.onmessage = ({ data }) => {
      if ("record" in data) {
        this.isRecording = data.record;
        return;
      }
      exports.bassup_configure(this.stream, data.gate, data.minClarity, data.stable);
    };
  }

  process([input]) {
    if (this.blocks > 0 && currentFrame !== this.nextFrame) this.gaps++;
    this.nextFrame = currentFrame + BLOCK;
    if (input[0]) this.input.set(input[0]);
    else this.input.fill(0);
    if (this.recording && this.loops) {
      // Each moment has its place, so sound that was lost does not move the rest.
      this.recording.set(this.input, currentFrame % this.recording.length);
      Atomics.store(this.recorded, 0, this.nextFrame);
    } else if (this.recording && this.isRecording && this.at + BLOCK <= this.recording.length) {
      this.recording.set(this.input, this.at);
      this.at += BLOCK;
      Atomics.store(this.recorded, 0, this.at);
    }
    this.blocks++;
    const found = this.dsp.bassup_push(this.stream);
    this.level = Math.max(this.level, this.dsp.bassup_level(this.stream));
    if (found & 2) {
      const ago = this.blocks * BLOCK - this.dsp.bassup_note_attack(this.stream);
      this.port.postMessage({
        type: "note",
        attack: (this.nextFrame - ago) / sampleRate,
        confirmed: this.nextFrame / sampleRate,
        hz: this.dsp.bassup_note_hz(this.stream),
        clarity: this.dsp.bassup_note_clarity(this.stream),
        level: Math.max(this.level, this.previousLevel),
      });
    }
    if (found & 16) {
      this.port.postMessage({ type: "certain", hz: this.dsp.bassup_certain_hz(this.stream) });
    }
    if (found & 8) {
      const ago = this.blocks * BLOCK - this.dsp.bassup_attack(this.stream);
      this.port.postMessage({ type: "attack", attack: (this.nextFrame - ago) / sampleRate });
    }
    if (this.blocks % REPORT_BLOCKS === 0) {
      this.port.postMessage({
        type: "level",
        level: this.level,
        gaps: this.gaps,
        hz: this.dsp.bassup_hz(this.stream),
        clarity: this.dsp.bassup_clarity(this.stream),
      });
      this.previousLevel = this.level;
      this.level = 0;
    }
    return true;
  }
}

registerProcessor("bassup", BassupProcessor);
