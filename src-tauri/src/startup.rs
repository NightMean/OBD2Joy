//! How the app starts: with the computer, and with or without a visible window.

use crate::engine::logs::LogLevel;
use crate::{record, storage, AppState};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;

#[derive(Serialize)]
pub struct Startup {
    sign_in: bool,
    minimized: bool,
}

/// The window is shown before the page can read its own settings, so this one has a file.
#[derive(Default, Serialize, Deserialize)]
struct Settings {
    minimized: bool,
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("startup.json"))
}

fn read(path: &Path) -> Result<Settings, String> {
    match fs::read(path) {
        Ok(body) => serde_json::from_slice(&body).map_err(|e| e.to_string()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Settings::default()),
        Err(e) => Err(e.to_string()),
    }
}

/// The configuration creates a hidden window. A minimized start then never flashes on the screen.
pub fn show_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let settings = file(app).and_then(|path| read(&path)).unwrap_or_else(|e| {
        record(app, LogLevel::Warn, "app", format!("Could not read the start settings. {e}"));
        Settings::default()
    });
    let minimized = settings.minimized && app.state::<AppState>().self_test.is_none();
    // Windows and Linux keep the minimized state when the window is shown. macOS opens it again.
    let result = if !minimized {
        window.show()
    } else if cfg!(target_os = "macos") {
        window.show().and_then(|_| window.minimize())
    } else {
        window.minimize().and_then(|_| window.show())
    };
    if let Err(e) = result {
        record(app, LogLevel::Error, "app", format!("Could not show the window. {e}"));
    }
}

#[tauri::command]
pub fn get_startup(app: AppHandle) -> Result<Startup, String> {
    Ok(Startup {
        sign_in: app.autolaunch().is_enabled().map_err(|e| e.to_string())?,
        minimized: read(&file(&app)?)?.minimized,
    })
}

#[tauri::command]
pub fn set_start_at_sign_in(app: AppHandle, on: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if on { manager.enable() } else { manager.disable() }.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_start_minimized(app: AppHandle, on: bool) -> Result<(), String> {
    let body = serde_json::to_vec(&Settings { minimized: on }).map_err(|e| e.to_string())?;
    storage::atomic_write(&file(&app)?, &body)
}
