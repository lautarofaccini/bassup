//! Decides which note a pluck was. It scores every note of the instrument with
//! a small network that looks at how the sound repeats and at its harmonics, so
//! it also works when a phone loses the lowest ones (ADR 0044).

use realfft::{ComplexToReal, RealFftPlanner, RealToComplex, num_complex::Complex32};
use std::sync::Arc;

/// Lowest and highest note that it can tell, in semitones.
pub const LOWEST: i32 = 20;
pub const NOTES: usize = 54;
/// Everything it needs is far below the half of this.
const RATE: f32 = 12_000.0;
/// Sound looked at, at most, in samples of `RATE`: 170 ms.
const WINDOW: usize = 2048;
const FFT: usize = 4096;
/// Longest delay compared, as a part of the frame.
const MAX_LAG: f32 = 0.62;
/// Sound before the pluck, to tell what was already ringing: 85 ms.
const BEFORE: usize = 1024;
/// Quieter than the loudest harmonic by this, in decades, it is nothing.
const DEPTH: f32 = 3.0;

/// How much louder than before a note is, at most: ten times, in units of two decades. The
/// network learned from notes that follow each other, and after a real silence it took a
/// clear one for a knock (ADR 0046).
const FROM_SILENCE: f32 = 0.5;

/// Delays compared, in periods of the note.
const LAGS: [f32; 12] = [
    1.0, 2.0, 3.0, 0.5, 1.5, 0.333_333, 0.666_667, 1.333_333, 0.25, 0.75, 0.2, 0.4,
];
/// Places of the spectrum looked at, in harmonics of the note.
const HARMONICS: [f32; 22] = [
    1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 0.5, 1.5, 2.5, 3.5, 4.5, 0.333_333,
    0.666_667, 1.333_333, 1.666_667, 2.333_333, 2.666_667, 3.333_333,
];
/// The first of them are also looked at in the sound before the pluck.
const OLD: usize = 6;
/// What is known of the whole sound.
pub const COMMON: usize = 4;
pub const FEATURES: usize = LAGS.len() + HARMONICS.len() + OLD + 1 + COMMON;

/// Low-pass filter of second order.
#[derive(Clone, Copy)]
struct LowPass {
    b: f32,
    a1: f32,
    a2: f32,
    s1: f32,
    s2: f32,
}

impl LowPass {
    fn new(rate: f32, hz: f32, q: f32) -> Self {
        let (sin, cos) = (std::f32::consts::TAU * hz / rate).sin_cos();
        let alpha = sin / (2.0 * q);
        let a0 = 1.0 + alpha;
        Self {
            b: (1.0 - cos) / 2.0 / a0,
            a1: -2.0 * cos / a0,
            a2: (1.0 - alpha) / a0,
            s1: 0.0,
            s2: 0.0,
        }
    }

    fn filter(&mut self, x: f32) -> f32 {
        let y = self.b * x + self.s1;
        self.s1 = 2.0 * self.b * x - self.a1 * y + self.s2;
        self.s2 = self.b * x - self.a2 * y;
        y
    }
}

/// Butterworth low-pass filter of eighth order.
pub struct Muffler([LowPass; 4]);

impl Muffler {
    pub fn new(rate: f32, hz: f32) -> Self {
        Self([0.509_8, 0.601_3, 0.9, 2.562_9].map(|q| LowPass::new(rate, hz, q)))
    }

    pub fn filter(&mut self, x: f32) -> f32 {
        self.0.iter_mut().fold(x, |x, filter| filter.filter(x))
    }
}

/// Over this there is nothing that tells which note it is.
const CUT_HZ: f32 = 1_100.0;

pub struct NoteReader {
    every: usize,
    rate: f32,
    skip: usize,
    muffler: Muffler,
    ring: Vec<f32>,
    /// Samples of the low rate received so far.
    time: usize,
    frame: Vec<f32>,
    hann: Vec<f32>,
    time_buf: Vec<f32>,
    freq: Vec<Complex32>,
    scratch: Vec<Complex32>,
    nsdf: Vec<f32>,
    levels: Vec<f32>,
    old: Vec<f32>,
    old_rms: f32,
    loudest: f32,
    len: usize,
    forward: Arc<dyn RealToComplex<f32>>,
    inverse: Arc<dyn ComplexToReal<f32>>,
    /// Frequency of each note as it sounds, up to half a semitone away.
    tuned: [f32; NOTES],
    a4_hz: f32,
}

