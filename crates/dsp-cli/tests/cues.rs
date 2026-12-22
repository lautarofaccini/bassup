//! The microphone also hears the sounds of the app.

use bassup_dsp::{BLOCK, Settings, Stream};
use bassup_dsp_cli::phrase::{Phrase, Touch, play};
use bassup_dsp_cli::synth::{RATE, Source, hz_to_midi, midi_to_hz};
use std::f32::consts::{PI, TAU};

/// Same as `CUES` in apps/web/src/cues.ts: the notes last this long, one after
/// the other, and fade in and out.
const TONE: f32 = 0.07;
/// What starts while a cue sounds, or this long after it, is ignored.
const TAIL: f32 = 0.06;
const RIGHT: [f32; 2] = [1568.0, 2093.0];
const WRONG: [f32; 2] = [1319.0, 1109.0];

fn cue(tones: [f32; 2], level: f32) -> Vec<f32> {
    let length = (TONE * RATE) as usize;
    tones
        .iter()
        .flat_map(|hz| {
            (0..length).map(move |i| {
                let fade = (PI * i as f32 / length as f32).sin();
                level * fade * (TAU * hz * i as f32 / RATE).sin()
            })
        })
        .collect()
}

/// Notes heard, with a cue some time after each pluck. The second list leaves
/// out what started during a cue.
fn hear(
    melody: &[i32],
    source: Source,
    touch: Touch,
    after: f32,
    level: f32,
) -> (Vec<i32>, Vec<i32>) {
    let phrase = Phrase {
        source,
        touch,
        snr_db: 30.0,
        gap: 0.6,
        softer: false,
    };
    let (mut sound, played) = play(melody, &phrase);
    for (i, each) in played.iter().enumerate() {
        let at = each.at.unwrap() as usize + (after * RATE) as usize;
        for (j, x) in cue(if i % 2 == 0 { RIGHT } else { WRONG }, level)
            .iter()
            .enumerate()
        {
            if let Some(sample) = sound.get_mut(at + j) {
                *sample += x;
            }
        }
    }
    let mut stream = Stream::new(RATE, midi_to_hz(21.0), midi_to_hz(64.0));
    stream.configure(Settings {
        gate: 0.02,
        ..Settings::default()
    });
    let (mut all, mut kept) = (Vec::new(), Vec::new());
    for block in sound.as_chunks::<BLOCK>().0 {
        stream.input().copy_from_slice(block);
        stream.push();
        if let Some(note) = stream.note() {
            let midi = hz_to_midi(note.hz).round() as i32;
            all.push(midi);
            let during_cue = played.iter().any(|each| {
                let start = each.at.unwrap() as f32 / RATE + after;
                let attack = note.attack as f32 / RATE;
                attack > start - 0.005 && attack < start + 2.0 * TONE + TAIL
            });
            if !during_cue {
                kept.push(midi);
            }
        }
    }
    (all, kept)
}

#[test]
fn ignoring_what_starts_during_a_cue_is_enough() {
    let melody: Vec<i32> = (0..18).map(|i| 24 + (i * 7) % 36).collect();
    let mut confused = 0;
    for source in [Source::Direct, Source::SmallMic, Source::TinyMic] {
        for touch in [Touch::Muted, Touch::Ringing] {
            // A pluck peaks around 0.3.
            for level in [0.05, 0.15, 0.3] {
                for after in [0.12, 0.2, 0.35] {
                    let (all, kept) = hear(&melody, source, touch, after, level);
                    confused += (all != melody) as u32;
                    assert_eq!(kept, melody, "{source:?} {touch:?} {level} {after}");
                }
            }
        }
    }
    // Otherwise there would be no need to ignore anything.
    assert!(confused > 40, "{confused} of 54");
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
