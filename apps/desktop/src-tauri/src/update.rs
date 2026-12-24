//! Updates the app from inside. The updater only takes what was signed with the
//! key of the project.

use std::sync::Mutex;

use tauri::{AppHandle, State, command};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The downloaded version, waiting to be installed.
#[derive(Default)]
pub struct Ready(Mutex<Option<(Update, Vec<u8>)>>);

impl Ready {
    fn with<T>(&self, action: impl FnOnce(&mut Option<(Update, Vec<u8>)>) -> T) -> T {
        action(&mut self.0.lock().unwrap_or_else(|broken| broken.into_inner()))
    }

    /// Whoever never presses the button finds the new version the next time.
    pub fn install_on_close(&self) {
        if let Some((update, bytes)) = self.with(Option::take) {
            // The app is closing: there is nobody to tell.
            let _ = update.restart_after_install(false).install(bytes);
        }
    }
}

fn text(error: impl ToString) -> String {
    error.to_string()
}

async fn latest(app: &AppHandle) -> Result<Option<Update>, String> {
    app.updater().map_err(text)?.check().await.map_err(text)
}

/// The newer version, if there is one.
#[command]
pub async fn update_check(app: AppHandle) -> Result<Option<String>, String> {
    Ok(latest(&app).await?.map(|update| update.version))
}

/// Downloads the latest version, unless it is already here.
#[command]
pub async fn update_download(app: AppHandle, ready: State<'_, Ready>) -> Result<(), String> {
    let update = latest(&app).await?.ok_or("There is nothing to download")?;
    let here = ready.with(|ready| {
        ready
            .as_ref()
            .is_some_and(|(ready, _)| ready.version == update.version)
    });
    if !here {
        let bytes = update.download(|_, _| {}, || {}).await.map_err(text)?;
        ready.with(|ready| *ready = Some((update, bytes)));
    }
    Ok(())
}

/// Installs the downloaded version and opens it. It closes the app.
#[command(async)]
pub fn update_install(ready: State<Ready>) -> Result<(), String> {
    ready.with(|ready| {
        let (update, bytes) = ready.as_ref().ok_or("There is nothing to install")?;
        update.install(bytes).map_err(text)
    })
}
