//! Compares the notes that were heard with the ones that were played.

use crate::synth::{hz_to_midi, midi_to_hz};
use bassup_dsp::{BLOCK, CERTAIN, Settings, Stream};

#[derive(Clone, Copy, Debug)]
pub struct Played {
    /// Sample of the pluck. `None` when the recording does not say.
    pub at: Option<u64>,
    pub midi: i32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Heard {
    pub attack: u64,
    pub midi: f32,
    pub clarity: f32,
    pub confirmed: u64,
    /// When there was no doubt left, if ever, and about what.
    pub certain: Option<(u64, f32)>,
}

/// The tools know the range of an instrument and not what it is: from this open string up,
/// it is a guitar.
const GUITAR_FROM: i32 = 33;

/// Runs the detector for an instrument that goes from `low` to `high`.
pub fn listen(sound: &[f32], rate: f32, low: i32, high: i32, a4_hz: f32) -> Vec<Heard> {
    listen_with(Settings::default(), sound, rate, low, high, a4_hz)
}

pub fn listen_with(
    settings: Settings,
    sound: &[f32],
    rate: f32,
    low: i32,
    high: i32,
    a4_hz: f32,
) -> Vec<Heard> {
    listen_all(settings, sound, rate, low, high, a4_hz).0
}

/// The notes, and the sample of every pluck, whatever it turned out to be.
pub fn listen_all(
    settings: Settings,
    sound: &[f32],
    rate: f32,
    low: i32,
    high: i32,
    a4_hz: f32,
) -> (Vec<Heard>, Vec<u64>) {
    let tuned = a4_hz / 440.0;
    let hz = |midi: i32| tuned * midi_to_hz(midi as f32);
    let mut stream = Stream::new(rate, hz(low - 1), hz(high + 1), low < GUITAR_FROM);
    stream.configure(settings);
    let (mut heard, mut attacks) = (Vec::<Heard>::new(), Vec::new());
    for block in sound.as_chunks::<BLOCK>().0 {
        stream.input().copy_from_slice(block);
        stream.push();
        attacks.extend(stream.attack());
        if let (Some(hz), Some(last)) = (stream.certain(), heard.last_mut()) {
            last.certain = Some((stream.time(), hz_to_midi(hz / tuned)));
        }
        if let Some(note) = stream.note() {
            heard.push(Heard {
                attack: note.attack,
                midi: hz_to_midi(note.hz / tuned),
                clarity: note.clarity,
                confirmed: stream.time(),
                certain: (note.clarity >= CERTAIN)
                    .then_some((stream.time(), hz_to_midi(note.hz / tuned))),
            });
        }
    }
    (heard, attacks)
}

#[derive(Default, Debug)]
pub struct Score {
    pub played: usize,
    pub right: usize,
    pub octave: usize,
    pub wrong: usize,
    pub missed: usize,
    pub extra: usize,
    pub confirm_ms: Vec<f32>,
    pub attack_ms: Vec<f32>,
}

impl Score {
    /// Each played note takes the first one heard between it and the next.
    /// Only a single note can come without the moment of its pluck.
    pub fn judge(&mut self, played: &[Played], heard: &[Heard], rate: f32) {
        let early = (rate * 0.01) as u64;
        let ms = |samples: f32| samples / rate * 1000.0;
        let mut used = 0;
        for (i, note) in played.iter().enumerate() {
            self.played += 1;
            let from = note.at.map_or(0, |at| at.saturating_sub(early));
            let next = played.get(i + 1).and_then(|next| next.at);
            let to = next.map_or(u64::MAX, |at| at.saturating_sub(early));
            let Some(found) = heard.iter().find(|h| (from..to).contains(&h.attack)) else {
                self.missed += 1;
                continue;
            };
            used += 1;
            match found.midi.round() as i32 - note.midi {
                0 => self.right += 1,
                off if off % 12 == 0 => self.octave += 1,
                _ => self.wrong += 1,
            }
            if let Some(at) = note.at {
                self.confirm_ms.push(ms(found.confirmed as f32 - at as f32));
                self.attack_ms.push(ms(found.attack.abs_diff(at) as f32));
            }
        }
        self.extra += heard.len() - used;
    }

    pub fn add(&mut self, mut other: Score) {
        self.played += other.played;
        self.right += other.right;
        self.octave += other.octave;
        self.wrong += other.wrong;
        self.missed += other.missed;
        self.extra += other.extra;
        self.confirm_ms.append(&mut other.confirm_ms);
        self.attack_ms.append(&mut other.attack_ms);
    }
}

pub fn p95(values: &[f32]) -> Option<f32> {
    let mut sorted = values.to_vec();
    sorted.sort_by(f32::total_cmp);
    sorted.get(sorted.len() * 95 / 100).copied()
}