impl NoteReader {
    pub fn new(sample_rate: f32) -> Self {
        let every = (sample_rate / RATE).round().max(1.0) as usize;
        let rate = sample_rate / every as f32;
        let mut planner = RealFftPlanner::<f32>::new();
        let forward = planner.plan_fft_forward(FFT);
        let inverse = planner.plan_fft_inverse(FFT);
        let scratch = forward.get_scratch_len().max(inverse.get_scratch_len());
        Self {
            every,
            rate,
            skip: 0,
            muffler: Muffler::new(sample_rate, CUT_HZ),
            ring: vec![0.0; 2 * WINDOW + BEFORE],
            time: 0,
            frame: vec![0.0; WINDOW],
            hann: vec![0.0; WINDOW],
            time_buf: vec![0.0; FFT],
            freq: forward.make_output_vec(),
            scratch: vec![Complex32::default(); scratch],
            nsdf: vec![0.0; WINDOW],
            levels: vec![0.0; FFT / 2 + 1],
            old: vec![0.0; FFT / 2 + 1],
            old_rms: 0.0,
            loudest: 0.0,
            len: 0,
            forward,
            inverse,
            tuned: [0.0; NOTES],
            a4_hz: 440.0,
        }
    }

    pub fn push(&mut self, x: f32) {
        let y = self.muffler.filter(x);
        self.skip += 1;
        if self.skip == self.every {
            self.skip = 0;
            let at = self.time % self.ring.len();
            self.ring[at] = y;
            self.time += 1;
        }
    }

    /// Samples of the low rate received so far.
    pub fn time(&self) -> usize {
        self.time
    }

    pub fn rate(&self) -> f32 {
        self.rate
    }

    fn load(&mut self, from: usize, to: usize) -> f32 {
        self.len = to - from;
        let size = self.ring.len();
        for (i, x) in self.frame[..self.len].iter_mut().enumerate() {
            *x = self.ring[(from + i) % size];
        }
        let frame = &mut self.frame[..self.len];
        let mean = frame.iter().sum::<f32>() / frame.len().max(1) as f32;
        frame.iter_mut().for_each(|x| *x -= mean);
        frame.iter().map(|x| x * x).sum()
    }

    /// Magnitudes of the frame, as a share of a sine of level 1.
    fn spectrum(&mut self) {
        let step = std::f32::consts::TAU / self.len as f32;
        for i in 0..self.len {
            self.hann[i] = 0.5 - 0.5 * (step * (i as f32 + 0.5)).cos();
            self.time_buf[i] = self.frame[i] * self.hann[i];
        }
        self.time_buf[self.len..].fill(0.0);
        self.transform();
        let scale = 4.0 / self.len as f32;
        for (level, bin) in self.levels.iter_mut().zip(&self.freq) {
            *level = scale * bin.norm();
        }
    }

    fn transform(&mut self) {
        let scratch = &mut self.scratch[..self.forward.get_scratch_len()];
        self.forward
            .process_with_scratch(&mut self.time_buf, &mut self.freq, scratch)
            .expect("buffers match the plan");
    }

    /// Remembers what sounded before a pluck, given where it started.
    pub fn remember(&mut self, attack: usize) {
        let to = attack.saturating_sub((0.004 * self.rate) as usize);
        let from = to
            .saturating_sub(BEFORE)
            .max(self.time.saturating_sub(self.ring.len()));
        if to <= from + 64 {
            self.old.fill(0.0);
            self.old_rms = 0.0;
            return;
        }
        let energy = self.load(from, to);
        self.old_rms = (energy / self.len as f32).sqrt();
        self.spectrum();
        std::mem::swap(&mut self.old, &mut self.levels);
    }

    /// Looks at the sound since `from`. False when there is too little of it.
    pub fn look(&mut self, from: usize) -> bool {
        let from = from.max(self.time.saturating_sub(WINDOW));
        if self.time < from + 256 {
            return false;
        }
        let energy = self.load(from, self.time);
        if energy <= 1e-8 * self.len as f32 {
            return false;
        }
        self.spectrum();
        self.loudest = self.levels.iter().fold(1e-9, |max, x| x.max(max));
        self.repeat(energy);
        for note in 0..NOTES {
            self.tuned[note] = self.tune(note);
        }
        true
    }

