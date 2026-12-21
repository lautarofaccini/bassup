//! Reads 48 kHz mono f32le samples from a file; prints "hz clarity rms" per hop.
use spike_dsp::{BLOCK, Dsp};
use std::io::Write;

fn main() {
    let path = std::env::args().nth(1).expect("usage: spike-dsp-cli <file.f32>");
    let bytes = std::fs::read(path).expect("readable file");
    let samples: Vec<f32> = bytes
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
        .collect();
    let mut dsp = Dsp::new(48_000.0);
    let mut out = std::io::BufWriter::new(std::io::stdout());
    for block in samples.chunks_exact(BLOCK) {
        dsp.input().copy_from_slice(block);
        if dsp.push() {
            writeln!(out, "{} {} {}", dsp.hz, dsp.clarity, dsp.rms).expect("stdout");
        }
    }
}
