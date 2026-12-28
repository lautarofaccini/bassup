//! WASAPI in shared mode: other programs keep their sound.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::thread::{JoinHandle, spawn};

use wasapi::*;

use crate::{Device as DeviceInfo, Engine, Event, Info, OpenError, Options, Shared};

/// Without sound for this long, the device is gone.
const TIMEOUT_MS: u32 = 2000;
/// Events that fit while the interface is busy. A few seconds of them.
const QUEUE: usize = 256;

const E_ACCESSDENIED: u32 = 0x8007_0005;
const E_NOTFOUND: u32 = 0x8007_0490;

#[link(name = "kernel32")]
unsafe extern "system" {
    fn QueryPerformanceCounter(count: *mut i64) -> i32;
    fn QueryPerformanceFrequency(per_second: *mut i64) -> i32;
}

#[link(name = "avrt")]
unsafe extern "system" {
    fn AvSetMmThreadCharacteristicsW(task: *const u16, index: *mut u32) -> isize;
}

/// Clock that the packets are stamped with, in milliseconds.
fn clock_ms() -> f64 {
    let (mut count, mut per_second) = (0, 1);
    // SAFETY: both only write to the given address and cannot fail on Windows 10.
    unsafe {
        QueryPerformanceCounter(&mut count);
        QueryPerformanceFrequency(&mut per_second);
    }
    count as f64 * 1000.0 / per_second as f64
}

/// Asks Windows to run this thread before anything that is not audio.
fn prioritize() {
    let task: Vec<u16> = "Pro Audio\0".encode_utf16().collect();
    // SAFETY: `task` ends in zero and lives through the call. The thread gives
    // the priority back when it ends. If it fails, it runs like any other.
    unsafe { AvSetMmThreadCharacteristicsW(task.as_ptr(), &mut 0) };
}

fn reason(error: WasapiError) -> OpenError {
    let WasapiError::Windows(error) = error else {
        return OpenError::NotReadableError;
    };
    match error.code().0 as u32 {
        E_ACCESSDENIED => OpenError::NotAllowedError,
        E_NOTFOUND => OpenError::NotFoundError,
        _ => OpenError::NotReadableError,
    }
}

/// Runs in a thread of its own: Windows ties its audio objects to it.
pub fn devices() -> Vec<DeviceInfo> {
    let list = || -> Result<Vec<DeviceInfo>, WasapiError> {
        let _ = initialize_mta();
        let all = DeviceEnumerator::new()?.get_device_collection(Direction::Capture)?;
        let count = all.get_nbr_devices()?;
        let describe = |i| {
            let device = all.get_device_at_index(i).ok()?;
            Some(DeviceInfo {
                id: device.get_id().ok()?,
                name: device.get_friendlyname().ok()?,
            })
        };
        Ok((0..count).filter_map(describe).collect())
    };
    spawn(move || list().unwrap_or_default())
        .join()
        .unwrap_or_default()
}

/// Closes the input when dropped.
pub struct Capture {
    pub info: Info,
    shared: Arc<Shared>,
    stop: Arc<AtomicBool>,
    audio: Option<JoinHandle<()>>,
}

impl Capture {
    /// Quieter sounds are ignored from now on.
    pub fn set_gate(&self, gate: f32) {
        self.shared.set_gate(gate);
    }

    /// While it is off, the recording skips the sound.
    pub fn set_recording(&self, on: bool) {
        self.shared.set_recording(on);
    }

    pub fn recording(&self) -> Vec<f32> {
        self.shared.recording()
    }

    /// What sounded between two moments, in seconds since it was opened.
    pub fn sound(&self, from: f64, to: f64) -> Vec<f32> {
        let sample = |time: f64| (time * f64::from(self.info.sample_rate)).round() as usize;
        self.shared.sound(sample(from), sample(to))
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        self.stop.store(true, Relaxed);
        if let Some(audio) = self.audio.take() {
            let _ = audio.join();
        }
    }
}

/// Starts listening. `on_event` runs outside the audio thread, so it may block.
pub fn open(
    options: Options,
    mut on_event: impl FnMut(Event) + Send + 'static,
) -> Result<Capture, OpenError> {
    let stop = Arc::new(AtomicBool::new(false));
    let (events, received) = sync_channel(QUEUE);
    let (opened, result): (SyncSender<Result<_, OpenError>>, Receiver<_>) = sync_channel(1);
    let audio = spawn({
        let stop = stop.clone();
        move || match Input::open(&options) {
            Err(error) => drop(opened.send(Err(error))),
            Ok((input, info, shared)) => {
                let _ = opened.send(Ok((info, shared)));
                if input.run(&stop, &events).is_err() {
                    let _ = events.send(Event::Lost);
                }
            }
        }
    });
    let (info, shared) = result.recv().map_err(|_| OpenError::NotReadableError)??;
    spawn(move || received.iter().for_each(&mut on_event));
    Ok(Capture {
        info,
        shared,
        stop,
        audio: Some(audio),
    })
}