    /// How well the frame repeats itself after each delay.
    fn repeat(&mut self, energy: f32) {
        self.time_buf[..self.len].copy_from_slice(&self.frame[..self.len]);
        self.time_buf[self.len..].fill(0.0);
        self.transform();
        for bin in &mut self.freq {
            *bin = Complex32::new(bin.norm_sqr(), 0.0);
        }
        let scratch = &mut self.scratch[..self.inverse.get_scratch_len()];
        self.inverse
            .process_with_scratch(&mut self.freq, &mut self.time_buf, scratch)
            .expect("buffers match the plan");
        let scale = 2.0 / FFT as f32;
        let mut norm = 2.0 * energy;
        for lag in 0..self.lags() {
            if lag > 0 {
                norm -= self.frame[lag - 1].powi(2) + self.frame[self.len - lag].powi(2);
            }
            self.nsdf[lag] = scale * self.time_buf[lag] / norm.max(1e-12);
        }
    }

    fn lags(&self) -> usize {
        (self.len as f32 * MAX_LAG) as usize
    }

    fn hz(&self, note: usize) -> f32 {
        self.a4_hz * 2f32.powf((note as i32 + LOWEST - 69) as f32 / 12.0)
    }

    /// The bass may be a little out of tune: looks for the best period nearby.
    fn tune(&self, note: usize) -> f32 {
        let hz = self.hz(note);
        let (short, long) = (self.rate / hz / 1.0295, self.rate / hz * 1.0295);
        // A longer delay measures better: three periods, two or one.
        for periods in [3, 2, 1] {
            let (from, to) = (
                (periods as f32 * short).ceil() as usize,
                (periods as f32 * long).floor() as usize,
            );
            if to + 1 >= self.lags() {
                continue;
            }
            let peak = (from..=to)
                .filter(|&i| self.nsdf[i] >= self.nsdf[i - 1] && self.nsdf[i] > self.nsdf[i + 1])
                .max_by(|&a, &b| self.nsdf[a].total_cmp(&self.nsdf[b]));
            if let Some(i) = peak
                && self.nsdf[i] > 0.0
            {
                let (a, b, c) = (self.nsdf[i - 1], self.nsdf[i], self.nsdf[i + 1]);
                let shift = 0.5 * (a - c) / (a - 2.0 * b + c);
                return periods as f32 * self.rate / (i as f32 + shift);
            }
            break;
        }
        hz
    }

    /// Frequency of a note as it sounds now.
    pub fn tuned(&self, note: usize) -> f32 {
        self.tuned[note]
    }

    fn repeats(&self, lag: f32) -> f32 {
        let i = lag as usize;
        if i + 1 >= self.lags() {
            return 0.0;
        }
        let part = lag - i as f32;
        self.nsdf[i] * (1.0 - part) + self.nsdf[i + 1] * part
    }

    fn level(&self, levels: &[f32], hz: f32) -> f32 {
        let at = hz * FFT as f32 / self.rate;
        let i = at as usize;
        if hz > 1.15 * CUT_HZ || i + 1 >= levels.len() {
            return 0.0;
        }
        let part = at - i as f32;
        let level = levels[i] * (1.0 - part) + levels[i + 1] * part;
        (1.0 + (level / self.loudest).max(1e-9).log10() / DEPTH).max(0.0)
    }

    /// What the network is told about a note. `since` is in seconds.
    pub fn features(&self, note: usize, since: f32, into: &mut [f32; FEATURES]) {
        let hz = self.tuned[note];
        let period = self.rate / hz;
        let mut i = 0;
        let mut add = |x: f32| {
            into[i] = x;
            i += 1;
        };
        for lag in LAGS {
            add(self.repeats(lag * period));
        }
        for harmonic in HARMONICS {
            add(self.level(&self.levels, harmonic * hz));
        }
        for harmonic in &HARMONICS[..OLD] {
            add(self.level(&self.old, harmonic * hz));
        }
        add(note as f32 / NOTES as f32);
        let now =
            (self.frame[..self.len].iter().map(|x| x * x).sum::<f32>() / self.len as f32).sqrt();
        add((self.len as f32 / WINDOW as f32).sqrt());
        add((since / 0.2).min(2.0));
        add(((now / self.old_rms.max(1e-5)).log10() / 2.0).clamp(-1.0, FROM_SILENCE));
        let best = self.nsdf[..self.lags()]
            .iter()
            .skip(self.rate as usize / 700)
            .fold(0.0, |max: f32, x| x.max(max));
        add(best);
    }
}

