// No console window next to the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod update;

use std::sync::Mutex;

use bassup_capture::{Capture, Device, Event, Info, OpenError, Options, devices, open};
use tauri::ipc::{Channel, Response};
use tauri::{Manager, State, WindowEvent, command, generate_context, generate_handler};

/// The open input, if any. Only one at a time.
#[derive(Default)]
struct Input(Mutex<Option<Capture>>);

impl Input {
    fn with<T>(&self, action: impl FnOnce(&mut Option<Capture>) -> T) -> T {
        action(&mut self.0.lock().unwrap_or_else(|broken| broken.into_inner()))
    }
}

#[command(async)]
fn audio_devices() -> Vec<Device> {
    devices()
}

#[command(async)]
fn audio_open(
    options: Options,
    events: Channel<Event>,
    input: State<Input>,
) -> Result<Info, OpenError> {
    input.with(|input| {
        *input = None;
        let capture = open(options, move |event| {
            // Fails only when the page is gone.
            let _ = events.send(event);
        })?;
        let info = capture.info.clone();
        *input = Some(capture);
        Ok(info)
    })
}

#[command]
fn audio_gate(gate: f32, input: State<Input>) {
    input.with(|input| {
        if let Some(input) = input {
            input.set_gate(gate);
        }
    });
}

#[command]
fn audio_record(on: bool, input: State<Input>) {
    input.with(|input| {
        if let Some(input) = input {
            input.set_recording(on);
        }
    });
}

/// Raw 32 bit samples: as JSON it would take seconds.
fn raw(samples: Option<Vec<f32>>) -> Response {
    let samples = samples.unwrap_or_default();
    let bytes = samples.iter().flat_map(|x| x.to_le_bytes());
    Response::new(bytes.collect::<Vec<u8>>())
}

#[command(async)]
fn audio_recording(input: State<Input>) -> Response {
    raw(input.with(|input| input.as_ref().map(Capture::recording)))
}

/// The latest sound, between two moments.
#[command(async)]
fn audio_sound(from: f64, to: f64, input: State<Input>) -> Response {
    raw(input.with(|input| input.as_ref().map(|input| input.sound(from, to))))
}

#[command(async)]
fn audio_close(input: State<Input>) {
    input.with(|input| *input = None);
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Input::default())
        .manage(update::Ready::default())
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                window.state::<update::Ready>().install_on_close();
            }
        })
        .invoke_handler(generate_handler![
            audio_devices,
            audio_open,
            audio_gate,
            audio_record,
            audio_recording,
            audio_sound,
            audio_close,
            update::update_check,
            update::update_download,
            update::update_install,
            files::save_folder,
            files::save_folder_choose,
            files::save_file
        ])
        .run(generate_context!())
        .expect("the window could not be opened");
}