struct Input {
    client: AudioClient,
    packets: AudioCaptureClient,
    ready: Handle,
    bytes: Vec<u8>,
    frame: usize,
    engine: Engine,
}

impl Input {
    fn open(options: &Options) -> Result<(Self, Info, Arc<Shared>), OpenError> {
        let _ = initialize_mta();
        let enumerator = DeviceEnumerator::new().map_err(reason)?;
        // A device that was unplugged falls back to the default one.
        let device = Some(&options.device_id)
            .filter(|id| !id.is_empty())
            .and_then(|id| enumerator.get_device(id).ok())
            .filter(|device| matches!(device.get_state(), Ok(DeviceState::Active)));
        let device = match device {
            Some(device) => device,
            None => enumerator
                .get_default_device(Direction::Capture)
                .map_err(reason)?,
        };
        let (client, format, raw) = Self::connect(&device, true)
            .or_else(|_| Self::connect(&device, false))
            .map_err(reason)?;
        let float = matches!(format.get_subformat(), Ok(SampleType::Float));
        if !float || format.get_bitspersample() != 32 {
            return Err(OpenError::UnsupportedFormat);
        }
        let rate = format.get_samplespersec();
        let samples = (options.record_seconds * rate) as usize;
        let shared = Arc::new(Shared::new(samples, options.loops));
        let (min, max) = (options.min_hz, options.max_hz);
        let engine = Engine::new(rate as f32, min, max, options.is_bass, shared.clone())
            .ok_or(OpenError::UnsupportedFormat)?;
        let info = Info {
            device_id: device.get_id().map_err(reason)?,
            sample_rate: rate,
            channels: format.get_nchannels(),
            raw,
        };
        let frame = format.get_blockalign() as usize;
        let buffer = client.get_buffer_size().map_err(reason)? as usize;
        let input = Self {
            packets: client.get_audiocaptureclient().map_err(reason)?,
            ready: client.set_get_eventhandle().map_err(reason)?,
            bytes: vec![0; frame * buffer],
            frame,
            engine,
            client,
        };
        input.client.start_stream().map_err(reason)?;
        Ok((input, info, shared))
    }

    /// With the shortest period that the driver offers.
    fn connect(device: &Device, raw: bool) -> Result<(AudioClient, WaveFormat, bool), WasapiError> {
        let mut client = device.get_iaudioclient()?;
        if raw {
            client.set_properties(AudioClientProperties::new().set_option(StreamOption::Raw))?;
        }
        let format = client.get_mixformat()?;
        let period = client.get_shared_mode_engine_period(&format)?.min;
        client.initialize_shared_audio_stream(&format, TimingMode::Events, period)?;
        Ok((client, format, raw))
    }

    /// Never waits for the interface: with the queue full, the event is lost.
    fn run(mut self, stop: &AtomicBool, events: &SyncSender<Event>) -> Result<(), WasapiError> {
        prioritize();
        let mut first = true;
        while !stop.load(Relaxed) {
            self.ready.wait_for_event(TIMEOUT_MS)?;
            while self.packets.get_next_packet_size()?.unwrap_or(0) > 0 {
                let (frames, packet) = self.packets.read_from_device(&mut self.bytes)?;
                if packet.flags.data_discontinuity && !first {
                    self.engine.lost_sound();
                }
                first = false;
                if !packet.flags.timestamp_error {
                    // Stamped when its first sample was captured.
                    self.engine
                        .delayed(clock_ms() - packet.timestamp as f64 / 1e4);
                }
                let sound = &self.bytes[..frames as usize * self.frame];
                for frame in sound.chunks_exact(self.frame) {
                    let channels = frame.as_chunks::<4>().0;
                    let sum: f32 = channels.iter().map(|x| f32::from_le_bytes(*x)).sum();
                    self.engine.push(sum / channels.len() as f32, |event| {
                        let _ = events.try_send(event);
                    });
                }
            }
        }
        let _ = self.client.stop_stream();
        Ok(())
    }
}
