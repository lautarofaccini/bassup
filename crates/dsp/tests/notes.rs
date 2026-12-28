//! One note per pluck: repeated notes, silence, noise and timing.

use bassup_dsp::Settings;
use bassup_dsp_cli::phrase::{Phrase, Touch, play};
use bassup_dsp_cli::score::{Score, listen, listen_with, p95};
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
                    // Over the noise, as the calibration leaves it.
                    let noise = 0.1 * 3f32.sqrt() * 10f32.powf(-p.snr_db / 20.0);
                    let settings = Settings {
                        gate: Settings::default().gate.max(1.5 * noise),
                        ..Settings::default()
                    };
                    for midi in low..=high {
                        let (sound, played) = play(&melody(midi), &Phrase { source, ..*p });
                        let heard = listen_with(settings, &sound, RATE, low, high, 440.0);
                        score.judge(&played, &heard, RATE);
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
        // A real pluck starts out confused: deciding sooner gets it wrong (ADR 0009).
        assert!(confirm <= 115.0, "{confirm} ms to confirm");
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
                // Synthetic strings have most of their pluck over what a bass listens to
                // (ADR 0044). In real recordings this makes no difference.
                let limit = match touch {
                    Touch::Muted if snr_db > 30.0 => 0.0,
                    Touch::Muted => 1.5,
                    Touch::Ringing => 10.0,
                };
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
            Touch::Ringing => 30.0,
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

/// Browsers skip sound now and then. The cut clicks, but nobody played. Before
/// telling clicks from plucks, more than 90 % of the cuts became a note.
#[test]
fn skipped_sound_is_rarely_a_note() {
    // Samples that are lost and samples of silence in their place.
    const CUTS: [(usize, usize); 6] = [
        (128, 0),
        (480, 0),
        (2048, 0),
        (0, 128),
        (0, 480),
        (480, 480),
    ];
    let count = |source: Source| {
        let mut invented = [0; CUTS.len()];
        for midi in [22, 28, 33, 38, 43, 52] {
            let (sound, _) = play(
                &[midi],
                &Phrase {
                    source,
                    gap: 1.0,
                    ..PHRASE
                },
            );
            for (invented, (lost, silence)) in invented.iter_mut().zip(CUTS) {
                for i in 0..10 {
                    let at = 28_800 + i * 3_011;
                    let mut cut = sound[..at].to_vec();
                    cut.resize(at + silence, 0.0);
                    cut.extend(&sound[at + lost..]);
                    *invented += (listen(&cut, RATE, 22, 59, 440.0).len() != 1) as u32;
                }
            }
        }
        invented
    };
    let counts = std::thread::scope(|scope| {
        SOURCES
            .map(|source| scope.spawn(move || count(source)))
            .map(|thread| thread.join().unwrap())
    });
    for (i, cut) in CUTS.iter().enumerate() {
        let invented: u32 = counts.iter().map(|count| count[i]).sum();
        println!("{cut:?}: {invented} of 240");
        assert!(invented <= 24, "{cut:?}: {invented} of 240");
    }
}
