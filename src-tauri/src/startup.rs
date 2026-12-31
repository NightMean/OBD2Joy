//! How the app starts: with the computer, with or without a visible window, and in which size.

use crate::engine::logs::LogLevel;
use crate::{record, storage, window_fit, AppState};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::ErrorKind;
use std::ops::RangeInclusive;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(rename = "StartupSettings"))]
pub struct Startup {
    sign_in: bool,
    minimized: bool,
    /// In percent.
    interface_size: u32,
}

/// In percent.
const INTERFACE_SIZES: RangeInclusive<u32> = 80..=125;

/// The window is shown before the page can read its own settings, so these have a file.
#[derive(Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    minimized: bool,
    interface_size: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self { minimized: false, interface_size: 100 }
    }
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("startup.json"))
}

fn read(path: &Path) -> Result<Settings, String> {
    let settings: Settings = match fs::read(path) {
        Ok(body) => serde_json::from_slice(&body).map_err(|e| e.to_string())?,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Settings::default()),
        Err(e) => return Err(e.to_string()),
    };
    if !INTERFACE_SIZES.contains(&settings.interface_size) {
        return Err(format!("The interface size {}% is not possible.", settings.interface_size));
    }
    Ok(settings)
}

/// A damaged file is replaced, because the user could not change any setting otherwise.
fn change(app: &AppHandle, change: impl FnOnce(&mut Settings)) -> Result<(), String> {
    let path = file(app)?;
    let mut settings = read(&path).unwrap_or_default();
    change(&mut settings);
    storage::atomic_write(&path, &serde_json::to_vec(&settings).map_err(|e| e.to_string())?)
}

/// The configuration creates a hidden window. A minimized start then never flashes on the screen.
pub fn show_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let settings = file(app).and_then(|path| read(&path)).unwrap_or_else(|e| {
        record(app, LogLevel::Warn, "app", format!("Could not read the settings of the window. {e}"));
        Settings::default()
    });
    window_fit::choose(app, settings.interface_size);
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

/// The user started the app again. The running window can be minimized since the sign-in.
pub fn bring_to_front(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    if let Err(e) = window.unminimize().and_then(|_| window.show()).and_then(|_| window.set_focus()) {
        record(app, LogLevel::Warn, "app", format!("Could not show the window. {e}"));
    }
}

#[tauri::command]
pub fn get_startup(app: AppHandle) -> Result<Startup, String> {
    let Settings { minimized, interface_size } = read(&file(&app)?)?;
    Ok(Startup { sign_in: app.autolaunch().is_enabled().map_err(|e| e.to_string())?, minimized, interface_size })
}

#[tauri::command]
pub fn set_start_at_sign_in(app: AppHandle, on: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if on { manager.enable() } else { manager.disable() }.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_start_minimized(app: AppHandle, on: bool) -> Result<(), String> {
    change(&app, |settings| settings.minimized = on)
}

#[tauri::command]
pub fn set_interface_size(app: AppHandle, percent: u32) -> Result<(), String> {
    if !INTERFACE_SIZES.contains(&percent) {
        return Err(format!("The interface size must be between {}% and {}%, not {percent}%.", INTERFACE_SIZES.start(), INTERFACE_SIZES.end()));
    }
    change(&app, |settings| settings.interface_size = percent)?;
    window_fit::choose(&app, percent);
    Ok(())
}
