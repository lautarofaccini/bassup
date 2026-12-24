// No console window next to the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;

use std::sync::Mutex;

use bassup_capture::{Capture, Device, Event, Info, OpenError, Options, devices, open};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, State, command, generate_context, generate_handler};
use tauri_plugin_updater::{Update, UpdaterExt};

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
#[command(async)]
fn audio_recording(input: State<Input>) -> Response {
    let samples = input.with(|input| input.as_ref().map(Capture::recording));
    let samples = samples.unwrap_or_default();
    Response::new(
        samples
            .iter()
            .flat_map(|x| x.to_le_bytes())
            .collect::<Vec<u8>>(),
    )
}

#[command(async)]
fn audio_close(input: State<Input>) {
    input.with(|input| *input = None);
}

async fn latest(app: &AppHandle) -> Result<Option<Update>, String> {
    let updater = app.updater().map_err(|error| error.to_string())?;
    updater.check().await.map_err(|error| error.to_string())
}

/// Version that can be installed, if there is a newer one.
#[command]
async fn update_check(app: AppHandle) -> Result<Option<String>, String> {
    Ok(latest(&app).await?.map(|update| update.version))
}

/// Installs the latest version and opens it. The updater only takes what was
/// signed with the key of the project.
#[command]
async fn update_install(app: AppHandle) -> Result<(), String> {
    let update = latest(&app).await?.ok_or("There is nothing to install")?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|error| error.to_string())?;
    app.restart()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Input::default())
        .invoke_handler(generate_handler![
            audio_devices,
            audio_open,
            audio_gate,
            audio_record,
            audio_recording,
            audio_close,
            update_check,
            update_install,
            files::save_folder,
            files::save_folder_choose,
            files::save_file
        ])
        .run(generate_context!())
        .expect("the window could not be opened");
}
