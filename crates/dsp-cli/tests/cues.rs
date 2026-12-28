//! The microphone also hears the sounds of the app.

use bassup_dsp::{BLOCK, Settings, Stream};
use bassup_dsp_cli::phrase::{Phrase, Touch, play};
use bassup_dsp_cli::synth::{RATE, Source, hz_to_midi, midi_to_hz};
use std::f32::consts::{PI, TAU};

/// The clicks of apps/web/src/cues.ts, and the lowest thing in a shake.
const SOUNDS_HZ: [f32; 3] = [4699.0, 6272.0, 5000.0];
const LENGTH: f32 = 0.05;

fn hear(sound: &[f32]) -> Vec<i32> {
    let mut stream = Stream::new(RATE, midi_to_hz(21.0), midi_to_hz(64.0));
    stream.configure(Settings {
        gate: 0.02,
        ..Settings::default()
    });
    let mut heard = Vec::new();
    for block in sound.as_chunks::<BLOCK>().0 {
        stream.input().copy_from_slice(block);
        stream.push();
        heard.extend(stream.note().map(|note| hz_to_midi(note.hz).round() as i32));
    }
    heard
}

/// The speaker of a phone is next to its microphone: a sound of the app arrives louder
/// than the bass, whose plucks peak around 0.3.
#[test]
fn the_sounds_of_the_app_do_not_change_what_is_heard() {
    let melody: Vec<i32> = (0..18).map(|i| 28 + (i * 7) % 32).collect();
    for source in [Source::Direct, Source::SmallMic, Source::TinyMic] {
        for touch in [Touch::Muted, Touch::Ringing] {
            let phrase = Phrase {
                source,
                touch,
                snr_db: 30.0,
                gap: 0.6,
                softer: false,
            };
            let (clean, played) = play(&melody, &phrase);
            let without = hear(&clean);
            for level in [0.1, 0.3, 0.9] {
                for after in [-0.02, 0.0, 0.05, 0.12, 0.35] {
                    let mut sound = clean.clone();
                    for (i, each) in played.iter().enumerate() {
                        let at = (each.at.unwrap() as f32 + after * RATE) as usize;
                        let length = (LENGTH * RATE) as usize;
                        let hz = SOUNDS_HZ[i % SOUNDS_HZ.len()];
                        for (j, sample) in sound[at..at + length].iter_mut().enumerate() {
                            let fade = (PI * j as f32 / length as f32).sin();
                            *sample += level * fade * (TAU * hz * j as f32 / RATE).sin();
                        }
                    }
                    assert_eq!(
                        hear(&sound),
                        without,
                        "{source:?} {touch:?} {level} {after}"
                    );
                }
            }
        }
    }
}

/// The `soft` click of apps/web/src/cues.ts, over a note or close to it.
#[test]
fn a_soft_high_click_hardly_adds_notes() {
    let melody: Vec<i32> = (0..24).map(|i| 24 + (i * 7) % 36).collect();
    let (mut played, mut heard) = (0, 0);
    for source in [Source::Direct, Source::SmallMic] {
        for offset in [-0.12, -0.06, -0.03, 0.0, 0.03, 0.06, 0.12] {
            let phrase = Phrase {
                source,
                touch: Touch::Ringing,
                snr_db: 30.0,
                gap: 0.5,
                softer: false,
            };
            let (mut sound, notes) = play(&melody, &phrase);
            let length = (0.03 * RATE) as usize;
            for note in &notes {
                let at = (note.at.unwrap() as f32 + offset * RATE) as usize;
                for (i, sample) in sound[at..at + length].iter_mut().enumerate() {
                    let fade = (PI * i as f32 / length as f32).sin();
                    *sample += 0.03 * fade * (TAU * 8000.0 * i as f32 / RATE).sin();
                }
            }
            let mut stream = Stream::new(RATE, midi_to_hz(21.0), midi_to_hz(64.0));
            stream.configure(Settings {
                gate: 0.02,
                ..Settings::default()
            });
            for block in sound.as_chunks::<BLOCK>().0 {
                stream.input().copy_from_slice(block);
                stream.push();
                heard += stream.note().is_some() as i32;
            }
            played += notes.len() as i32;
        }
    }
    assert!((heard - played).abs() <= 3, "{heard} of {played}");
}
