// Writes what the networks that hear a recorded bass learn from (ADR 0042). Then: train-bass-line.py
// Needs GuitarSet (https://zenodo.org/records/3371780), with its annotations in <guitarset>/ann and
// the recordings of the microphone in <guitarset>/mic, and the 16 kHz version of BabySlakh
// (https://zenodo.org/records/4603870).
// node --max-old-space-size=12000 scripts/bass-examples.mjs <guitarset> <babyslakh> <out>
import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { createLooks, LOOKED, LOOKS } from "../packages/core/src/bass-line.ts";
import { findRises, TAKE_RATE, toTakeRate } from "../packages/core/src/bass-notes.ts";
import { about, drawnBass, readWav, slowGuitar } from "./bass-sounds.mjs";

const [guitarSet, slakh, out] = process.argv.slice(2);
if (!out) throw new Error("Where is GuitarSet, where BabySlakh and where to write?");
/** Nobody hears this player, nor these songs, until the end. */
const UNSEEN_PLAYER = "05";
const UNSEEN_SONGS = ["Track00010", "Track00013", "Track00019"];
/** Their notes and their sound do not go together. */
const BROKEN_SONGS = ["Track00012", "Track00018"];
/** Phrases made with the notes of a real bass, and drawn ones. */
const PHRASES = Number(process.env.PHRASES ?? 900);
const DRAWN = Number(process.env.DRAWN ?? 500);
/** Times that each piece is heard, each one with another pitch and other equipment. */
const TIMES = { solo: 3, chords: 1, song: 7 };

const random = Math.random;
const pick = (all) => all[Math.floor(all.length * random())];

/** The notes of a MIDI file, in seconds. */
function readMidi(file) {
  const bytes = readFileSync(file);
  const tracks = bytes.readUInt16BE(10);
  const division = bytes.readUInt16BE(12);
  const events = [];
  let start = 14;
  for (let track = 0; track < tracks; track++) {
    let at = start + 8;
    const end = at + bytes.readUInt32BE(start + 4);
    let [tick, status] = [0, 0];
    const number = () => {
      let [value, byte] = [0, 0];
      do {
        byte = bytes[at++];
        value = value * 128 + (byte & 127);
      } while (byte & 128);
      return value;
    };
    while (at < end) {
      tick += number();
      if (bytes[at] & 128) status = bytes[at++];
      if (status === 0xff) {
        const kind = bytes[at++];
        const length = number();
        if (kind === 0x51) events.push({ tick, order: 0, tempo: bytes.readUIntBE(at, 3) });
        at += length;
      } else if (status >= 0xf0) at += number();
      else {
        const kind = status >> 4;
        const midi = bytes[at++];
        const volume = kind === 12 || kind === 13 ? 0 : bytes[at++];
        if (kind === 9 && volume > 0) events.push({ tick, order: 2, midi, starts: true });
        else if (kind === 9 || kind === 8) events.push({ tick, order: 1, midi });
      }
    }
    start = end;
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  let [tempo, lastTick, seconds] = [500_000, 0, 0];
  const sounding = new Map();
  const notes = [];
  for (const { tick, tempo: change, midi, starts } of events) {
    seconds += ((tick - lastTick) * tempo) / division / 1e6;
    lastTick = tick;
    if (change) {
      tempo = change;
      continue;
    }
    const last = sounding.get(midi);
    if (last) last.end = seconds;
    sounding.delete(midi);
    if (!starts) continue;
    const note = { at: seconds, end: seconds + 1, midi };
    notes.push(note);
    sounding.set(midi, note);
  }
  return notes;
}

/** The basses of the songs. They sound an octave lower than they are written. */
function findBasses() {
  return readdirSync(slakh)
    .filter((song) => song.startsWith("Track") && !BROKEN_SONGS.includes(song))
    .sort()
    .flatMap((song) => {
      const about = readFileSync(join(slakh, song, "metadata.yaml"), "utf8");
      return [...about.matchAll(/(?<=\n) {2}(S\d+):\n((?: {4}.*\n?)+)/g)]
        .filter(([, , text]) => /inst_class: Bass/.test(text))
        .map(([, stem]) => ({
          song,
          wav: join(slakh, song, "stems", `${stem}.wav`),
          midi: join(slakh, song, "MIDI", `${stem}.mid`),
        }))
        .filter(({ wav }) => existsSync(wav));
    });
}

function readBass({ wav, midi }) {
  const { samples, rate } = readWav(wav);
  const notes = readMidi(midi).map((note) => ({ ...note, midi: note.midi - 12 }));
  return { samples: toTakeRate(samples, rate), notes };
}

/** Slower and lower, like the tape of a recorder. */
function slower({ samples, notes }, down) {
  const ratio = 2 ** (down / 12);
  return {
    samples: toTakeRate(samples, TAKE_RATE / ratio),
    notes: notes.map(({ at, end, midi }) => ({
      at: at * ratio,
      end: end * ratio,
      midi: midi - down,
    })),
  };
}

/** What an amplifier, a room and the automatic volume of a microphone do. */
function heardThrough(sound) {
  const loudest = sound.reduce((most, x) => Math.max(most, Math.abs(x)), 1e-9);
  let samples = sound.map((x) => x / loudest);
  if (random() < 0.35) {
    const drive = 1 + 6 * random() ** 2;
    samples = samples.map((x) => Math.tanh(drive * x) / Math.tanh(drive));
  }
  if (random() < 0.4) {
    const wet = 0.05 + 0.35 * random();
    const room = Float32Array.from(samples);
    for (let wall = 0; wall < 4; wall++) {
      const delay = Math.round(TAKE_RATE * (0.011 + 0.04 * random()));
      const back = 0.5 + 0.3 * random();
      const echo = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        echo[i] = samples[i] + (i >= delay ? back * echo[i - delay] : 0);
        room[i] += wet * 0.25 * (echo[i] - samples[i]);
      }
    }
    samples = room;
  }
  if (random() < 0.5) {
    const limit = 0.02 + 0.3 * random();
    const ratio = 0.3 + 0.7 * random();
    const attack = 1 - Math.exp(-1 / (TAKE_RATE * (0.001 + 0.02 * random())));
    const release = 1 - Math.exp(-1 / (TAKE_RATE * (0.03 + 0.5 * random())));
    let level = 0;
    for (let i = 0; i < samples.length; i++) {
      const now = Math.abs(samples[i]);
      level += (now > level ? attack : release) * (now - level);
      if (level > limit) samples[i] *= (limit / level) ** ratio;
    }
  }
  return samples;
}

