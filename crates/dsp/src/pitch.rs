//! McLeod pitch method (MPM). It finds the period of the wave, so it still
//! works when the fundamental is weak or missing, as with a small microphone.

use realfft::{ComplexToReal, RealFftPlanner, RealToComplex, num_complex::Complex32};
use std::sync::Arc;

/// Periods of the lowest note that fit in the window. Gives 4096 samples at
/// 48 kHz for a bass tuned down to Bb0, and less for higher tunings.
const WINDOW_PERIODS: f32 = 2.3;
/// Longest period compared, as a part of the frame: 1.7 periods have to fit.
const MAX_LAG: f32 = 0.6;
/// The first peak this close to the highest one marks the period.
const PEAK_RATIO: f32 = 0.9;
/// Over this pitch a real guitar often repeats best every two or three periods,
/// so less is enough. A bass reaches it too, but through a small microphone it
/// may have no fundamental, and that would find an overtone.
const TREBLE_HZ: f32 = 230.0;
/// An instrument that starts over this is a guitar, also with seven strings.
const GUITAR_FROM_HZ: f32 = 50.0;
const TREBLE_RATIO: f32 = 0.7;
/// Below this level there is only silence.
const MIN_RMS: f32 = 1e-4;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pitch {
    pub hz: f32,
    /// How periodic the sound is, from 0 to 1.
    pub clarity: f32,
}

pub struct PitchDetector {
    sample_rate: f32,
    max_hz: f32,
    /// How close to the highest peak the first one has to be, over `TREBLE_HZ`.
    treble_ratio: f32,
    window: usize,
    /// Samples in the current frame, up to `window`.
    len: usize,
    fft_len: usize,
    frame: Vec<f32>,
    time: Vec<f32>,
    freq: Vec<Complex32>,
    scratch: Vec<Complex32>,
    nsdf: Vec<f32>,
    forward: Arc<dyn RealToComplex<f32>>,
    inverse: Arc<dyn ComplexToReal<f32>>,
}

impl PitchDetector {
    /// `min_hz` and `max_hz` come from the configured instrument.
    /// Reserves all the memory: `detect` never allocates.
    pub fn new(sample_rate: f32, min_hz: f32, max_hz: f32) -> Self {
        assert!(
            sample_rate.is_finite()
                && min_hz > 0.0
                && min_hz < max_hz
                && max_hz < sample_rate / 4.0
        );
        let window = (sample_rate / min_hz * WINDOW_PERIODS).ceil() as usize;
        let window = window.next_multiple_of(crate::BLOCK);
        let lags = (sample_rate / min_hz).ceil() as usize + 2;
        let fft_len = (window + lags).next_power_of_two();
        let mut planner = RealFftPlanner::<f32>::new();
        let forward = planner.plan_fft_forward(fft_len);
        let inverse = planner.plan_fft_inverse(fft_len);
        let scratch = forward.get_scratch_len().max(inverse.get_scratch_len());
        Self {
            sample_rate,
            max_hz,
            treble_ratio: if min_hz > GUITAR_FROM_HZ {
                TREBLE_RATIO
            } else {
                PEAK_RATIO
            },
            window,
            len: 0,
            fft_len,
            frame: vec![0.0; window],
            time: vec![0.0; fft_len],
            freq: forward.make_output_vec(),
            scratch: vec![Complex32::default(); scratch],
            nsdf: vec![0.0; lags],
            forward,
            inverse,
        }
    }

    /// Longest frame that `detect` accepts.
    pub fn window(&self) -> usize {
        self.window
    }

    /// Pitch of up to `window` samples, given in two consecutive parts so a
    /// ring buffer can be read without copying it first.
    pub fn detect(&mut self, older: &[f32], newer: &[f32]) -> Option<Pitch> {
        self.len = older.len() + newer.len();
        let frame = &mut self.frame[..self.len];
        frame[..older.len()].copy_from_slice(older);
        frame[older.len()..].copy_from_slice(newer);
        let mean = frame.iter().sum::<f32>() / frame.len().max(1) as f32;
        frame.iter_mut().for_each(|x| *x -= mean);
        let energy: f32 = frame.iter().map(|x| x * x).sum();
        if energy <= MIN_RMS * MIN_RMS * frame.len() as f32 {
            return None;
        }
        self.autocorrelate();
        self.normalize(energy);
        self.pick_peak().filter(|pitch| pitch.hz <= self.max_hz)
    }

    /// Leaves the autocorrelation of `frame` in `time`, scaled by `fft_len`.
    fn autocorrelate(&mut self) {
        self.time[..self.len].copy_from_slice(&self.frame[..self.len]);
        self.time[self.len..].fill(0.0);
        let scratch = &mut self.scratch[..self.forward.get_scratch_len()];
        self.forward
            .process_with_scratch(&mut self.time, &mut self.freq, scratch)
            .expect("buffers match the plan");
        for bin in &mut self.freq {
            *bin = Complex32::new(bin.norm_sqr(), 0.0);
        }
        let scratch = &mut self.scratch[..self.inverse.get_scratch_len()];
        self.inverse
            .process_with_scratch(&mut self.freq, &mut self.time, scratch)
            .expect("buffers match the plan");
    }

    /// Longest delay to compare: the period of the lowest note, or what fits.
    fn lags(&self) -> usize {
        self.nsdf.len().min((self.len as f32 * MAX_LAG) as usize)
    }

    /// Divides by the energy of the overlapping parts: 1 is a perfect repeat.
    fn normalize(&mut self, energy: f32) {
        let scale = 2.0 / self.fft_len as f32;
        let mut norm = 2.0 * energy;
        for lag in 0..self.lags() {
            if lag > 0 {
                norm -= self.frame[lag - 1].powi(2) + self.frame[self.len - lag].powi(2);
            }
            self.nsdf[lag] = scale * self.time[lag] / norm.max(1e-12);
        }
    }

    fn pick_peak(&self) -> Option<Pitch> {
        let n = &self.nsdf[..self.lags()];
        let start = n.iter().position(|v| *v <= 0.0)?.max(1);
        let peaks = || {
            (start..n.len().saturating_sub(1))
                .filter(|&i| n[i] > 0.0 && n[i] >= n[i - 1] && n[i] > n[i + 1])
        };
        let best = peaks().map(|i| n[i]).fold(0.0, f32::max);
        let ratio = |i: usize| {
            if self.sample_rate / i as f32 > TREBLE_HZ {
                self.treble_ratio
            } else {
                PEAK_RATIO
            }
        };
        let i = peaks().find(|&i| n[i] >= ratio(i) * best)?;
        // Parabola through the peak, for precision below one sample.
        let (a, b, c) = (n[i - 1], n[i], n[i + 1]);
        let shift = 0.5 * (a - c) / (a - 2.0 * b + c);
        Some(Pitch {
            hz: self.sample_rate / (i as f32 + shift),
            clarity: (b - 0.25 * (a - c) * shift).clamp(0.0, 1.0),
        })
    }
}
