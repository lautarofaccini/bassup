import { midiToHz, type TabNote } from "@bassup/core";
import { pluckString, type Touch } from "./pluck.ts";

/**
 * Sounds of the app. The microphone hears them too: all of them are far over what the
 * detector listens to in a bass (ADR 0044, crates/dsp-cli/tests/cues.rs).
 *
 * A right answer is a soft shake, like a shaker: one for each of these, in seconds. A mistake
 * has no sound. It is on the screen, and a beep at each one is unbearable.
 */
const CUES = {
  right: [0.05, 0.07],
  /** The same, short: the next note may come at once. */
  next: [0.05],
  pause: [0.16],
} as const;
const SHAKE_HZ = 6500;
const SHAKE_VOLUME = 0.12;
/** Between the start of two of them. */
const SHAKE_EVERY = 0.09;
/** A metronome click: pitch, seconds and volume. */
const CLICKS = {
  accent: [6272, 0.03, 0.2],
  count: [4699, 0.03, 0.2],
  /** The beats during a series. */
  beat: [4699, 0.03, 0.12],
  /** Over the notes of an example, when nobody is listening to the bass. */
  exampleAccent: [3136, 0.05, 0.75],
  example: [2349, 0.05, 0.6],
  /** What goes between two beats of the count. */
  part: [6272, 0.02, 0.07],
  /** Over a recording: the one that confuses the detector the least. */
  soft: [8000, 0.03, 0.05],
} as const;
/** The notes of an ear exercise. */
const LISTEN = 0.7;
const LISTEN_VOLUME = 0.3;
const LOWEST_LISTEN = 48;
/** Until the microphone has heard the end, in seconds. */
const TAIL = 0.22;

let soundsUntil = 0;
let speaking = 0;
/** Whether the microphone may be hearing the notes or the voice of the app. */
export const isSounding = () => speaking > 0 || performance.now() < soundsUntil;
const willSound = (seconds: number) => {
  soundsUntil = Math.max(soundsUntil, performance.now() + 1000 * seconds);
};

const STRING_VOLUME = 0.9;
/** Without the right hand, a note starts softer. */
const LEGATO_VOLUME = 0.6;
const BEND = 1;
/** Semitones and turns in each second of a vibrato. */
const VIBRATO = 0.35;
const VIBRATIONS = 5;
/** How fast a finger stops a string, in seconds. */
const DAMP = 0.012;

/** A note of an example. */
export interface Sounding {
  /** Seconds from the start. */
  readonly at: number;
  readonly length: number;
  readonly midi: number;
  readonly to?: number | undefined;
  readonly bends?: boolean;
  readonly shakes?: boolean;
  readonly touch?: Touch;
  /** From 0 to 1. The usual one is that of a single string. */
  readonly volume?: number;
}

const TOUCHES: Partial<Record<NonNullable<TabNote["how"]>, Touch>> = {
  hammer: "legato",
  pull: "legato",
  tap: "legato",
};
/** How a note of a tablature sounds. */
export const soundOf = ({ fret, how }: Pick<TabNote, "fret" | "how">) =>
  ({
    bends: how === "bend",
    shakes: how === "vibrato",
    touch: fret === null ? "muted" : ((how && TOUCHES[how]) ?? "pluck"),
  }) satisfies Partial<Sounding>;

/** What sounds is prepared this long before, in seconds. */
const AHEAD = 1.5;
const EVERY_MS = 200;

export type Cue = keyof typeof CUES;

/** Up and down again. */
const fade = (volume: number) =>
  Float32Array.from({ length: 33 }, (_, step) => volume * Math.sin((Math.PI * step) / 32));

