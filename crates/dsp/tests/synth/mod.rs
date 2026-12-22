//! Plucked string synthesizer, deterministic. It is not a recording: real
//! accuracy is measured with fixtures.

#![allow(dead_code, reason = "each test file uses a part of it")]

use std::f32::consts::TAU;

pub const RATE: f32 = 48_000.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Source {
    /// Straight from the pickup.
    Direct,
    /// Microphone that loses the lows: 12 dB per octave below 150 Hz.
    SmallMic,
    /// The same, below 300 Hz.
    TinyMic,
    /// Without any fundamental.
    NoFundamental,
}

#[derive(Clone, Copy, Debug)]
pub struct Pluck {
    pub hz: f32,
    pub source: Source,
    /// Where the string is plucked, as a fraction of its length.
    pub position: f32,
    pub snr_db: f32,
}

pub fn midi_to_hz(midi: f32) -> f32 {
    440.0 * 2f32.powf((midi - 69.0) / 12.0)
}

pub fn hz_to_midi(hz: f32) -> f32 {
    69.0 + 12.0 * (hz / 440.0).log2()
}

pub fn noise(seed: u32) -> impl FnMut() -> f32 {
    let mut state = seed.wrapping_mul(2_654_435_769) | 1;
    move || {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        state as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

pub fn pluck(p: Pluck, seconds: f32) -> Vec<f32> {
    const STIFFNESS: f32 = 1e-4;
    let mut out = vec![0.0f32; (seconds * RATE) as usize];
    for k in 1..=40 {
        let n = k as f32;
        let hz = n * p.hz * (1.0 + STIFFNESS * n * n).sqrt();
        if hz > 6_000.0 {
            break;
        }
        let cut = |corner: f32| 1.0 / (1.0 + (corner / hz).powi(4)).sqrt();
        let response = match p.source {
            Source::Direct => 1.0,
            Source::SmallMic => cut(150.0),
            Source::TinyMic => cut(300.0),
            Source::NoFundamental => (k > 1) as u8 as f32,
        };
        let gain = response * (std::f32::consts::PI * n * p.position).sin() / n;
        let decay = (-(0.8 + 0.6 * n) / RATE).exp();
        let (sin, cos) = (TAU * hz / RATE).sin_cos();
        let (mut re, mut im) = (gain, 0.0);
        for sample in &mut out {
            *sample += im;
            (re, im) = (decay * (re * cos - im * sin), decay * (re * sin + im * cos));
        }
    }
    let rms = (out.iter().map(|x| x * x).sum::<f32>() / out.len() as f32).sqrt();
    let level = rms * 10f32.powf(-p.snr_db / 20.0) * 3f32.sqrt();
    let mut noise = noise(p.hz.to_bits() ^ p.position.to_bits());
    out.iter_mut()
        .for_each(|x| *x = 0.1 / rms * (*x + level * noise()));
    out
}
