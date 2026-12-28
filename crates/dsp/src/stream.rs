//! Feeds the detectors with the small blocks that the audio thread delivers
//! and turns each pluck into one note.

use crate::attack::AttackDetector;
use crate::notes::{LOWEST, Muffler, NOTES, Network, NoteReader};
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

/// A bass starts its notes under this. The sounds of the app are over it.
const PLUCKS_UNDER_HZ: f32 = 2_500.0;
/// How sure the network has to be of a note: a lot at first, and less for a sound that
/// goes on. Until it is, nothing is said. In seconds after the pluck.
const SURE: f32 = 0.95;
/// Also enough at once when the sound repeats itself with that same note.
const SURE_LATER: f32 = 0.7;
/// And this, if in addition that note was already ringing.
const SURE_AGAIN: f32 = 0.2;
const SURE_FROM: f32 = 0.1;
const SURE_TO: f32 = 0.25;
/// Two attacks closer than this, in seconds, share what sounded before them.
const SAME_PLUCK: f32 = 0.1;
/// The network waits longer than `GIVE_UP` for a note that is this likely, in seconds.
const LIKELY: f32 = 0.3;
const GIVE_UP_LATE: f32 = 0.65;
/// A note confirmed with less than this may be a mistake. The network goes on until it is
/// this sure, because nobody is corrected before.
pub const CERTAIN: f32 = 0.9;
/// A finger bends the string when it plucks. After this, in seconds, the pitch is the one
/// that was played.
const SETTLED: f32 = 0.2;
/// Two notes next to each other that sound closer than this ratio (15 cents) are one.
const SAME_SOUND: f32 = 1.008_7;
/// Half a semitone over the last note of the network, C#5.
const ABOVE_NETWORK_HZ: f32 = 570.6;
/// It never learned from later than this.
const LATEST: f32 = 0.6;
/// What came before weighs this much in each new answer.
const MEMORY: f32 = 0.5;

/// Reads the notes of a bass.
struct Reader {
    muffler: Muffler,
    sound: NoteReader,
    network: Network,
    range: std::ops::RangeInclusive<usize>,
    answer: [f32; NOTES],
    /// The same, with the answers of the moments before.
    sure: [f32; NOTES],
    /// Where the pluck is, in its own samples.
    from: usize,
}

impl Reader {
    fn new(sample_rate: f32, min_hz: f32, max_hz: f32) -> Self {
        let place = |hz: f32| 69.0 + 12.0 * (hz / 440.0).log2() - LOWEST as f32;
        let low = place(min_hz).round().max(0.0) as usize;
        let high = (place(max_hz).round() as usize).min(NOTES - 1);
        Self {
            muffler: Muffler::new(sample_rate, PLUCKS_UNDER_HZ),
            sound: NoteReader::new(sample_rate),
            network: Network::new(),
            range: low..=high,
            answer: [0.0; NOTES],
            sure: [0.0; NOTES],
            from: 0,
        }
    }

    /// The likeliest note, its frequency and how sure it is.
    fn read(&mut self, since: f32) -> Option<(f32, f32)> {
        if !self.sound.look(self.from) {
            return None;
        }
        self.network
            .answer(&self.sound, self.range.clone(), since, &mut self.answer);
        for (sure, now) in self.sure.iter_mut().zip(&self.answer) {
            *sure += (1.0 - MEMORY) * (now - *sure);
        }
        let best = (0..NOTES).max_by(|&a, &b| self.shared(a).total_cmp(&self.shared(b)))?;
        Some((self.sound.tuned(best), self.shared(best)))
    }

    /// How sure a note is. With a bass out of tune, one that falls between two is as likely
    /// to be each of them: when both sound at the same frequency, they are one.
    fn shared(&self, note: usize) -> f32 {
        let hz = self.sound.tuned(note);
        let is_same = |other: usize| {
            let there = self.sound.tuned(other);
            there < hz * SAME_SOUND && hz < there * SAME_SOUND
        };
        let below = note.checked_sub(1).filter(|&other| is_same(other));
        let above = Some(note + 1).filter(|&other| other < NOTES && is_same(other));
        let others = [below, above].into_iter().flatten();
        self.sure[note] + others.map(|other| self.sure[other]).sum::<f32>()
    }
}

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