export function createCues() {
  const context = new AudioContext();
  const sounding = new Set<AudioScheduledSourceNode>();
  let noise: AudioBuffer | null = null;

  function tone(hz: number, start: number, length: number, volume: number, type: OscillatorType) {
    const source = new OscillatorNode(context, { frequency: hz, type });
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setValueCurveAtTime(fade(volume), start, length - 0.001);
    source.connect(gain).connect(context.destination);
    source.onended = () => sounding.delete(source);
    sounding.add(source);
    source.start(start);
    source.stop(start + length);
  }

  /** Noise without anything low, that comes and goes without a click. */
  function shake(start: number, length: number) {
    if (!noise) {
      const { sampleRate } = context;
      noise = new AudioBuffer({ length: sampleRate / 4, sampleRate });
      noise.copyToChannel(
        Float32Array.from({ length: noise.length }, () => 2 * Math.random() - 1),
        0,
      );
    }
    const source = new AudioBufferSourceNode(context, { buffer: noise });
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setValueCurveAtTime(fade(SHAKE_VOLUME), start, length - 0.001);
    let last: AudioNode = source;
    for (let i = 0; i < 3; i++) {
      const filter = new BiquadFilterNode(context, { type: "highpass", frequency: SHAKE_HZ });
      last = last.connect(filter);
    }
    last.connect(gain).connect(context.destination);
    source.onended = () => sounding.delete(source);
    sounding.add(source);
    source.start(start);
    source.stop(start + length);
  }

  function silence() {
    for (const source of sounding) source.stop();
    sounding.clear();
  }

  /** Plays an example in so many seconds, like a bass would. */
  function strum(notes: readonly Sounding[], a4Hz: number, wait: number) {
    let end = 0;
    for (const { at, length, midi, to, bends, shakes, touch = "pluck", ...note } of notes) {
      const start = context.currentTime + wait + at;
      const { sampleRate } = context;
      const samples = pluckString(midiToHz(midi, a4Hz), length + 0.15, sampleRate, touch);
      const buffer = new AudioBuffer({ length: samples.length, sampleRate });
      buffer.copyToChannel(samples, 0);
      const source = new AudioBufferSourceNode(context, { buffer });
      // Faster is higher: this is how it bends and slides.
      const rate = (note: number) => 2 ** ((note - midi) / 12);
      if (to !== undefined) {
        source.playbackRate.setValueAtTime(rate(midi), start + 0.35 * length);
        source.playbackRate.exponentialRampToValueAtTime(rate(to), start + 0.5 * length);
      }
      if (bends) {
        source.playbackRate.setValueAtTime(rate(midi), start + 0.2 * length);
        source.playbackRate.exponentialRampToValueAtTime(rate(midi + BEND), start + 0.45 * length);
        source.playbackRate.setValueAtTime(rate(midi + BEND), start + 0.6 * length);
        source.playbackRate.exponentialRampToValueAtTime(rate(midi), start + 0.85 * length);
      }
      if (shakes) {
        for (let i = 1; i < 2 * VIBRATIONS * length; i++) {
          const way = i % 2 === 0 ? 0 : VIBRATO;
          source.playbackRate.linearRampToValueAtTime(
            rate(midi + way),
            start + i / (2 * VIBRATIONS),
          );
        }
      }
      const gain = new GainNode(context, { gain: 0 });
      const volume = note.volume ?? (touch === "legato" ? LEGATO_VOLUME : STRING_VOLUME);
      gain.gain.setValueAtTime(volume, start);
      gain.gain.setTargetAtTime(0, start + length, DAMP);
      source.connect(gain).connect(context.destination);
      source.onended = () => sounding.delete(source);
      sounding.add(source);
      source.start(start);
      source.stop(start + length + 0.15);
      end = Math.max(end, at + length);
    }
    willSound(wait + end + TAIL);
  }

  return {
    silence,
    strum,
    /**
     * Plays many notes from a moment of its clock. They are prepared little by little:
     * each one is a sound to write. Returns how to stop.
     */
    stream(notes: readonly Sounding[], a4Hz: number, start: number): () => void {
      let ready = 0;
      const prepare = () => {
        const passed = context.currentTime - start;
        const near: Sounding[] = [];
        for (let note = notes[ready]; note && note.at < passed + AHEAD; note = notes[ready]) {
          near.push(note);
          ready++;
        }
        if (near.length > 0) strum(near, a4Hz, start - context.currentTime);
      };
      const timer = setInterval(prepare, EVERY_MS);
      prepare();
      return () => {
        clearInterval(timer);
        silence();
      };
    },
    /** Seconds, on the clock of the clicks. */
    now: () => context.currentTime,
    /** A click in so many seconds. */
    click(wait: number, kind: keyof typeof CLICKS) {
      const [hz, length, volume] = CLICKS[kind];
      tone(hz, context.currentTime + wait, length, volume, "sine");
    },
    /** Plays the notes and calls back at the end. Returns how to cancel. */
    listen(midis: readonly number[], a4Hz: number, done: () => void): () => void {
      // Small speakers cannot play the lowest notes.
      const up = 12 * Math.max(0, Math.ceil((LOWEST_LISTEN - Math.min(...midis)) / 12));
      midis.forEach((midi, i) => {
        const start = context.currentTime + 0.05 + i * LISTEN;
        tone(midiToHz(midi + up, a4Hz), start, LISTEN, LISTEN_VOLUME, "triangle");
      });
      willSound(0.05 + midis.length * LISTEN + TAIL);
      const timer = setTimeout(done, 1000 * midis.length * LISTEN + 100);
      return () => {
        clearTimeout(timer);
        silence();
      };
    },
    /** Seconds until what is played comes out of the speakers. */
    latency: () => context.outputLatency || context.baseLatency || 0,
    /** Plays a recording in so many seconds. */
    sample(samples: Float32Array<ArrayBuffer>, sampleRate: number, wait: number) {
      if (samples.length === 0) return;
      const buffer = new AudioBuffer({ length: samples.length, sampleRate });
      buffer.copyToChannel(samples, 0);
      const source = new AudioBufferSourceNode(context, { buffer });
      source.connect(context.destination);
      source.onended = () => sounding.delete(source);
      sounding.add(source);
      source.start(context.currentTime + wait);
      willSound(wait + buffer.duration + TAIL);
    },
    /** Returns for how many seconds to ignore the microphone. */
    play(cue: Cue): number {
      CUES[cue].forEach((length, i) => {
        shake(context.currentTime + i * SHAKE_EVERY, length);
      });
      const seconds = CUES[cue].length * SHAKE_EVERY + TAIL;
      willSound(seconds);
      return seconds;
    },
    close: () => void context.close(),
  };
}

/** A voice that never tells when it ends does not block the exercise. */
const LONGEST = 6000;

/** Says it and calls back at the end. Returns how to cancel. */
export function speak(text: string, language: string, done: () => void): () => void {
  let finished = false;
  speaking++;
  const end = () => {
    if (finished) return false;
    finished = true;
    speaking--;
    willSound(TAIL);
    clearTimeout(timer);
    return true;
  };
  const finish = () => {
    if (end()) done();
  };
  const timer = setTimeout(finish, LONGEST);
  const speech = window.speechSynthesis as SpeechSynthesis | undefined;
  if (!speech) {
    finish();
    return () => {};
  }
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = speech.getVoices().filter((voice) => voice.lang.startsWith(language));
  // One of the computer, so nothing is sent to a server.
  const voice = voices.find((each) => each.localService) ?? voices[0];
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang ?? language;
  utterance.onend = finish;
  utterance.onerror = finish;
  speech.speak(utterance);
  return () => {
    end();
    speech.cancel();
  };
}