/// Weights of the network, written by scripts/train-notes.py.
const WEIGHTS: &[u8] = include_bytes!("notes.bin");
const HIDDEN: [usize; 2] = [48, 24];
/// What tells that no new note started: the features of the best note and the two best scores.
const NOTHING_INPUTS: usize = FEATURES + 2;
const NOTHING_HIDDEN: usize = 16;
const LEAK: f32 = 0.01;

/// A layer of the network: weights by output, and then the biases.
struct Layer {
    weights: Vec<f32>,
    biases: Vec<f32>,
}

impl Layer {
    fn read(inputs: usize, outputs: usize, from: &mut impl Iterator<Item = f32>) -> Self {
        Self {
            weights: from.take(inputs * outputs).collect(),
            biases: from.take(outputs).collect(),
        }
    }

    fn run(&self, inputs: &[f32], outputs: &mut [f32]) {
        let rows = self.weights.chunks_exact(inputs.len());
        for ((out, row), bias) in outputs.iter_mut().zip(rows).zip(&self.biases) {
            let sum: f32 = row.iter().zip(inputs).map(|(w, x)| w * x).sum();
            *out = sum + bias;
        }
    }

    fn run_leaky(&self, inputs: &[f32], outputs: &mut [f32]) {
        self.run(inputs, outputs);
        for x in outputs {
            *x = if *x > 0.0 { *x } else { LEAK * *x };
        }
    }
}

pub struct Network {
    note: [Layer; 3],
    nothing: [Layer; 2],
}

impl Network {
    pub fn new() -> Self {
        let mut numbers = WEIGHTS
            .as_chunks::<4>()
            .0
            .iter()
            .map(|bytes| f32::from_le_bytes(*bytes));
        let from = &mut numbers;
        Self {
            note: [
                Layer::read(FEATURES, HIDDEN[0], from),
                Layer::read(HIDDEN[0], HIDDEN[1], from),
                Layer::read(HIDDEN[1], 1, from),
            ],
            nothing: [
                Layer::read(NOTHING_INPUTS, NOTHING_HIDDEN, from),
                Layer::read(NOTHING_HIDDEN, 1, from),
            ],
        }
    }

    fn score(&self, features: &[f32; FEATURES]) -> f32 {
        let (mut first, mut second, mut out) = ([0.0; HIDDEN[0]], [0.0; HIDDEN[1]], [0.0]);
        self.note[0].run_leaky(features, &mut first);
        self.note[1].run_leaky(&first, &mut second);
        self.note[2].run(&second, &mut out);
        out[0]
    }

    /// How likely each note of a range is, from 0 to 1. What is missing up to 1 is that
    /// no note started.
    pub fn answer(
        &self,
        reader: &NoteReader,
        range: std::ops::RangeInclusive<usize>,
        since: f32,
        into: &mut [f32; NOTES],
    ) {
        let mut row = [0.0; FEATURES];
        let mut inputs = [0.0; NOTHING_INPUTS];
        let mut best = [f32::MIN; 2];
        into.fill(f32::MIN);
        for note in range {
            reader.features(note, since, &mut row);
            let score = self.score(&row);
            into[note] = score;
            if score > best[0] {
                best = [score, best[0]];
                inputs[..FEATURES].copy_from_slice(&row);
            } else if score > best[1] {
                best[1] = score;
            }
        }
        inputs[FEATURES] = best[0] / 10.0;
        inputs[FEATURES + 1] = best[1] / 10.0;
        let (mut hidden, mut nothing) = ([0.0; NOTHING_HIDDEN], [0.0]);
        self.nothing[0].run_leaky(&inputs, &mut hidden);
        self.nothing[1].run(&hidden, &mut nothing);
        let top = best[0].max(nothing[0]);
        let share = |score: f32| (score - top).exp();
        let total = into.iter().map(|x| share(*x)).sum::<f32>() + share(nothing[0]);
        into.iter_mut().for_each(|x| *x = share(*x) / total);
    }
}

impl Default for Network {
    fn default() -> Self {
        Self::new()
    }
}
