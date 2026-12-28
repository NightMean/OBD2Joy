//! `obd2joy --self-test <file>` starts the app, waits for the interface and writes a JSON report.
//! The release job uses it to prove that an installed package can start on a clean system.

use crate::AppState;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Runtime, State, Webview};

const TIME_LIMIT: Duration = Duration::from_secs(60);

/// The version text comes from a backend command, so it proves that the page can call the backend.
const WAIT_FOR_INTERFACE: &str = r#"
(() => {
  const version = "VERSION";
  const check = () => {
    const text = document.body?.innerText ?? "";
    if (!text.includes(version)) return setTimeout(check, 100);
    window.__TAURI_INTERNALS__.invoke("finish_self_test");
  };
  check();
})();
"#;

#[derive(Serialize)]
struct Report {
    ok: bool,
    version: &'static str,
    git_commit: &'static str,
    profiles: usize,
    presets: usize,
    error: Option<String>,
}

/// The report path, or an error when the option has no path. `None` starts the app normally.
pub fn requested(mut args: impl Iterator<Item = String>) -> Result<Option<PathBuf>, String> {
    match args.find(|arg| arg == "--self-test") {
        None => Ok(None),
        Some(_) => args
            .next()
            .map(|path| Some(PathBuf::from(path)))
            .ok_or_else(|| "Expected a report file: obd2joy --self-test <file>".to_string()),
    }
}

/// End the process with a failed report if the interface does not appear in time.
pub fn start_time_limit(path: PathBuf) {
    std::thread::spawn(move || {
        std::thread::sleep(TIME_LIMIT);
        let error = format!("The interface did not appear in {} seconds.", TIME_LIMIT.as_secs());
        std::process::exit(write(&path, Err(error)));
    });
}

pub fn on_page_load<R: Runtime>(webview: &Webview<R>, event: PageLoadEvent) {
    if event == PageLoadEvent::Finished && webview.state::<AppState>().self_test.is_some() {
        let version = concat!("v", env!("CARGO_PKG_VERSION"));
        if let Err(e) = webview.eval(WAIT_FOR_INTERFACE.replace("VERSION", version)) {
            log::error!("Could not start the self-test: {e}");
        }
    }
}

#[tauri::command]
pub fn finish_self_test(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let path = state.self_test.as_ref().ok_or("The app was not started with --self-test.")?;
    app.exit(write(path, bundled_files(&app)));
    Ok(())
}

/// Count the vehicle profiles and presets. A development path must not hide missing files.
fn bundled_files(app: &AppHandle) -> Result<(usize, usize), String> {
    let resources = app.path().resource_dir().map_err(|e| e.to_string())?;
    for dir in ["vehicle-profiles", "presets"] {
        if !resources.join(dir).is_dir() {
            return Err(format!("The package has no {dir} folder in {}.", resources.display()));
        }
    }
    let profiles = crate::load_all_profiles(app)?.len();
    let presets = crate::list_presets(app.clone())?.len();
    if profiles == 0 || presets == 0 {
        return Err(format!("Found {profiles} vehicle profiles and {presets} presets."));
    }
    Ok((profiles, presets))
}

/// Write the report and return the exit code.
fn write(path: &Path, result: Result<(usize, usize), String>) -> i32 {
    let (profiles, presets) = *result.as_ref().unwrap_or(&(0, 0));
    let report = Report {
        ok: result.is_ok(),
        version: env!("CARGO_PKG_VERSION"),
        git_commit: env!("APP_GIT_COMMIT"),
        profiles,
        presets,
        error: result.err(),
    };
    let text = serde_json::to_string(&report).expect("the report has only plain values");
    match std::fs::write(path, text) {
        Ok(()) if report.ok => 0,
        Ok(()) => 1,
        Err(e) => {
            log::error!("Could not write {}: {e}", path.display());
            1
        }
    }
}
