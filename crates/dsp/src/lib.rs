//! Pitch and onset detection, shared by the browser (WASM) and native tools.

mod attack;
mod ffi;
mod pitch;
mod stream;

pub use pitch::{Pitch, PitchDetector};
pub use stream::{BLOCK, HOP, Note, Settings, Stream};