/** Shorter notes do not have enough of the string. */
const SHORTEST = 0.18;
const LONGEST = 3;

/** The notes of a bass that sound alone, to play others with them. */
function singleNotes(bass) {
  const { samples, notes } = readBass(bass);
  return notes.flatMap(({ at, end, midi }, i) => {
    const before = notes[i - 1];
    const next = notes[i + 1]?.at ?? at + LONGEST;
    const length = Math.min(next, end + 0.05) - at;
    if (length < SHORTEST || midi < 30 || (before && before.end > at + 0.02)) return [];
    const from = Math.round(at * TAKE_RATE);
    const sound = samples.slice(from, from + Math.round(Math.min(length, LONGEST) * TAKE_RATE));
    let silence = 0;
    while (silence < 800 && Math.abs(sound[silence]) < 0.01) silence++;
    return [{ midi, sound, silence }];
  });
}

/** A phrase that nobody played, with a pedal note and strings that ring over each other. */
function phrase(basses) {
  const bass = pick(basses);
  const lowest = pick([28, 28, 28, 28, 26, 24, 23, 22]);
  const beat = 0.085 + 0.3 * random();
  const pedal = random() < 0.75 ? Math.floor(2.4 * random()) : null;
  const rings = random() < 0.6;
  const isMuted = random() < 0.3;
  /** Hits on a muted string and touches of the hand: they sound, and they are not notes. */
  const dead = random() < 0.6 ? 0.25 * random() : 0;
  const detuned = 0.075 * about();
  let hand = Math.floor(9 * random());
  let at = 0.3;
  const notes = [];
  const last = [];
  for (let i = 30 + Math.floor(30 * random()); i > 0; i--) {
    const isOpen = pedal !== null && random() < 0.55;
    const string = isOpen ? pedal : Math.floor(4 * random());
    if (random() < 0.08) hand = Math.floor(12 * random());
    const fret = isOpen || random() < 0.12 ? 0 : hand + Math.floor(4 * random());
    last.forEach((note, other) => {
      if (!note) return;
      if (other === string) note.end = Math.min(note.end, at - pick([0, 0, 0.03 * random()]));
      else if (!(rings && random() < 0.75)) note.end = Math.min(note.end, at + 0.08 * random());
    });
    const held = random() < 0.15 ? 0.5 * beat : 9;
    const note = {
      at,
      midi: lowest + 5 * string + fret,
      end: at + (isMuted ? 0.06 + 0.15 * random() : held),
      volume: 10 ** (-0.6 * random()),
    };
    notes.push(note);
    last[string] = note;
    if (random() < dead) {
      const hit = at + beat * (0.3 + 0.5 * random());
      notes.push({
        at: hit,
        midi: lowest + Math.floor(20 * random()),
        end: hit + 0.004,
        volume: 10 ** (-0.2 - 0.8 * random()),
        isDead: true,
      });
    }
    at += beat * pick([1, 1, 1, 1, 1, 2, 0.5, 1.5]) * (1 + 0.03 * about());
    if (random() < 0.03) at += 0.6;
  }
  const samples = new Float32Array(Math.ceil((at + 1) * TAKE_RATE));
  for (const { at: start, end, midi, volume, isDead } of notes) {
    const near = Array.from({ length: 11 }, () => pick(bass));
    const {
      sound,
      silence,
      midi: own,
    } = near.toSorted((a, b) => Math.abs(a.midi - midi) - Math.abs(b.midi - midi))[0];
    const ratio = 2 ** ((midi + detuned + 0.05 * about() - own) / 12);
    const from = Math.round(start * TAKE_RATE) - Math.round(silence / ratio);
    const fades = isDead ? 0.004 + 0.008 * random() : 0.006 + 0.02 * random();
    const release = Math.exp(-1 / (TAKE_RATE * fades));
    let gain = (0.5 * volume) / sound.reduce((most, x) => Math.max(most, Math.abs(x)), 1e-9);
    for (let i = 0; from + i < samples.length; i++) {
      const place = i * ratio;
      const low = Math.floor(place);
      if (low + 1 >= sound.length) break;
      if (from + i > end * TAKE_RATE) gain *= release;
      if (gain < 1e-4) break;
      if (from + i < 0) continue;
      const tail = Math.min(1, (sound.length - place) / 400);
      samples[from + i] +=
        gain * tail * (sound[low] + (place - low) * (sound[low + 1] - sound[low]));
    }
  }
  return { samples, notes: notes.filter(({ isDead }) => !isDead) };
}