impl Pending {
    /// A muted string of a bass is hit louder than what rings. A finger that stops a string
    /// is not.
    fn is_hit(&self, is_bass: bool) -> bool {
        !is_bass || self.peak > CLEARLY_LOUDER * self.before
    }
}

pub struct Stream {
    settings: Settings,
    sample_rate: f32,
    attacks: AttackDetector,
    detector: PitchDetector,
    reader: Option<Reader>,
    input: [f32; BLOCK],
    ring: Vec<f32>,
    /// Loudest sample of the last block, of what the gate is compared with.
    level: f32,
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
    /// Attack of the latest note, while it is not certain.
    doubtful: Option<u64>,
    certain: Option<f32>,
    too_soon: u64,
    /// Pitch of the last confirmed note, which may still be ringing.
    ringing: Option<f32>,
    /// Sample where that note started.
    last: u64,
}

impl Stream {
    /// The range and the kind come from the configured instrument. The network reads the
    /// notes of a bass, whatever its tuning.
    pub fn new(sample_rate: f32, min_hz: f32, max_hz: f32, is_bass: bool) -> Self {
        let detector = PitchDetector::new(sample_rate, min_hz, max_hz, is_bass);
        let mut stream = Self {
            settings: Settings::default(),
            sample_rate,
            attacks: AttackDetector::new(sample_rate, min_hz),
            input: [0.0; BLOCK],
            ring: vec![0.0; detector.window()],
            level: 0.0,
            time: 0,
            since_hop: 0,
            pluck_noise: (sample_rate * PLUCK_NOISE) as u64,
            give_up: (sample_rate * GIVE_UP) as u64,
            pending: None,
            pitch: None,
            note: None,
            attack: None,
            hit: None,
            doubtful: None,
            certain: None,
            too_soon: (sample_rate * TOO_SOON) as u64,
            ringing: None,
            last: 0,
            detector,
            reader: is_bass.then(|| Reader::new(sample_rate, min_hz, max_hz)),
        };
        if stream.reader.is_some() {
            stream.attacks.listen_to_swells();
        }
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
        self.certain = None;
        self.attack = None;
        let quiet = self.attacks.loudness(self.ringing);
        let mut heard = self.input;
        if let Some(reader) = &mut self.reader {
            heard
                .iter_mut()
                .for_each(|x| *x = reader.muffler.filter(*x));
        }
        self.level = heard.iter().fold(0.0, |max: f32, x| x.abs().max(max));
        if let Some(offset) = self.attacks.push(&heard, &self.input) {
            let last = self.pending.take();
            // The first of two quick attacks is part of the same pluck.
            let before = last.as_ref().map_or(quiet, |p| p.before.min(quiet));
            // What sounded before the first of two quick attacks is what was old.
            let is_same = last
                .as_ref()
                .is_some_and(|p| ((self.time - p.attack) as f32) < SAME_PLUCK * self.sample_rate);
            let is_bass = self.reader.is_some();
            self.hit = last
                .filter(|p| p.is_hit(is_bass) && self.time - p.attack > self.too_soon)
                .map(|p| p.attack);
            self.attacks.set_note(None);
            if let Some(reader) = &mut self.reader {
                let at = reader.sound.time()
                    + (offset as f32 * reader.sound.rate() / self.sample_rate) as usize;
                if !is_same {
                    reader.sound.remember(at);
                }
                reader.from = at + (PLUCK_NOISE * reader.sound.rate()) as usize;
                reader.sure.fill(0.0);
            }
            self.doubtful = None;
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
            pending.peak = pending.peak.max(self.level);
        }
        if let Some(reader) = &mut self.reader {
            self.input.iter().for_each(|x| reader.sound.push(*x));
        }
        let pos = (self.time % self.ring.len() as u64) as usize;
        self.ring[pos..pos + BLOCK].copy_from_slice(&heard);
        self.time += BLOCK as u64;
        self.since_hop += BLOCK;
        // The network works between two estimates, to spread the work.
        if self.reader.is_some() && self.since_hop == HOP / 2 {
            self.confirm();
        }
        if self.since_hop < HOP {
            return false;
        }
        self.since_hop = 0;
        self.analyze();
        if self.reader.is_none() {
            self.confirm();
        }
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
    }

