//! Saves the recordings in a folder that only the player can choose.

use std::fs;
use std::path::{Path, PathBuf};

use rfd::AsyncFileDialog;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, command};

/// Where the chosen folder is remembered.
fn memory(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_config_dir().map_err(text)?;
    Ok(folder.join("folder.txt"))
}

fn text(error: impl ToString) -> String {
    error.to_string()
}

fn remembered(app: &AppHandle) -> Option<PathBuf> {
    let folder = PathBuf::from(fs::read_to_string(memory(app).ok()?).ok()?);
    // It may have been deleted, or be in a drive that is not there.
    folder.is_dir().then_some(folder)
}

/// The name alone: the page cannot write anywhere else.
fn is_plain(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

/// Never replaces a file that is already there.
fn free_path(folder: &Path, name: &str) -> PathBuf {
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name, ""));
    let mut path = folder.join(name);
    let mut copy = 2;
    while path.exists() {
        path = folder.join(format!("{stem}-{copy}.{extension}"));
        copy += 1;
    }
    path
}

#[command]
pub fn save_folder(app: AppHandle) -> Option<String> {
    remembered(&app).map(|folder| folder.display().to_string())
}

/// `None` when the player closed the window.
#[command]
pub async fn save_folder_choose(app: AppHandle) -> Result<Option<String>, String> {
    let mut dialog = AsyncFileDialog::new();
    if let Some(folder) = remembered(&app) {
        dialog = dialog.set_directory(folder);
    }
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let Some(folder) = dialog.pick_folder().await else {
        return Ok(None);
    };
    let folder = folder.path().display().to_string();
    let memory = memory(&app)?;
    if let Some(parent) = memory.parent() {
        fs::create_dir_all(parent).map_err(text)?;
    }
    fs::write(memory, &folder).map_err(text)?;
    Ok(Some(folder))
}

/// The body is the file and the header its name.
#[command(async)]
pub fn save_file(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let folder = remembered(&app).ok_or("There is no folder")?;
    let name = request
        .headers()
        .get("name")
        .and_then(|name| name.to_str().ok())
        .filter(|name| is_plain(name))
        .ok_or("That is not a name")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("There is no file".into());
    };
    fs::write(free_path(&folder, name), bytes).map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_cannot_leave_the_folder() {
        assert!(is_plain(
            "bassup-camera-desktop-bass-4-e-2026-12-24-0130.wav"
        ));
        for name in [
            "", "..", ".hidden", "../a.wav", "a\\b.wav", "C:a.wav", "a b",
        ] {
            assert!(!is_plain(name), "{name}");
        }
    }

    #[test]
    fn a_file_is_never_replaced() {
        let folder = std::env::temp_dir().join(format!("bassup-test-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        assert_eq!(free_path(&folder, "a.wav"), folder.join("a.wav"));
        fs::write(folder.join("a.wav"), "1").unwrap();
        fs::write(folder.join("a-2.wav"), "2").unwrap();
        assert_eq!(free_path(&folder, "a.wav"), folder.join("a-3.wav"));
        fs::remove_dir_all(folder).unwrap();
    }
}