/** All the pieces, with what sort of sound each one is. */
function listPieces() {
  const pieces = [];
  const names = readdirSync(join(guitarSet, "ann")).map((file) => file.replace(".jams", ""));
  const solos = names.filter((name) => name.includes("solo"));
  for (const name of names.filter((each) => !each.startsWith(UNSEEN_PLAYER))) {
    const times = solos.includes(name) ? TIMES.solo : TIMES.chords;
    for (let time = 0; time < times; time++) pieces.push({ kind: "guitar", name, time });
  }
  const unseen = solos.filter((name) => name.startsWith(UNSEEN_PLAYER));
  for (const name of unseen) pieces.push({ kind: "guitar", name, time: 0, isUnseen: true });
  for (const [index, { song }] of findBasses().entries()) {
    const isUnseen = UNSEEN_SONGS.includes(song);
    for (let time = 0; time < (isUnseen ? 1 : TIMES.song); time++) {
      pieces.push({ kind: "song", index, time, isUnseen });
    }
  }
  for (let time = 1; time <= PHRASES; time++) pieces.push({ kind: "phrase", time });
  for (let time = 1; time <= DRAWN; time++) pieces.push({ kind: "drawn", time });
  return pieces;
}

function play({ kind, name, index, time }, basses, notes) {
  if (kind === "guitar") {
    return slowGuitar(guitarSet, name, time === 0 ? 12 : 10 + Math.floor(9 * random()));
  }
  if (kind === "song") {
    const bass = readBass(basses[index]);
    return time === 0
      ? bass
      : slower(bass, pick([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1, -2]) + 0.2 * about());
  }
  return kind === "phrase" ? phrase(notes()) : drawnBass();
}

if (isMainThread) {
  const file = openSync(`${out}.f32`, "w");
  const about = [];
  let row = 0;
  const count = availableParallelism();
  const work = (part) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), {
        argv: process.argv.slice(2),
        workerData: { part, count },
      });
      worker.on("message", ({ looks, ...piece }) => {
        writeSync(file, looks);
        about.push({ ...piece, row });
        row += piece.rises.length;
      });
      worker.once("exit", resolve);
      worker.once("error", reject);
    });
  await Promise.all(Array.from({ length: count }, (_, part) => work(part)));
  closeSync(file);
  writeFileSync(`${out}.json`, JSON.stringify(about));
  console.log(`${about.length} pieces and ${row} rises`);
} else {
  const { part, count } = workerData;
  const look = createLooks(440);
  const basses = findBasses();
  let single;
  const notesOf = () => {
    single ??= basses.filter(({ song }) => !UNSEEN_SONGS.includes(song)).map(singleNotes);
    return single;
  };
  for (const piece of listPieces().filter((_, i) => i % count === part)) {
    const { samples, notes } = play(piece, basses, notesOf);
    const sound = piece.time === 0 || random() < 0.25 ? samples : heardThrough(samples);
    const rises = findRises(sound);
    const size = LOOKS.length * LOOKED;
    const looks = new Float32Array(rises.length * size);
    for (const [i, at] of rises.entries()) {
      look(sound, at, looks.subarray(i * size, (i + 1) * size));
    }
    parentPort.postMessage({
      kind: piece.kind,
      isUnseen: piece.isUnseen === true,
      rises,
      notes: notes.map(({ at, midi }) => [at, midi]),
      looks: new Uint8Array(looks.buffer),
    });
  }
}