    /// Keeps listening to a note that was confirmed before being certain of it.
    fn settle(&mut self) {
        let (Some(attack), Some(reader)) = (self.doubtful, &mut self.reader) else {
            return;
        };
        let since = (self.time - attack) as f32 / self.sample_rate;
        let read = reader.read(since);
        self.certain = read
            .filter(|(_, sure)| since >= SETTLED && *sure >= CERTAIN)
            .map(|(hz, _)| hz);
        if let Some(hz) = self.certain {
            // This is what rings, whatever it seemed at first.
            self.ringing = Some(hz);
            self.attacks.set_note(Some(hz));
        }
        if self.certain.is_some() || since > LATEST {
            self.doubtful = None;
        }
    }

    fn confirm(&mut self) {
        let Some(pending) = &mut self.pending else {
            return self.settle();
        };
        let since = (self.time - pending.attack) as f32 / self.sample_rate;
        let read = (self.reader.as_mut()).map(|reader| reader.read(since.min(LATEST)));
        let is_likely = read.flatten().is_some_and(|(_, sure)| sure > LIKELY);
        let relaxed = ((since - RELAX_FROM) / (RELAX_TO - RELAX_FROM)).clamp(0.0, 1.0);
        let strict = self.settings.min_clarity;
        let min_clarity = strict + relaxed * (RELAXED.min(strict) - strict);
        let pitch = match read {
            None => self.pitch.filter(|p| p.clarity >= min_clarity),
            Some(read) => {
                let calm = ((since - SURE_FROM) / (SURE_TO - SURE_FROM)).clamp(0.0, 1.0);
                let enough = SURE + calm * (SURE_LATER - SURE);
                let clear = self.pitch.filter(|p| p.clarity >= strict);
                // Only a piccolo bass goes over what the network knows.
                let higher = clear.filter(|p| p.hz > ABOVE_NETWORK_HZ);
                let known = read.filter(|(hz, sure)| {
                    let is_clear = clear.is_some_and(|p| same_note(p.hz, *hz));
                    let was_there = self.ringing.is_some_and(|before| same_note(before, *hz));
                    *sure
                        >= match (is_clear, was_there) {
                            (false, _) => enough,
                            (true, false) => SURE_LATER,
                            (true, true) => SURE_AGAIN,
                        }
                });
                higher.or(known.map(|(hz, clarity)| Pitch { hz, clarity }))
            }
        };
        match pitch {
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
                        self.doubtful = (clarity < CERTAIN).then_some(pending.attack);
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
            && !(is_likely && since < GIVE_UP_LATE)
        {
            self.hit = p.is_hit(self.reader.is_some()).then_some(p.attack);
            self.pending = None;
        }
    }

    /// The sound since the latest pluck, to train the network with it.
    pub fn sound(&mut self) -> Option<&NoteReader> {
        let reader = self.reader.as_mut()?;
        reader.sound.look(reader.from).then_some(&reader.sound)
    }

    /// Last estimate, for the tuner.
    pub fn pitch(&self) -> Option<Pitch> {
        self.pitch
    }

    /// Note confirmed by the last block, if any.
    pub fn note(&self) -> Option<Note> {
        self.note
    }

    /// Pitch of the latest note once there is no doubt left, if it came with some. It may
    /// not be the one that it seemed.
    pub fn certain(&self) -> Option<f32> {
        self.certain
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

    /// Loudest sample of the last block, to choose the gate and to notice when the player
    /// stops. The sounds of the app are not in it when it is a bass.
    pub fn level(&self) -> f32 {
        self.level
    }

    /// Samples received so far.
    pub fn time(&self) -> u64 {
        self.time
    }
}
