//! Behavior outside of clean notes.

use bassup_dsp::{BLOCK, Pitch, PitchDetector, Stream};
use bassup_dsp_cli::synth::{Pluck, RATE, Source, midi_to_hz, noise, pluck};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

thread_local!(static ALLOCATIONS: Cell<u32> = const { Cell::new(0) });

struct Counting;

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.set(ALLOCATIONS.get() + 1);
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn detect(rate: f32, max_hz: f32, wave: impl FnMut(usize) -> f32) -> Option<Pitch> {
    let mut detector = PitchDetector::new(rate, 27.5, max_hz, true);
    let samples: Vec<f32> = (0..detector.window()).map(wave).collect();
    detector.detect(&samples, &[])
}

fn sine(rate: f32, hz: f32) -> impl Fn(usize) -> f32 {
    move |i| 0.1 * (std::f32::consts::TAU * hz * i as f32 / rate).sin()
}

#[test]
fn silence_has_no_pitch() {
    assert_eq!(detect(RATE, 500.0, |_| 0.0), None);
    assert_eq!(detect(RATE, 500.0, |_| 0.3), None, "constant offset");
}

#[test]
fn noise_is_not_clear() {
    let mut hiss = noise(7);
    let clarity = detect(RATE, 500.0, |_| 0.1 * hiss()).map_or(0.0, |p| p.clarity);
    assert!(clarity < 0.5, "{clarity}");
}

#[test]
fn notes_above_the_range_are_not_reported_lower() {
    assert_eq!(detect(RATE, 300.0, sine(RATE, 440.0)), None);
}

#[test]
fn an_offset_does_not_change_the_pitch() {
    let wave = sine(RATE, 110.0);
    let pitch = detect(RATE, 500.0, |i| 0.3 + wave(i)).unwrap();
    assert!(
        (pitch.hz - 110.0).abs() < 0.3 && pitch.clarity > 0.95,
        "{pitch:?}"
    );
}

#[test]
fn works_at_other_sample_rates() {
    for rate in [44_100.0, 96_000.0] {
        let pitch = detect(rate, 500.0, sine(rate, 41.2)).unwrap();
        assert!((pitch.hz - 41.2).abs() < 0.2, "{rate}: {pitch:?}");
    }
}

#[test]
fn the_window_follows_the_lowest_note() {
    let window = |hz| PitchDetector::new(RATE, hz, 500.0, true).window();
    assert_eq!(window(27.5), 4096);
    assert!(window(38.9) < 3000);
}

#[test]
fn audio_thread_does_not_allocate() {
    let p = Pluck {
        hz: 41.2,
        source: Source::Direct,
        position: 0.21,
        snr_db: 40.0,
    };
    let sound = pluck(p, 0.3);
    let mut stream = Stream::new(RATE, 38.9, 330.0, true);
    let before = ALLOCATIONS.get();
    assert!(before > 0, "the counter works");
    for block in sound.as_chunks::<BLOCK>().0 {
        stream.input().copy_from_slice(block);
        stream.push();
    }
    assert_eq!(ALLOCATIONS.get(), before);
    assert!(stream.pitch().is_some());
}

/// A string that a finger stops half a second after it was plucked.
fn stopped() -> Vec<f32> {
    let p = Pluck {
        hz: 55.0,
        source: Source::Direct,
        position: 0.15,
        snr_db: 60.0,
    };
    let mut sound = vec![0.0; RATE as usize / 2];
    sound.extend(&pluck(p, 1.0));
    let stop = RATE as usize;
    let rings = sound[stop - 2_000..stop]
        .iter()
        .fold(0.0f32, |max, x| max.max(x.abs()));
    let (mut hiss, mut thud) = (noise(3), 0.0);
    for (i, x) in sound[stop..].iter_mut().enumerate() {
        let fades = (-(i as f32) / (0.01 * RATE)).exp();
        thud += 0.12 * (hiss() - thud);
        *x = fades * (*x + 2.0 * rings * thud);
    }
    sound
}

/// Attacks, hits and notes.
fn count(sound: &[f32]) -> (u32, u32, u32) {
    let mut stream = Stream::new(RATE, 38.0, 400.0, true);
    let mut all = (0, 0, 0);
    for block in sound.as_chunks::<BLOCK>().0 {
        stream.input().copy_from_slice(block);
        stream.push();
        all.0 += stream.attack().is_some() as u32;
        all.1 += stream.hit().is_some() as u32;
        all.2 += stream.note().is_some() as u32;
    }
    all
}

#[test]
fn a_finger_that_stops_a_string_is_not_a_hit() {
    let mut sound = stopped();
    assert_eq!(count(&sound), (2, 0, 1));
    // The next note comes before it is known that nothing sounded.
    let next = Pluck {
        hz: 73.4,
        source: Source::Direct,
        position: 0.15,
        snr_db: 60.0,
    };
    let at = (1.2 * RATE) as usize;
    for (x, y) in sound[at..].iter_mut().zip(pluck(next, 0.3)) {
        *x += y;
    }
    assert_eq!(count(&sound), (3, 0, 2));
}

#[test]
fn a_muted_string_is_a_hit_and_a_note_is_not() {
    let mut hiss = noise(3);
    let hit = (0..(0.05 * RATE) as usize)
        .map(|i| 0.2 * (-(i as f32) / (0.008 * RATE)).exp() * hiss())
        .collect::<Vec<_>>();
    let note = pluck(
        Pluck {
            hz: 55.0,
            source: Source::Direct,
            position: 0.15,
            snr_db: 40.0,
        },
        1.0,
    );
    let mut sound = vec![0.0; RATE as usize / 2];
    sound.extend(&hit);
    sound.resize(RATE as usize, 0.0);
    sound.extend(&note);
    let mut stream = Stream::new(RATE, 38.0, 400.0, true);
    let (mut hits, mut notes) = (vec![], vec![]);
    for block in sound.as_chunks::<BLOCK>().0 {
        stream.input().copy_from_slice(block);
        stream.push();
        hits.extend(stream.hit());
        notes.extend(stream.note().map(|note| note.attack));
    }
    let near = |at: u64, seconds: f32| (at as f32 / RATE - seconds).abs() < 0.01;
    assert!(hits.len() == 1 && near(hits[0], 0.5), "{hits:?}");
    assert!(notes.len() == 1 && near(notes[0], 1.0), "{notes:?}");
}

/// The network ends at C#5 and the neck of a piccolo bass does not.
#[test]
fn a_piccolo_bass_is_heard_to_the_last_fret() {
    for midi in 64..=79 {
        let hz = midi_to_hz(midi as f32);
        let p = Pluck {
            hz,
            source: Source::Direct,
            position: 0.15,
            snr_db: 40.0,
        };
        let mut sound = vec![0.0; RATE as usize / 2];
        sound.extend(pluck(p, 0.6));
        let mut stream = Stream::new(RATE, midi_to_hz(39.0), midi_to_hz(80.0), true);
        let mut heard = vec![];
        for block in sound.as_chunks::<BLOCK>().0 {
            stream.input().copy_from_slice(block);
            stream.push();
            heard.extend(stream.note().map(|note| note.hz));
        }
        assert!(
            heard.len() == 1 && (heard[0] / hz - 1.0).abs() < 0.01,
            "{midi}: {heard:?}"
        );
    }
}
