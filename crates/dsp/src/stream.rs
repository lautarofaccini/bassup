//! Feeds the detectors with the small blocks that the audio thread delivers
//! and turns each pluck into one note.

use crate::attack::AttackDetector;
use crate::{Pitch, PitchDetector};

/// Samples per block in an AudioWorklet.
pub const BLOCK: usize = 128;
/// Samples between two estimates.
pub const HOP: usize = 256;
/// The noise of the pluck itself, left out of the analysis, in seconds.
const PLUCK_NOISE: f32 = 0.004;
/// A pluck without a clear note by then was a knock or a muted string.
const GIVE_UP: f32 = 0.4;
/// With another pluck this soon, in seconds, nobody knows what the first one was.
const TOO_SOON: f32 = 0.1;
/// Two estimates closer than this ratio are the same note (50 cents).
const SAME_NOTE: f32 = 1.029_302_2;

/// A string that is let go, or that rings on in its harmonics, rises in some
/// bands and changes its pitch, but the sound does not get louder. Measured in
/// real recordings: at most 1.14 times, and a pluck at least 1.38.
const LOUDER: f32 = 1.2;
/// Up to here it only counts if it does not fade at once.
const CLEARLY_LOUDER: f32 = 1.5;
const FADED: f32 = 0.5;
/// The pitch of a string that rings on moves more than this ratio (0.12
/// semitones). At the same pitch it may be a soft pluck, but only right after
/// another one, in seconds: later the string sounds too low to hide it.
const SAME_PITCH: f32 = 1.007;
const QUICK: f32 = 0.2;
/// How much louder the same note has to stay. A click of the metronome over a
/// string that rings is over by then.
const STAYS_LOUDER: f32 = 1.1;

/// Poor microphones never sound that clear. From `RELAX_FROM` to `RELAX_TO`
/// seconds after the pluck, the clarity needed goes down to `RELAXED`.
const RELAX_FROM: f32 = 0.085;
const RELAX_TO: f32 = 0.11;
const RELAXED: f32 = 0.7;

#[derive(Clone, Copy, Debug)]
pub struct Settings {
    /// Level that a pluck has to pass, from 0 to 1.
    pub gate: f32,
    /// Clarity that an estimate needs to count at first, from 0 to 1. A real
    /// pluck starts out confused and often looks like another note.
    pub min_clarity: f32,
    /// Equal estimates in a row that confirm a note.
    pub stable: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            gate: 0.005,
            min_clarity: 0.95,
            stable: 2,
        }
    }
}

fn same_note(a: f32, b: f32) -> bool {
    a < b * SAME_NOTE && b < a * SAME_NOTE
}

/// A confirmed note: exactly one per pluck.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Note {
    /// Sample where the pluck started, counted from the start of the stream.
    /// Timing is judged with this, never with the moment of confirmation.
    pub attack: u64,
    pub hz: f32,
    pub clarity: f32,
}

struct Pending {
    attack: u64,
    hz: f32,
    run: u32,
    /// Loudest sample just before the pluck, and since then.
    before: f32,
    peak: f32,
}

pub struct Stream {
    settings: Settings,
    sample_rate: f32,
    attacks: AttackDetector,
    detector: PitchDetector,
    input: [f32; BLOCK],
    ring: Vec<f32>,
    /// Samples received so far.
    time: u64,
    since_hop: usize,
    pluck_noise: u64,
    give_up: u64,
    pending: Option<Pending>,
    pitch: Option<Pitch>,
    note: Option<Note>,
    /// Where the last block had a pluck, whatever it turns out to be.
    attack: Option<u64>,
    /// Where a pluck without any note started.
    hit: Option<u64>,
    too_soon: u64,
    /// Pitch of the last confirmed note, which may still be ringing.
    ringing: Option<f32>,
    /// Sample where that note started.
    last: u64,
}

impl Stream {
    pub fn new(sample_rate: f32, min_hz: f32, max_hz: f32) -> Self {
        let detector = PitchDetector::new(sample_rate, min_hz, max_hz);
        let mut stream = Self {
            settings: Settings::default(),
            sample_rate,
            attacks: AttackDetector::new(sample_rate, min_hz),
            input: [0.0; BLOCK],
            ring: vec![0.0; detector.window()],
            time: 0,
            since_hop: 0,
            pluck_noise: (sample_rate * PLUCK_NOISE) as u64,
            give_up: (sample_rate * GIVE_UP) as u64,
            pending: None,
            pitch: None,
            note: None,
            attack: None,
            hit: None,
            too_soon: (sample_rate * TOO_SOON) as u64,
            ringing: None,
            last: 0,
            detector,
        };
        stream.configure(Settings::default());
        stream
    }

    pub fn configure(&mut self, settings: Settings) {
        self.attacks.set_gate(settings.gate);
        self.settings = settings;
    }

    /// Where to write the next block before calling `push`.
    pub fn input(&mut self) -> &mut [f32; BLOCK] {
        &mut self.input
    }

