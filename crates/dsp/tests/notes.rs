//! One note per pluck: repeated notes, silence, noise and timing.

use bassup_dsp_cli::phrase::{Phrase, Touch, play};
use bassup_dsp_cli::score::{Score, listen, p95};
use bassup_dsp_cli::synth::{RATE, Source, noise};

const SOURCES: [Source; 4] = [
    Source::Direct,
    Source::SmallMic,
    Source::TinyMic,
    Source::NoFundamental,
];

/// Plays the melody from every note, with every kind of source and touch.
/// Returns the worst share of notes that were not heard right, in percent.
fn check(
    name: &str,
    (low, high): (i32, i32),
    p: Phrase,
    melody: impl Fn(i32) -> Vec<i32> + Sync,
) -> f32 {
    let (melody, p) = (&melody, &p);
    let scores = std::thread::scope(|scope| {
        SOURCES
            .map(|source| {
                scope.spawn(move || {
                    let mut score = Score::default();
                    for midi in low..=high {
                        let (sound, played) = play(&melody(midi), &Phrase { source, ..*p });
                        score.judge(&played, &listen(&sound, RATE, low, high, 440.0), RATE);
                    }
                    (source, score)
                })
            })
            .map(|thread| thread.join().unwrap())
    });
    let mut worst = 0.0f32;
    for (source, s) in scores {
        let (confirm, attack) = (p95(&s.confirm_ms).unwrap(), p95(&s.attack_ms).unwrap());
        println!(
            "{name} {low}..{high} {source:?} {:?} {} dB: {} played, {} right, {} octave, {} wrong, {} missed, {} extra, confirm {confirm:.0} ms, attack {attack:.1} ms",
            p.touch, p.snr_db, s.played, s.right, s.octave, s.wrong, s.missed, s.extra,
        );
        assert!(confirm <= 80.0, "{confirm} ms to confirm");
        assert!(attack <= 5.0, "{attack} ms of error in the attack");
        assert!(s.octave * 500 <= s.played, "octave errors");
        assert!(s.extra * 200 <= s.played, "more notes than plucks");
        worst = worst.max(100.0 * (s.played - s.right) as f32 / s.played as f32);
    }
    worst
}

const E: (i32, i32) = (28, 63);
const C_DROP: (i32, i32) = (22, 59);
const PHRASE: Phrase = Phrase {
    source: Source::Direct,
    touch: Touch::Muted,
    snr_db: 40.0,
    gap: 0.15,
    softer: false,
};

#[test]
fn repeated_notes() {
    for range in [E, C_DROP] {
        for touch in [Touch::Muted, Touch::Ringing] {
            for snr_db in [40.0, 20.0] {
                let p = Phrase {
                    touch,
                    snr_db,
                    ..PHRASE
                };
                let failed = check("repeated", range, p, |midi| vec![midi; 8]);
                let limit = if snr_db > 30.0 { 0.0 } else { 1.5 };
                assert!(failed <= limit, "{failed} %");
            }
        }
    }
}

#[test]
fn repeated_notes_at_half_the_volume() {
    for touch in [Touch::Muted, Touch::Ringing] {
        let p = Phrase {
            touch,
            softer: true,
            ..PHRASE
        };
        let failed = check("softer", C_DROP, p, |midi| vec![midi; 8]);
        // Without muting the string this is the known weak spot (ADR 0006).
        let limit = match touch {
            Touch::Muted => 1.5,
            Touch::Ringing => 20.0,
        };
        assert!(failed <= limit, "{failed} %");
    }
}

#[test]
fn different_notes() {
    for touch in [Touch::Muted, Touch::Ringing] {
        for snr_db in [40.0, 20.0] {
            let p = Phrase {
                touch,
                snr_db,
                gap: 0.25,
                ..PHRASE
            };
            let failed = check("melody", C_DROP, p, |midi| {
                let turn = |by: i32| {
                    if midi + by > C_DROP.1 {
                        midi - by
                    } else {
                        midi + by
                    }
                };
                [0, 1, 7, 12, 0, 5, 2, 12].map(turn).to_vec()
            });
            assert!(failed <= 0.5, "{failed} %");
        }
    }
}

#[test]
fn long_notes_count_once() {
    for snr_db in [40.0, 20.0] {
        let p = Phrase {
            snr_db,
            gap: 3.0,
            ..PHRASE
        };
        let failed = check("long", C_DROP, p, |midi| vec![midi]);
        assert_eq!(failed, 0.0);
    }
}

#[test]
fn noise_and_hum_are_not_notes() {
    let mut hiss = noise(3);
    let sound: Vec<f32> = (0..RATE as usize * 60).map(|_| 0.05 * hiss()).collect();
    assert_eq!(listen(&sound, RATE, 22, 59, 440.0), []);
    // Mains hum below the gate, as calibration leaves it.
    let hum = |i: usize| 0.004 * (std::f32::consts::TAU * 50.0 * i as f32 / RATE).sin();
    let sound: Vec<f32> = (0..RATE as usize * 60).map(hum).collect();
    assert_eq!(listen(&sound, RATE, 22, 59, 440.0), []);
}
