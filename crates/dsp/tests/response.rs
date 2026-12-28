//! How long the detector takes to settle on a new note (ADR 0004).

use bassup_dsp::{BLOCK, Stream};
use bassup_dsp_cli::synth::{Pluck, RATE, Source, hz_to_midi, midi_to_hz, noise, pluck};

/// Equal estimates in a row that count as settled.
const STABLE: u32 = 3;
const START: usize = 48 * 300;

/// Milliseconds from the attack to the third right estimate in a row.
fn settle_ms(from: Option<i32>, to: i32, source: Source, low: i32, high: i32) -> f32 {
    let note = |midi: i32| {
        let hz = midi_to_hz(midi as f32);
        pluck(
            Pluck {
                hz,
                source,
                position: 0.21,
                snr_db: 40.0,
            },
            0.3,
        )
    };
    let mut hiss = noise(1);
    let mut sound: Vec<f32> = (0..START).map(|_| 0.0005 * hiss()).collect();
    if let Some(from) = from {
        sound = note(from);
        sound.truncate(START);
        // The finger mutes the previous note 10 ms before the attack.
        let fade = START - 480;
        for (i, x) in sound[fade..].iter_mut().enumerate() {
            *x *= 1.0 - i as f32 / 480.0;
        }
    }
    sound.extend(note(to));

    let mut stream = Stream::new(
        RATE,
        midi_to_hz(low as f32 - 1.0),
        midi_to_hz(high as f32 + 1.0),
        true,
    );
    let mut run = 0;
    for (i, block) in sound.as_chunks::<BLOCK>().0.iter().enumerate() {
        stream.input().copy_from_slice(block);
        if !stream.push() {
            continue;
        }
        let end = (i + 1) * BLOCK;
        let right = stream
            .pitch()
            .is_some_and(|p| hz_to_midi(p.hz).round() as i32 == to);
        run = if right && end > START { run + 1 } else { 0 };
        if run == STABLE {
            return (end - START) as f32 / RATE * 1000.0;
        }
    }
    f32::INFINITY
}

fn p95(low: i32, high: i32, previous: impl Fn(i32) -> Option<i32>) -> f32 {
    let mut times: Vec<f32> = (low..=high)
        .flat_map(|to| [Source::Direct, Source::SmallMic].map(|source| (to, source)))
        .map(|(to, source)| settle_ms(previous(to), to, source, low, high))
        .collect();
    times.sort_by(f32::total_cmp);
    println!(
        "{low}..{high}: p50 {:.0} ms, p95 {:.0} ms, max {:.0} ms",
        times[times.len() / 2],
        times[times.len() * 95 / 100],
        times[times.len() - 1]
    );
    times[times.len() * 95 / 100]
}

/// From silence, from the next fret and from a jump of a fifth.
fn check(low: i32, high: i32) {
    let jump = |by: i32| move |to: i32| Some(if to + by > high { to - by } else { to + by });
    let worst = p95(low, high, |_| None)
        .max(p95(low, high, jump(1)))
        .max(p95(low, high, jump(7)));
    assert!(worst <= 80.0, "{worst} ms");
}

#[test]
fn standard_tuning() {
    check(28, 63);
}

#[test]
fn c_tuning() {
    check(24, 59);
}

#[test]
fn c_tuning_with_low_string_dropped() {
    check(22, 59);
}
