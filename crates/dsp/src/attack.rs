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
const RISE: f32 = 1.5;
/// Bands that have to rise together: noise rises in one at a time.
const RISING_BANDS: usize = 2;
/// How much louder the whole sound of a bass gets with a pluck, even if only its lowest
/// part rises.
const SWELL: f32 = 1.4;
/// A soft pluck takes longer than a block to grow, so it is compared with the sound from
/// before this, in seconds. Measured in recordings: from 3 to 8 ms works the same.
const GROWING: f32 = 0.006;
/// How much louder a band has to stay for a click to count as a pluck.
const LASTING_RISE: f32 = 1.15;
/// How much sharper than what follows it a click bends the wave.
const CLICK: f32 = 2.0;
/// Blocks after the pluck to compare a click with, 10 ms at 48 kHz.
const AFTER_CLICK: usize = 4;
/// Longest digital silence taken as lost sound, in seconds.
const MAX_HOLE: f32 = 0.05;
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

/// Tells a click from a pluck. When the browser skips sound, the wave jumps in
/// one sample and then goes on as before; a pluck keeps bending it.
#[derive(Default)]
struct Bends {
    last: [f32; 2],
    /// How sharply the wave bends in this block, at most.
    now: f32,
    /// The same around the latest pluck, and in each of the next blocks.
    pluck: f32,
    after: [f32; AFTER_CLICK],
}

impl Bends {
    fn push(&mut self, x: f32) {
        self.now = self.now.max((x - 2.0 * self.last[0] + self.last[1]).abs());
        self.last = [x, self.last[0]];
    }

    fn click(&self) -> bool {
        // The second highest: sound that comes back clicks once more.
        let mut after = self.after;
        after.sort_unstable_by(f32::total_cmp);
        self.pluck > CLICK * after[AFTER_CLICK - 2]
    }
}

pub struct AttackDetector {
    sample_rate: f32,
    gate: f32,
    bands: [Band; BANDS],
    /// Loudest sample of each band in the latest blocks.
    history: Vec<[f32; BANDS]>,
    /// Loudest sample of the whole sound in the same blocks.
    loudness: Vec<f32>,
    pos: usize,
    /// Blocks of `history` that cover a period of the note that is sounding.
    compared: usize,
    /// Level of each band just before the latest pluck.
    before: [f32; BANDS],
    bends: Bends,
    /// Samples of digital silence in a row.
    hole: usize,
    max_hole: usize,
    min_gap: usize,
    since: usize,
    /// Whether a rise of the whole sound is a pluck.
    swells: bool,
    /// Latest blocks that a rise is not compared with.
    growing: usize,
}

impl AttackDetector {
    pub fn new(sample_rate: f32, min_hz: f32) -> Self {
        let blocks = (sample_rate / min_hz / BLOCK as f32).ceil() as usize + 1;
        let min_gap = (sample_rate * MIN_GAP) as usize;
        Self {
            sample_rate,
            gate: 0.0,
            bands: std::array::from_fn(|i| {
                Band::new(sample_rate, LOWEST_BAND_HZ * (1 << i) as f32)
            }),
            history: vec![[0.0; BANDS]; blocks],
            loudness: vec![0.0; blocks],
            pos: 0,
            compared: blocks,
            before: [0.0; BANDS],
            bends: Bends::default(),
            hole: 0,
            max_hole: (sample_rate * MAX_HOLE) as usize,
            min_gap,
            since: min_gap,
            swells: false,
            growing: (sample_rate * GROWING) as usize / BLOCK,
        }
    }

    /// For a sound without anything high.
    pub fn listen_to_swells(&mut self) {
        self.swells = true;
    }

    /// Quieter sounds are ignored. Comes from the measured background noise.
    pub fn set_gate(&mut self, gate: f32) {
        self.gate = gate;
    }

    /// The shorter the period, the easier to notice the next pluck. `None`
    /// goes back to the lowest note.
    pub fn set_note(&mut self, hz: Option<f32>) {
        self.compared = hz.map_or(self.history.len(), |hz| self.blocks_of(hz));
    }

    /// Whether the latest pluck was only a click over a note of this pitch.
    pub fn was_click(&self, hz: f32) -> bool {
        let now = self.latest(self.blocks_of(hz));
        let louder = |(now, before): (&f32, &f32)| *now > LASTING_RISE * before;
        self.bends.click() && !now.iter().zip(&self.before).any(louder)
    }

    /// Returns where in the block a pluck starts. `raw` is the same sound before any
    /// filter, which softens clicks and fills the holes of lost sound.
    pub fn push(&mut self, block: &[f32; BLOCK], raw: &[f32; BLOCK]) -> Option<usize> {
        let before = self.latest(self.compared);
        let bend_before = std::mem::take(&mut self.bends.now);
        let mut now = [0.0f32; BANDS];
        let mut loudest = 0.0f32;
        let mut start = None;
        let swell = SWELL * self.loudest(self.growing, self.loudness.len());
        raw.iter().for_each(|x| self.bends.push(*x));
        for (i, &x) in block.iter().enumerate() {
            loudest = loudest.max(x.abs());
            for (peak, band) in now.iter_mut().zip(&mut self.bands) {
                *peak = peak.max(band.filter(x).abs());
            }
            if start.is_none() && loudest > self.gate {
                let rising = now.iter().zip(&before);
                let rising = rising.filter(|(now, before)| **now > RISE * **before);
                let is_swell = self.swells && loudest > swell;
                start = (is_swell || rising.count() >= RISING_BANDS).then_some(i);
            }
        }
        // A short hole is lost sound: remember the level from before it.
        let is_lost = raw.iter().all(|x| *x == 0.0);
        self.hole = if is_lost { self.hole + BLOCK } else { 0 };
        if self.hole == 0 || self.hole > self.max_hole {
            self.history[self.pos] = now;
            self.loudness[self.pos] = loudest;
            self.pos = (self.pos + 1) % self.history.len();
        }
        self.since = self.since.saturating_add(BLOCK);
        let after = self.since / BLOCK;
        if (1..=AFTER_CLICK).contains(&after) {
            self.bends.after[after - 1] = self.bends.now;
        }
        let start = start.filter(|_| self.since >= self.min_gap)?;
        self.since = 0;
        self.before = before;
        self.bends.pluck = self.bends.now.max(bend_before);
        Some(start)
    }

    /// Loudest sample during the latest period of a note, or of the lowest one.
    pub fn loudness(&self, hz: Option<f32>) -> f32 {
        self.loudest(0, hz.map_or(self.loudness.len(), |hz| self.blocks_of(hz)))
    }

    /// Loudest sample of the last `blocks` blocks but the latest ones.
    fn loudest(&self, latest: usize, blocks: usize) -> f32 {
        let len = self.loudness.len();
        (latest + 1..=blocks).fold(0.0, |max, ago| {
            self.loudness[(self.pos + len - ago) % len].max(max)
        })
    }

    fn blocks_of(&self, hz: f32) -> usize {
        let blocks = (self.sample_rate / hz / BLOCK as f32).ceil() as usize + 1;
        blocks.min(self.history.len())
    }

    /// Loudest sample of each band in the last `blocks` blocks.
    fn latest(&self, blocks: usize) -> [f32; BANDS] {
        let len = self.history.len();
        let mut loudest = [0.0f32; BANDS];
        for ago in 1..=blocks {
            let peaks = self.history[(self.pos + len - ago) % len];
            for (loudest, peak) in loudest.iter_mut().zip(peaks) {
                *loudest = loudest.max(peak);
            }
        }
        loudest
    }
}
