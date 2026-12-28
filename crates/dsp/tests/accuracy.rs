//! Spike 4 of ADR 0001, kept as a regression test.

use bassup_dsp::{BLOCK, Stream};
use bassup_dsp_cli::synth::{Pluck, RATE, Source, hz_to_midi, midi_to_hz, pluck};

const SOURCES: [Source; 4] = [
    Source::Direct,
    Source::SmallMic,
    Source::TinyMic,
    Source::NoFundamental,
];

#[derive(Clone, Copy, Default, Debug)]
struct Score {
    frames: u32,
    right: u32,
    octave: u32,
    missing: u32,
}

impl Score {
    fn add(&mut self, other: Score) {
        self.frames += other.frames;
        self.right += other.right;
        self.octave += other.octave;
        self.missing += other.missing;
    }
    fn percent(&self, count: u32) -> f32 {
        100.0 * count as f32 / self.frames as f32
    }
}

/// Counts every estimate once the window is full of the note.
fn score(p: Pluck, midi: i32, stream: &mut Stream, window: usize) -> Score {
    let mut score = Score::default();
    for (i, block) in pluck(p, 0.35).as_chunks::<BLOCK>().0.iter().enumerate() {
        stream.input().copy_from_slice(block);
        if !stream.push() || (i + 1) * BLOCK < window {
            continue;
        }
        score.frames += 1;
        match stream
            .pitch()
            .map(|pitch| hz_to_midi(pitch.hz).round() as i32 - midi)
        {
            Some(0) => score.right += 1,
            Some(off) if off % 12 == 0 => score.octave += 1,
            Some(_) => {}
            None => score.missing += 1,
        }
    }
    score
}

/// Every note between two open strings and frets, slightly out of tune too.
fn check(low: i32, high: i32) {
    let (min, max) = (midi_to_hz(low as f32 - 1.0), midi_to_hz(high as f32 + 1.0));
    let window = bassup_dsp::PitchDetector::new(RATE, min, max, true).window();
    let totals = std::thread::scope(|scope| {
        SOURCES
            .map(|source| {
                scope.spawn(move || {
                    let mut total = Score::default();
                    for midi in low..=high {
                        let mut note = Score::default();
                        for cents in [-30.0, 0.0, 30.0] {
                            for position in [0.09, 0.21, 0.37] {
                                for snr_db in [20.0, 40.0] {
                                    let hz = midi_to_hz(midi as f32 + cents / 100.0);
                                    let p = Pluck {
                                        hz,
                                        source,
                                        position,
                                        snr_db,
                                    };
                                    let mut stream = Stream::new(RATE, min, max, true);
                                    note.add(score(p, midi, &mut stream, window));
                                }
                            }
                        }
                        if note.right < note.frames {
                            println!("{source:?} midi {midi}: {note:?}");
                        }
                        total.add(note);
                    }
                    (source, total)
                })
            })
            .map(|thread| thread.join().unwrap())
    });
    for (source, total) in totals {
        println!(
            "{source:?}: window {window}, {} frames, right {:.3} %, octave {:.3} %, missing {:.3} %",
            total.frames,
            total.percent(total.right),
            total.percent(total.octave),
            total.percent(total.missing),
        );
    }
    for (source, total) in totals {
        assert!(total.percent(total.right) >= 99.5, "{source:?} {total:?}");
        assert!(total.percent(total.octave) <= 0.2, "{source:?} {total:?}");
    }
}

#[test]
fn six_strings_down_to_b_flat_0() {
    check(22, 72);
}

#[test]
fn four_strings_in_standard_tuning() {
    check(28, 63);
}
