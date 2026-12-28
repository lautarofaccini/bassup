//! Pitch and onset detection, shared by the browser (WASM) and native tools.

pub mod attack;
mod ffi;
pub mod notes;
mod pitch;
mod stream;

pub use pitch::{Pitch, PitchDetector};
pub use stream::{BLOCK, CERTAIN, HOP, Note, Settings, Stream};