    /// Consumes the input block. Returns true when there is a new estimate.
    pub fn push(&mut self) -> bool {
        self.note = None;
        self.hit = None;
        self.attack = None;
        let quiet = self.attacks.loudness(self.ringing);
        let level = self.level();
        if let Some(offset) = self.attacks.push(&self.input) {
            let last = self.pending.take();
            // The first of two quick attacks is part of the same pluck.
            let before = last.as_ref().map_or(quiet, |p| p.before.min(quiet));
            self.hit = last
                .map(|p| p.attack)
                .filter(|attack| self.time - attack > self.too_soon);
            self.attacks.set_note(None);
            self.attack = Some(self.time + offset as u64);
            self.pending = Some(Pending {
                attack: self.time + offset as u64,
                hz: 0.0,
                run: 0,
                before,
                peak: 0.0,
            });
        }
        if let Some(pending) = &mut self.pending {
            pending.peak = pending.peak.max(level);
        }
        let pos = (self.time % self.ring.len() as u64) as usize;
        self.ring[pos..pos + BLOCK].copy_from_slice(&self.input);
        self.time += BLOCK as u64;
        self.since_hop += BLOCK;
        if self.since_hop < HOP {
            return false;
        }
        self.since_hop = 0;
        self.analyze();
        true
    }

    fn analyze(&mut self) {
        // After a pluck only its own sound counts, not the previous note.
        let len = match &self.pending {
            Some(p) => self.time.saturating_sub(p.attack + self.pluck_noise),
            None => self.ring.len() as u64,
        };
        let len = len.min(self.ring.len() as u64) as usize;
        let end = (self.time % self.ring.len() as u64) as usize;
        self.pitch = if len <= end {
            self.detector.detect(&self.ring[end - len..end], &[])
        } else {
            let older = &self.ring[self.ring.len() - (len - end)..];
            self.detector.detect(older, &self.ring[..end])
        };
        self.confirm();
    }

    fn confirm(&mut self) {
        let Some(pending) = &mut self.pending else {
            return;
        };
        let since = (self.time - pending.attack) as f32 / self.sample_rate;
        let relaxed = ((since - RELAX_FROM) / (RELAX_TO - RELAX_FROM)).clamp(0.0, 1.0);
        let strict = self.settings.min_clarity;
        let min_clarity = strict + relaxed * (RELAXED.min(strict) - strict);
        match self.pitch.filter(|p| p.clarity >= min_clarity) {
            Some(pitch) => {
                pending.run = if same_note(pitch.hz, pending.hz) {
                    pending.run + 1
                } else {
                    1
                };
                pending.hz = pitch.hz;
                if pending.run >= self.settings.stable {
                    let (hz, clarity) = (pitch.hz, pitch.clarity);
                    self.attacks.set_note(Some(hz));
                    let lasting = self.attacks.loudness(Some(hz));
                    let faded = lasting < FADED * pending.before;
                    let is_quick = ((pending.attack - self.last) as f32) < QUICK * self.sample_rate;
                    let goes_on = self.ringing.is_some_and(|before| {
                        !is_quick || hz > before * SAME_PITCH || before > hz * SAME_PITCH
                    });
                    let rise = if faded { CLEARLY_LOUDER } else { LOUDER };
                    let was_over = !is_quick
                        && self.ringing.is_some_and(|before| same_note(hz, before))
                        && lasting < STAYS_LOUDER * pending.before;
                    if was_over || goes_on && pending.peak < rise * pending.before {
                        self.pending = None;
                        return;
                    }
                    // Skipped sound clicks like a pluck, but the note goes on.
                    let ringing = self.ringing.is_some_and(|before| same_note(hz, before));
                    if !ringing || !self.attacks.was_click(hz) {
                        self.note = Some(Note {
                            attack: pending.attack,
                            hz,
                            clarity,
                        });
                    }
                    self.ringing = Some(hz);
                    self.last = pending.attack;
                    self.pending = None;
                }
            }
            None => pending.run = 0,
        }
        if let Some(p) = &self.pending
            && self.time - p.attack > self.give_up
        {
            self.hit = Some(p.attack);
            self.pending = None;
        }
    }

    /// Last estimate, for the tuner.
    pub fn pitch(&self) -> Option<Pitch> {
        self.pitch
    }

    /// Note confirmed by the last block, if any.
    pub fn note(&self) -> Option<Note> {
        self.note
    }

    /// Sample where a pluck started that never had a note: a muted string or a
    /// knock. It is known a moment later.
    pub fn hit(&self) -> Option<u64> {
        self.hit
    }

    /// Sample where the last block had a pluck, known at once. Many strings
    /// together have no single note, but they do start.
    pub fn attack(&self) -> Option<u64> {
        self.attack
    }

    /// Loudest sample of the last block, to notice when the player stops.
    pub fn level(&self) -> f32 {
        self.input.iter().fold(0.0, |max, x| x.abs().max(max))
    }

    /// Samples received so far.
    pub fn time(&self) -> u64 {
        self.time
    }
}
