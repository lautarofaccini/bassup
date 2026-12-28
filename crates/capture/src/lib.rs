//! Low latency input for the desktop app: the same detector as the browser,
//! fed directly by the operating system.

mod engine;
#[cfg(windows)]
mod windows;

pub use engine::{Engine, Event, Shared};
#[cfg(windows)]
pub use windows::{Capture, devices, open};

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    /// Range of the configured instrument.
    pub min_hz: f32,
    pub max_hz: f32,
    pub is_bass: bool,
    /// Empty for the system default.
    pub device_id: String,
    /// Keeps up to this many seconds of sound in memory. 0 records nothing.
    pub record_seconds: u32,
    /// Keeps the latest sound instead of the first.
    #[serde(default)]
    pub loops: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub device_id: String,
    pub sample_rate: u32,
    pub channels: u16,
    /// Without the voice effects of the system, which damage the bass.
    pub raw: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct Device {
    pub id: String,
    pub name: String,
}

/// Same names as the errors of `getUserMedia`, so the interface has one list.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub enum OpenError {
    NotAllowedError,
    NotFoundError,
    NotReadableError,
    UnsupportedFormat,
}
