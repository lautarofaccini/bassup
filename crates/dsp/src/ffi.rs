//! C interface for the AudioWorklet. `Stream` is opaque to the caller.

use crate::{Settings, Stream};

/// Returns null when the range is not valid for that sample rate.
#[unsafe(no_mangle)]
pub extern "C" fn bassup_new(
    sample_rate: f32,
    min_hz: f32,
    max_hz: f32,
    is_bass: u32,
) -> *mut Stream {
    let valid =
        sample_rate.is_finite() && min_hz >= 10.0 && min_hz < max_hz && max_hz < sample_rate / 4.0;
    if !valid {
        return std::ptr::null_mut();
    }
    Box::into_raw(Box::new(Stream::new(
        sample_rate,
        min_hz,
        max_hz,
        is_bass != 0,
    )))
}

/// # Safety
/// `stream` must come from `bassup_new` and not be used afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_free(stream: *mut Stream) {
    if !stream.is_null() {
        drop(unsafe { Box::from_raw(stream) });
    }
}

/// Address of the 128 samples to fill before each `bassup_push`.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_input(stream: *mut Stream) -> *mut f32 {
    unsafe { (*stream).input().as_mut_ptr() }
}

/// Returns 1 when there is a new estimate, plus 2 when a note was confirmed,
/// plus 4 when a pluck turned out to have no note, plus 8 when a pluck started,
/// plus 16 when there is no doubt left about the latest note.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_push(stream: *mut Stream) -> u32 {
    let stream = unsafe { &mut *stream };
    let estimate = stream.push() as u32;
    estimate
        + 2 * stream.note().is_some() as u32
        + 4 * stream.hit().is_some() as u32
        + 8 * stream.attack().is_some() as u32
        + 16 * stream.certain().is_some() as u32
}

/// Sample where the pluck without a note started, or -1.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_hit_attack(stream: *const Stream) -> f64 {
    unsafe { (*stream).hit() }.map_or(-1.0, |attack| attack as f64)
}

/// Sample where the last block had a pluck, or -1.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_attack(stream: *const Stream) -> f64 {
    unsafe { (*stream).attack() }.map_or(-1.0, |attack| attack as f64)
}

/// Pitch of the last estimate, or 0 when there is none.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_hz(stream: *const Stream) -> f32 {
    unsafe { (*stream).pitch() }.map_or(0.0, |pitch| pitch.hz)
}

/// Clarity of the last estimate, or 0 when there is none.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_clarity(stream: *const Stream) -> f32 {
    unsafe { (*stream).pitch() }.map_or(0.0, |pitch| pitch.clarity)
}

/// Loudest sample of the last block.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_level(stream: *const Stream) -> f32 {
    unsafe { (*stream).level() }
}

/// Sample where the confirmed note was plucked, or -1.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_note_attack(stream: *const Stream) -> f64 {
    unsafe { (*stream).note() }.map_or(-1.0, |note| note.attack as f64)
}

/// Pitch of the confirmed note, or 0.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_note_hz(stream: *const Stream) -> f32 {
    unsafe { (*stream).note() }.map_or(0.0, |note| note.hz)
}

/// Pitch of the latest note once there is no doubt left, or 0.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_certain_hz(stream: *const Stream) -> f32 {
    unsafe { (*stream).certain() }.unwrap_or(0.0)
}

/// Clarity of the confirmed note, or 0.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_note_clarity(stream: *const Stream) -> f32 {
    unsafe { (*stream).note() }.map_or(0.0, |note| note.clarity)
}

/// Changes what counts as a note. See `Settings`.
///
/// # Safety
/// `stream` must come from `bassup_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bassup_configure(
    stream: *mut Stream,
    gate: f32,
    min_clarity: f32,
    stable: u32,
) {
    unsafe {
        (*stream).configure(Settings {
            gate,
            min_clarity,
            stable,
        })
    }
}
