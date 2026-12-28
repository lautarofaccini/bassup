//! What happens to each sample, without any operating system in between.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering::*};

use bassup_dsp::{BLOCK, Settings, Stream};
use serde::Serialize;

/// Blocks between two level reports: 43 ms at 48 kHz, like in the browser.
const REPORT_BLOCKS: u64 = 16;

/// Times are in seconds since the input was opened.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Note {
        attack: f64,
        confirmed: f64,
        hz: f32,
        clarity: f32,
        /// Loudest sample around the note, from 0 to 1.
        level: f32,
    },
    /// There is no doubt left about the latest note, which may not be what it seemed.
    Certain { hz: f32 },
    /// A pluck, before knowing its note. Many strings at once have none.
    Attack { attack: f64 },
    Level {
        time: f64,
        level: f32,
        /// Times that the system lost sound.
        gaps: u32,
        /// From the microphone to the detector, p95.
        latency_ms: u32,
        /// What sounds now, or 0.
        hz: f32,
        clarity: f32,
    },
    /// The device is gone. Nothing else will come.
    Lost,
}

/// Shared with the audio thread, which never waits for anybody.
pub struct Shared {
    gate: AtomicU32,
    samples: Box<[AtomicU32]>,
    recorded: AtomicUsize,
    loops: bool,
    is_recording: AtomicBool,
}

impl Shared {
    /// Reserves the whole recording up front.
    pub fn new(record_samples: usize, loops: bool) -> Self {
        Self {
            gate: AtomicU32::new(Settings::default().gate.to_bits()),
            samples: (0..record_samples).map(|_| AtomicU32::new(0)).collect(),
            recorded: AtomicUsize::new(0),
            loops,
            is_recording: AtomicBool::new(true),
        }
    }

    pub fn set_gate(&self, gate: f32) {
        self.gate.store(gate.to_bits(), Relaxed);
    }

    /// While it is off, the recording skips the sound.
    pub fn set_recording(&self, on: bool) {
        self.is_recording.store(on, Relaxed);
    }

    pub fn recording(&self) -> Vec<f32> {
        let recorded = &self.samples[..self.recorded.load(Acquire)];
        let sample = |x: &AtomicU32| f32::from_bits(x.load(Relaxed));
        recorded.iter().map(sample).collect()
    }

    /// What a loop has between two samples, counted since the input was opened.
    /// Empty when it is not there anymore, or yet.
    pub fn sound(&self, from: usize, to: usize) -> Vec<f32> {
        let len = self.samples.len();
        let end = self.recorded.load(Acquire);
        if !self.loops || from + len < end + BLOCK || to > end {
            return Vec::new();
        }
        let sample = |i: usize| f32::from_bits(self.samples[i % len].load(Relaxed));
        (from..to).map(sample).collect()
    }

    fn record(&self, sample: f32) {
        if !self.is_recording.load(Relaxed) {
            return;
        }
        let at = self.recorded.load(Relaxed);
        if self.loops && !self.samples.is_empty() {
            self.samples[at % self.samples.len()].store(sample.to_bits(), Relaxed);
            self.recorded.store(at + 1, Release);
        } else if let Some(place) = self.samples.get(at) {
            place.store(sample.to_bits(), Relaxed);
            self.recorded.store(at + 1, Release);
        }
    }
}

/// How often each delay happened, in milliseconds.
struct Delays([u32; 256]);

impl Delays {
    fn add(&mut self, ms: f64) {
        self.0[ms.clamp(0.0, 255.0) as usize] += 1;
    }

    fn p95(&self) -> u32 {
        let mut left = self.0.iter().sum::<u32>() / 20;
        for (ms, &times) in self.0.iter().enumerate().rev() {
            if times > left {
                return ms as u32;
            }
            left -= times;
        }
        0
    }
}

pub struct Engine {
    stream: Stream,
    shared: Arc<Shared>,
    rate: f64,
    gate: f32,
    filled: usize,
    blocks: u64,
    level: f32,
    previous_level: f32,
    gaps: u32,
    delays: Delays,
}

impl Engine {
    /// `None` when the range is not valid for that sample rate.
    pub fn new(
        rate: f32,
        min_hz: f32,
        max_hz: f32,
        is_bass: bool,
        shared: Arc<Shared>,
    ) -> Option<Self> {
        let valid = min_hz >= 10.0 && min_hz < max_hz && max_hz < rate / 4.0;
        valid.then(|| Self {
            stream: Stream::new(rate, min_hz, max_hz, is_bass),
            shared,
            rate: rate.into(),
            gate: f32::NAN,
            filled: 0,
            blocks: 0,
            level: 0.0,
            previous_level: 0.0,
            gaps: 0,
            delays: Delays([0; 256]),
        })
    }

    pub fn lost_sound(&mut self) {
        self.gaps += 1;
    }

    /// How old the oldest sample of a packet was when it arrived.
    pub fn delayed(&mut self, ms: f64) {
        self.delays.add(ms);
    }

    pub fn push(&mut self, sample: f32, mut send: impl FnMut(Event)) {
        self.shared.record(sample);
        self.stream.input()[self.filled] = sample;
        self.filled += 1;
        if self.filled < BLOCK {
            return;
        }
        self.filled = 0;
        self.blocks += 1;
        let gate = f32::from_bits(self.shared.gate.load(Relaxed));
        if gate != self.gate {
            self.gate = gate;
            self.stream.configure(Settings {
                gate,
                ..Settings::default()
            });
        }
        self.stream.push();
        self.level = self.level.max(self.stream.level());
        let time = self.stream.time() as f64 / self.rate;
        if let Some(attack) = self.stream.attack() {
            let attack = attack as f64 / self.rate;
            send(Event::Attack { attack });
        }
        if let Some(note) = self.stream.note() {
            send(Event::Note {
                attack: note.attack as f64 / self.rate,
                confirmed: time,
                hz: note.hz,
                clarity: note.clarity,
                level: self.level.max(self.previous_level),
            });
        }
        if let Some(hz) = self.stream.certain() {
            send(Event::Certain { hz });
        }
        if self.blocks.is_multiple_of(REPORT_BLOCKS) {
            let pitch = self.stream.pitch();
            send(Event::Level {
                time,
                level: self.level,
                gaps: self.gaps,
                latency_ms: self.delays.p95(),
                hz: pitch.map_or(0.0, |pitch| pitch.hz),
                clarity: pitch.map_or(0.0, |pitch| pitch.clarity),
            });
            self.previous_level = self.level;
            self.level = 0.0;
        }
    }
}
