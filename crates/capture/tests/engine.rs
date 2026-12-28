use std::sync::Arc;

use bassup_capture::{Engine, Event, Shared};
use bassup_dsp::CERTAIN;
use bassup_dsp_cli::phrase::{Phrase, Touch, play};
use bassup_dsp_cli::synth::{RATE, Source, hz_to_midi, midi_to_hz};

#[test]
fn notes_levels_and_recording() {
    let phrase = Phrase {
        source: Source::Direct,
        touch: Touch::Muted,
        snr_db: 40.0,
        gap: 0.5,
        softer: false,
    };
    let melody = [28, 33, 38, 43];
    let (sound, played) = play(&melody, &phrase);
    let shared = Arc::new(Shared::new(1000, false));
    let (low, high) = (midi_to_hz(27.0), midi_to_hz(64.0));
    let mut engine = Engine::new(RATE, low, high, shared.clone()).unwrap();
    for _ in 0..19 {
        engine.delayed(10.4);
    }
    engine.delayed(90.0);
    engine.lost_sound();
    let mut events = Vec::new();
    // A pause leaves these out of the recording, not out of the detector.
    shared.set_recording(false);
    for (i, &sample) in sound.iter().enumerate() {
        if i == 100 {
            shared.set_recording(true);
        }
        engine.push(sample, |event| events.push(event));
    }
    let mut heard = Vec::new();
    let mut sounding = 0;
    let mut attacks = 0;
    let mut certain = 0;
    let mut doubtful = None;
    for event in &events {
        match *event {
            Event::Note {
                attack,
                confirmed,
                hz,
                level,
                clarity,
            } => {
                certain += (clarity >= CERTAIN) as usize;
                doubtful = (clarity < CERTAIN).then_some(hz);
                assert!(confirmed > attack && confirmed < attack + 0.12);
                assert!(level > 0.05);
                heard.push((attack, hz_to_midi(hz).round() as i32));
            }
            Event::Level {
                gaps,
                latency_ms,
                hz,
                clarity,
                ..
            } => {
                assert_eq!((gaps, latency_ms), (1, 10));
                sounding += (hz > 0.0 && clarity > 0.9) as u32;
            }
            Event::Attack { .. } => attacks += 1,
            Event::Certain { hz } => {
                let before = doubtful.take().expect("a note that was in doubt");
                assert!((hz_to_midi(hz) - hz_to_midi(before)).abs() < 0.3);
                certain += 1;
            }
            Event::Lost => panic!("lost"),
        }
    }
    assert_eq!(heard.iter().map(|h| h.1).collect::<Vec<_>>(), melody);
    assert_eq!(played.len(), heard.len());
    assert_eq!(certain, heard.len());
    assert!(sounding > 20);
    assert!(attacks >= heard.len());
    // It keeps what fits.
    assert_eq!(shared.recording(), &sound[100..1100]);
}

#[test]
fn nothing_passes_a_high_gate() {
    let shared = Arc::new(Shared::new(0, false));
    shared.set_gate(0.9);
    let mut engine = Engine::new(RATE, 40.0, 400.0, shared).unwrap();
    for i in 0..48_000 {
        let on = if i > 24_000 { 0.5 } else { 0.0 };
        let sample = on * (i as f32 / RATE * 100.0 * std::f32::consts::TAU).sin();
        engine.push(sample, |event| {
            assert!(!matches!(event, Event::Note { .. }))
        });
    }
    assert!(Engine::new(RATE, 400.0, 40.0, Arc::new(Shared::new(0, false))).is_none());
}

#[test]
fn a_loop_keeps_the_latest_sound() {
    let shared = Arc::new(Shared::new(1000, true));
    let mut engine = Engine::new(RATE, 40.0, 400.0, shared.clone()).unwrap();
    for i in 0..1500 {
        engine.push(i as f32, |_| {});
    }
    let expected: Vec<f32> = (1200..1300).map(|i| i as f32).collect();
    assert_eq!(shared.sound(1200, 1300), expected);
    assert!(shared.sound(400, 700).is_empty());
    assert!(shared.sound(1400, 1501).is_empty());
}
