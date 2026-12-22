//! One note per pluck: repeated notes, silence, noise and timing.

mod synth;

use bassup_dsp::{BLOCK, Stream};
use synth::{Pluck, RATE, Source, hz_to_midi, midi_to_hz, noise, pluck};

const SOURCES: [Source; 4] = [
    Source::Direct,
    Source::SmallMic,
    Source::TinyMic,
    Source::NoFundamental,
];

struct Played {
    at: usize,
    midi: i32,
}

/// How the string gets from one note to the next.
#[derive(Clone, Copy, Debug)]
enum Touch {
    /// A finger rests on the string 30 ms before the next pluck.
    Muted,
    /// It rings until the next pluck, which lasts 3 ms.
    Ringing,
}

struct Phrase {
    source: Source,
    touch: Touch,
    snr_db: f32,
    gap: f32,
    softer: bool,
}

/// Half a second of silence, then one pluck every `gap` seconds.
fn play(midis: &[i32], p: &Phrase) -> (Vec<f32>, Vec<Played>) {
    let step = (p.gap * RATE) as usize;
    let start = RATE as usize / 2;
    let mut hiss = noise(midis.len() as u32 + midis[0] as u32);
    let level = 0.1 * 3f32.sqrt() * 10f32.powf(-p.snr_db / 20.0);
    let mut out: Vec<f32> = (0..start + midis.len() * step + start)
        .map(|_| level * hiss())
        .collect();
    let mut played = Vec::new();
    for (i, &midi) in midis.iter().enumerate() {
        // Not aligned with the blocks, like a real pluck.
        let at = start + i * step + (i * 37) % BLOCK;
        let (fade, early) = match p.touch {
            Touch::Muted => (480, 1440),
            Touch::Ringing => (144, 0),
        };
        let position = [0.09, 0.21, 0.37][i % 3];
        let hz = midi_to_hz(midi as f32);
        let sound = pluck(
            Pluck {
                hz,
                source: p.source,
                position,
                snr_db: 100.0,
            },
            p.gap + 0.01,
        );
        let gain = if p.softer && i % 2 == 1 { 0.5 } else { 1.0 };
        let end = step - early;
        for (j, x) in sound.iter().take(end + fade).enumerate() {
            let fading = 1.0 - j.saturating_sub(end) as f32 / fade as f32;
            out[at + j] += gain * fading * x;
        }
        played.push(Played { at, midi });
    }
    (out, played)
}

#[derive(Default, Debug)]
struct Score {
    played: usize,
    right: usize,
    octave: usize,
    wrong: usize,
    missed: usize,
    extra: usize,
    confirm_ms: Vec<f32>,
    attack_error_ms: Vec<f32>,
}

fn listen(sound: &[f32], low: i32, high: i32) -> Vec<(u64, f32, u64)> {
    let mut stream = Stream::new(
        RATE,
        midi_to_hz(low as f32 - 1.0),
        midi_to_hz(high as f32 + 1.0),
    );
    let mut notes = Vec::new();
    for block in sound.as_chunks::<BLOCK>().0 {
        stream.input().copy_from_slice(block);
        stream.push();
        if let Some(note) = stream.note() {
            notes.push((note.attack, note.hz, stream.time()));
        }
    }
    notes
}

fn judge(score: &mut Score, played: &[Played], heard: &[(u64, f32, u64)]) {
    let mut used = 0;
    for (i, note) in played.iter().enumerate() {
        score.played += 1;
        let from = note.at.saturating_sub(480) as u64;
        let to = played
            .get(i + 1)
            .map_or(u64::MAX, |next| next.at as u64 - 480);
        let mut found = heard
            .iter()
            .filter(|(attack, ..)| (from..to).contains(attack));
        let Some((attack, hz, confirmed)) = found.next() else {
            score.missed += 1;
            continue;
        };
        used += 1;
        match hz_to_midi(*hz).round() as i32 - note.midi {
            0 => score.right += 1,
            off if off % 12 == 0 => score.octave += 1,
            _ => score.wrong += 1,
        }
        let ms = |samples: f32| samples / RATE * 1000.0;
        score
            .confirm_ms
            .push(ms(*confirmed as f32 - note.at as f32));
        score
            .attack_error_ms
            .push(ms((*attack as f32 - note.at as f32).abs()));
    }
    score.extra += heard.len() - used;
}

fn p95(values: &mut [f32]) -> f32 {
    values.sort_by(f32::total_cmp);
    values.get(values.len() * 95 / 100).copied().unwrap_or(0.0)
}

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
                        judge(&mut score, &played, &listen(&sound, low, high));
                    }
                    (source, score)
                })
            })
            .map(|thread| thread.join().unwrap())
    });
    let mut worst = 0.0f32;
    for (source, mut s) in scores {
        let (confirm, attack) = (p95(&mut s.confirm_ms), p95(&mut s.attack_error_ms));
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
    assert_eq!(listen(&sound, 22, 59), []);
    // Mains hum below the gate, as calibration leaves it.
    let hum = |i: usize| 0.004 * (std::f32::consts::TAU * 50.0 * i as f32 / RATE).sin();
    let sound: Vec<f32> = (0..RATE as usize * 60).map(hum).collect();
    assert_eq!(listen(&sound, 22, 59), []);
}
