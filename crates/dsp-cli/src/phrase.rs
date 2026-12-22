//! Synthetic phrases: several plucks on one string.

use crate::score::Played;
use crate::synth::{Pluck, RATE, Source, midi_to_hz, noise, pluck};
use bassup_dsp::BLOCK;

/// How the string gets from one note to the next.
#[derive(Clone, Copy, Debug)]
pub enum Touch {
    /// A finger rests on the string 30 ms before the next pluck.
    Muted,
    /// It rings until the next pluck, which lasts 3 ms.
    Ringing,
}

#[derive(Clone, Copy, Debug)]
pub struct Phrase {
    pub source: Source,
    pub touch: Touch,
    pub snr_db: f32,
    /// Seconds between plucks.
    pub gap: f32,
    /// Every other note has half the volume.
    pub softer: bool,
}

/// Half a second of silence, then one pluck every `gap` seconds.
pub fn play(midis: &[i32], p: &Phrase) -> (Vec<f32>, Vec<Played>) {
    let step = (p.gap * RATE) as usize;
    let start = RATE as usize / 2;
    let mut hiss = noise(midis.len() as u32 + midis[0] as u32);
    let level = 0.1 * 3f32.sqrt() * 10f32.powf(-p.snr_db / 20.0);
    let mut out: Vec<f32> = (0..start + midis.len() * step + start)
        .map(|_| level * hiss())
        .collect();
    let mut played = Vec::new();
    for (i, &midi) in midis.iter().enumerate() {
        // Not aligned with the blocks, like a real pluck.
        let at = start + i * step + (i * 37) % BLOCK;
        let (fade, early) = match p.touch {
            Touch::Muted => (480, 1440),
            Touch::Ringing => (144, 0),
        };
        let position = [0.09, 0.21, 0.37][i % 3];
        let hz = midi_to_hz(midi as f32);
        let sound = pluck(
            Pluck {
                hz,
                source: p.source,
                position,
                snr_db: 100.0,
            },
            p.gap + 0.01,
        );
        let gain = if p.softer && i % 2 == 1 { 0.5 } else { 1.0 };
        let end = step - early;
        for (j, x) in sound.iter().take(end + fade).enumerate() {
            let fading = 1.0 - j.saturating_sub(end) as f32 / fade as f32;
            out[at + j] += gain * fading * x;
        }
        played.push(Played {
            at: Some(at as u64),
            midi,
        });
    }
    (out, played)
}
