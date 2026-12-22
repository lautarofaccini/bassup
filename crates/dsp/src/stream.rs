//! Feeds the detector with the small blocks that the audio thread delivers.

use crate::{Pitch, PitchDetector};

/// Samples per block in an AudioWorklet.
pub const BLOCK: usize = 128;
/// Samples between two estimates.
pub const HOP: usize = 256;

pub struct Stream {
    detector: PitchDetector,
    input: [f32; BLOCK],
    ring: Vec<f32>,
    pos: usize,
    since_hop: usize,
    pitch: Option<Pitch>,
}

impl Stream {
    pub fn new(sample_rate: f32, min_hz: f32, max_hz: f32) -> Self {
        let detector = PitchDetector::new(sample_rate, min_hz, max_hz);
        Self {
            input: [0.0; BLOCK],
            ring: vec![0.0; detector.window()],
            pos: 0,
            since_hop: 0,
            pitch: None,
            detector,
        }
    }

    /// Where to write the next block before calling `push`.
    pub fn input(&mut self) -> &mut [f32; BLOCK] {
        &mut self.input
    }

    /// Consumes the input block. Returns true when there is a new estimate.
    pub fn push(&mut self) -> bool {
        self.ring[self.pos..self.pos + BLOCK].copy_from_slice(&self.input);
        self.pos = (self.pos + BLOCK) % self.ring.len();
        self.since_hop += BLOCK;
        if self.since_hop < HOP {
            return false;
        }
        self.since_hop = 0;
        let (newer, older) = self.ring.split_at(self.pos);
        self.pitch = self.detector.detect(older, newer);
        true
    }

    pub fn pitch(&self) -> Option<Pitch> {
        self.pitch
    }
}
