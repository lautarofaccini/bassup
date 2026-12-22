//! Finds plucks: moments when the sound gets louder than it was during a
//! whole period of the note. Comparing with a whole period keeps the shape of a
//! low wave from looking like many plucks.
//!
//! It listens to several bands. The high ones fade quickly, so they show a
//! soft pluck over a note that is still ringing.

use crate::BLOCK;

const BANDS: usize = 7;
const LOWEST_BAND_HZ: f32 = 100.0;
/// How much louder than before a band has to get.
const RISE: f32 = 1.55;
/// Bands that have to rise together: noise rises in one at a time.
const RISING_BANDS: usize = 2;
/// A second pluck cannot come before this, in seconds. A sixteenth note at
/// 200 bpm lasts 75 ms.
const MIN_GAP: f32 = 0.06;

/// Band-pass filter one octave wide.
#[derive(Clone, Copy, Default)]
struct Band {
    b0: f32,
    a1: f32,
    a2: f32,
    s1: f32,
    s2: f32,
}

impl Band {
    fn new(sample_rate: f32, hz: f32) -> Self {
        let (sin, cos) = (std::f32::consts::TAU * hz / sample_rate).sin_cos();
        let alpha = sin / (2.0 * std::f32::consts::SQRT_2);
        let a0 = 1.0 + alpha;
        Self {
            b0: alpha / a0,
            a1: -2.0 * cos / a0,
            a2: (1.0 - alpha) / a0,
            s1: 0.0,
            s2: 0.0,
        }
    }

    fn filter(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.s1;
        self.s1 = self.s2 - self.a1 * y;
        self.s2 = -self.b0 * x - self.a2 * y;
        y
    }
}

pub struct AttackDetector {
    gate: f32,
    bands: [Band; BANDS],
    /// Loudest sample of each band in the latest blocks.
    history: Vec<[f32; BANDS]>,
    pos: usize,
    /// Blocks of `history` that cover a period of the note that is sounding.
    compared: usize,
    sample_rate: f32,
    min_gap: usize,
    since: usize,
}

impl AttackDetector {
    pub fn new(sample_rate: f32, min_hz: f32) -> Self {
        let blocks = (sample_rate / min_hz / BLOCK as f32).ceil() as usize + 1;
        let min_gap = (sample_rate * MIN_GAP) as usize;
        Self {
            gate: 0.0,
            bands: std::array::from_fn(|i| {
                Band::new(sample_rate, LOWEST_BAND_HZ * (1 << i) as f32)
            }),
            history: vec![[0.0; BANDS]; blocks],
            pos: 0,
            compared: blocks,
            sample_rate,
            min_gap,
            since: min_gap,
        }
    }

    /// Quieter sounds are ignored. Comes from the measured background noise.
    pub fn set_gate(&mut self, gate: f32) {
        self.gate = gate;
    }

    /// The shorter the period, the easier to notice the next pluck. `None`
    /// goes back to the lowest note.
    pub fn set_note(&mut self, hz: Option<f32>) {
        self.compared = hz.map_or(self.history.len(), |hz| {
            let blocks = (self.sample_rate / hz / BLOCK as f32).ceil() as usize + 1;
            blocks.min(self.history.len())
        });
    }

    /// Returns where in the block a pluck starts.
    pub fn push(&mut self, block: &[f32; BLOCK]) -> Option<usize> {
        let mut limits = [0.0f32; BANDS];
        let len = self.history.len();
        for ago in 1..=self.compared {
            let peaks = self.history[(self.pos + len - ago) % len];
            for (limit, peak) in limits.iter_mut().zip(peaks) {
                *limit = limit.max(RISE * peak);
            }
        }
        let mut now = [0.0f32; BANDS];
        let mut loudest = 0.0f32;
        let mut start = None;
        for (i, &x) in block.iter().enumerate() {
            loudest = loudest.max(x.abs());
            for (peak, band) in now.iter_mut().zip(&mut self.bands) {
                *peak = peak.max(band.filter(x).abs());
            }
            if start.is_none() && loudest > self.gate {
                let rising = now.iter().zip(&limits).filter(|(now, limit)| now > limit);
                start = (rising.count() >= RISING_BANDS).then_some(i);
            }
        }
        self.history[self.pos] = now;
        self.pos = (self.pos + 1) % self.history.len();
        self.since = self.since.saturating_add(BLOCK);
        let start = start.filter(|_| self.since >= self.min_gap)?;
        self.since = 0;
        Some(start)
    }
}
