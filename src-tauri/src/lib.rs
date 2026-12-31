pub mod discovery;
pub mod engine;
pub mod mapping;
pub mod output;
#[cfg(test)]
mod frontend_types;
mod layouts;
mod logging;
mod self_test;
mod startup;
mod storage;
mod window_fit;
pub mod sync;
pub mod transport;
pub mod vehicle;

use discovery::{run_uds_scan, DiscoveredDid, SnifferHandle, SnifferRequest, UdsScanRequest};
use engine::logs::{AppLogEntry, AppLogStore, LogLevel};
use engine::runtime::{wait_until_idle, ControllerRuntime, SessionConfig};
use mapping::schema::BindingPreset;
use output::{check_prerequisites, platform_capabilities, PlatformCapabilities, PrerequisiteItem};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use sync::github_profiles::{
    sync_profiles_from_github, ProfileSyncReport, installed, remove_local, save_local,
};
use tauri::{AppHandle, Manager, RunEvent, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use transport::elm327::Elm327Transport;
use transport::simulator::SimulatorTransport;
use transport::{ObdTransport, SerialPortInfo};
use vehicle::detector::{detect_vehicle, DetectionReport};
use vehicle::loader::{LoadedProfile, ProfileLayer};
use vehicle::schema::{ProfileStatus, VehicleProfile};

pub struct AppState {
    pub runtime: Mutex<Option<ControllerRuntime>>,
    /// Shared with every session thread, so exit can wait for a session that is still closing.
    active_sessions: Arc<()>,
    pub sniffer: Mutex<Option<SnifferHandle>>,
    pub logs: AppLogStore,
    /// The file that the user saved last.
    saved: Mutex<Option<PathBuf>>,
    catalog: Mutex<()>,
    /// The report file when the app was started with `--self-test`.
    self_test: Option<PathBuf>,
}

/// Add an entry to the Logs page.
pub(crate) fn record(app: &AppHandle, level: LogLevel, component: &str, message: impl Into<String>) {
    app.state::<AppState>().logs.push(Some(app), level, component, message);
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AppBuildInfo {
    pub version: &'static str,
    pub git_commit: &'static str,
    pub os: &'static str,
    pub arch: &'static str,
}

fn resolve_resource_dir(app: &AppHandle, sub: &str) -> PathBuf {
    if let Ok(res_dir) = app.path().resource_dir() {
        // Use the directory bundle, ignoring flattened files left by earlier installs.
        let candidate = res_dir.join(if sub == "profiles" { "vehicle-profiles" } else { sub });
        if candidate.exists() {
            return candidate;
        }
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(sub)
}

/// The cars that the user can select. The shared readings of several cars are not a car. A copy that
/// the user added stays visible, so that the user can remove it.
fn load_all_profiles(app: &AppHandle) -> Result<Vec<LoadedProfile>, String> {
    let mut warnings = Vec::new();
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let repo = installed(&resolve_resource_dir(app, "profiles"), &data, &mut warnings)?;
    if !warnings.is_empty() {
        app.state::<AppState>().logs.push(Some(app), LogLevel::Warn, "profiles",
            format!("Skipped {} invalid vehicle entries. Check the profile files and import again.", warnings.len()));
    }
    let mut cars = repo.resolve_all().map_err(|e| e.to_string())?;
    cars.retain(|p| p.layer == ProfileLayer::User || p.profile.meta.status != ProfileStatus::Base);
    Ok(cars)
}

#[tauri::command]
fn get_build_info() -> AppBuildInfo {
    AppBuildInfo {
        version: env!("CARGO_PKG_VERSION"),
        git_commit: env!("APP_GIT_COMMIT"),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

#[tauri::command]
fn get_platform_capabilities() -> PlatformCapabilities {
    platform_capabilities()
}

#[tauri::command]
fn get_prerequisites() -> Vec<PrerequisiteItem> {
    check_prerequisites()
}

#[tauri::command]
fn get_logs(state: State<'_, AppState>) -> Vec<AppLogEntry> {
    state.logs.list()
}

#[tauri::command]
fn clear_logs(state: State<'_, AppState>) -> Result<(), String> {
    state.logs.clear()
}

#[tauri::command]
fn set_verbose_logging(app: AppHandle, on: bool) {
    logging::set_verbose(&app, on);
}

#[tauri::command]
fn list_profiles(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<LoadedProfile>, String> {
    match load_all_profiles(&app) {
        Ok(list) => Ok(list),
        Err(err) => {
            state.logs.push(
                Some(&app),
                LogLevel::Error,
                "profiles",
                format!("Failed to load vehicle profiles: {err}"),
            );
            Err(err)
        }
    }
}

fn save_user_profile(app: AppHandle, profile: VehicleProfile) -> Result<String, String> {
    let state = app.state::<AppState>();
    let _guard = state.catalog.try_lock().map_err(|_| "A vehicle update is in progress.")?;
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    save_local(&resolve_resource_dir(&app, "profiles"), &data, profile)
}

/// Asks where to save a file. Returns no path when the user cancels. The dialog blocks, so call this
/// only from an async command.
fn ask_and_save(window: &WebviewWindow, name: &str, (kind, ending): (&str, &str), body: &str) -> Result<Option<String>, String> {
    let mut dialog = window.dialog().file().set_parent(window).set_file_name(name).add_filter(kind, &[ending]);
    if let Ok(dir) = window.path().download_dir() {
        dialog = dialog.set_directory(dir);
    }
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    storage::atomic_write(&path, body.as_bytes())?;
    let shown = path.display().to_string();
    *window.state::<AppState>().saved.lock().map_err(|e| e.to_string())? = Some(path);
    Ok(Some(shown))
}

/// Opens the file that the user saved last. The page cannot choose another path.
#[tauri::command]
async fn open_saved_file(app: AppHandle, folder: bool) -> Result<(), String> {
    let path = app.state::<AppState>().saved.lock().map_err(|e| e.to_string())?.clone();
    let path = path.filter(|p| p.is_file()).ok_or("The file is no longer in this folder.")?;
    let opener = app.opener();
    if folder {
        opener.reveal_item_in_dir(&path)
    } else {
        opener.open_path(path.display().to_string(), None::<&str>)
    }
    .map_err(|e| format!("Could not open the file. {e}"))
}

#[tauri::command]
async fn export_vehicle_profile(window: WebviewWindow, mut profile: VehicleProfile) -> Result<Option<String>, String> {
    vehicle::policy::profile(&profile)?;
    // The UI supplies the resolved profile. Keep the file usable without its parent.
    profile.extends = None;
    // Only the catalog can call a vehicle verified. Other states affect detection, so keep them.
    if profile.meta.status == ProfileStatus::Verified {
        profile.meta.status = ProfileStatus::Community;
    }
    let body = serde_json::to_string_pretty(&profile).map_err(|e| e.to_string())?;
    if body.len() > 2 * 1024 * 1024 {
        return Err("The exported profile exceeds 2 MiB. Reduce the size of its pictures.".into());
    }
    let name = format!("obd2joy-{}.json", profile.id.replace('/', "-"));
    ask_and_save(&window, &name, ("JSON", "json"), &body)
}

/// Saves the text of the Logs page. The page formats it, because it knows the local time.
#[tauri::command]
async fn export_logs(window: WebviewWindow, name: String, text: String) -> Result<Option<String>, String> {
    ask_and_save(&window, &name, ("Text", "txt"), &text)
}

#[tauri::command]
fn import_user_profile_json(
    app: AppHandle,
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<String, String> {
    if raw_json.len() > 2 * 1024 * 1024 {
        return Err("Choose a vehicle JSON file of 2 MiB or less.".into());
    }
    let profile: VehicleProfile =
        serde_json::from_str(&raw_json).map_err(|e| format!("Invalid vehicle profile JSON: {e}"))?;
    let id = profile.id.clone();
    save_user_profile(app.clone(), profile)?;
    state.logs.push(
        Some(&app),
        LogLevel::Info,
        "profiles",
        format!("Imported local profile '{id}'."),
    );
    Ok(id)
}

#[tauri::command]
fn remove_user_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let _guard = state
        .catalog
        .try_lock()
        .map_err(|_| "A vehicle update is in progress.")?;
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let restored = remove_local(&resolve_resource_dir(&app, "profiles"), &data, &id)?;
    let msg = if restored {
        format!("Removed local override for '{id}'; restored catalog version.")
    } else {
        format!("Removed local profile '{id}'.")
    };
    state.logs.push(Some(&app), LogLevel::Info, "profiles", msg);
    Ok(restored)
}

#[tauri::command]
fn open_bluetooth_settings() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::{core::w, Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL}};
        // Fixed Windows settings URI. No shell arguments come from the webview.
        let result = unsafe {
            ShellExecuteW(None, w!("open"), w!("ms-settings:bluetooth"), None, None, SW_SHOWNORMAL)
        };
        if result.0 as isize > 32 {
            return Ok(());
        }
    }
    Err("Open Bluetooth settings on your computer to pair the adapter.".into())
}

#[tauri::command]
fn list_serial_ports() -> Vec<SerialPortInfo> {
    transport::list_serial_ports()
}

#[tauri::command]
async fn detect_connected_vehicle(
    app: AppHandle,
    port_name: Option<String>,
    baud_rate: u32,
    simulate: bool,
) -> Result<DetectionReport, String> {
    let profiles = load_all_profiles(&app)?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut transport: Box<dyn ObdTransport> = if simulate {
            Box::new(SimulatorTransport::new())
        } else {
            Box::new(Elm327Transport::new(
                port_name.unwrap_or_default(),
                baud_rate,
                350,
            ))
        };
        let res = detect_vehicle(transport.as_mut(), &profiles);
        let adapter = res.is_ok().then(|| transport.adapter());
        transport.close();
        res.map(|report| (report, adapter.unwrap_or_default()))
    })
    .await
    .map_err(|e| e.to_string())?;
    match &result {
        Ok((report, adapter)) => {
            let parts: Vec<_> = report.ecu_part_numbers.iter()
                .filter(|(unit, part)| !vehicle::policy::identifies_car(unit.rsplit(':').next().unwrap_or_default(), part.as_bytes()))
                .map(|(unit, part)| format!("{unit} {}", part.trim())).collect();
            record(&app, LogLevel::Info, "connection", format!(
                "Vehicle check: {}. Control units: {}. Adapter: {adapter}.",
                report.recommended_profile_id.as_deref().unwrap_or("no supported car found"),
                if parts.is_empty() { "none answered".into() } else { parts.join(", ") },
            ));
        }
        Err(e) => record(&app, LogLevel::Error, "connection", format!("Vehicle check failed. {e}")),
    }
    result.map(|(report, _)| report)
}

#[tauri::command]
async fn scan_uds_dids(app: AppHandle, request: UdsScanRequest) -> Result<Vec<DiscoveredDid>, String> {
    let result = tauri::async_runtime::spawn_blocking(move || run_uds_scan(request))
        .await
        .map_err(|e| e.to_string())?;
    if let Err(e) = &result {
        record(&app, LogLevel::Error, "developer tools", e.as_str());
    }
    result
}

#[tauri::command]
fn start_sniffer(
    app: AppHandle,
    state: State<'_, AppState>,
    request: SnifferRequest,
    on_error: tauri::ipc::Channel<()>,
) -> Result<(), String> {
    let mut guard = state.sniffer.lock().map_err(|e| e.to_string())?;
    let previous = guard.take();
    *guard = Some(SnifferHandle::start(app, request, on_error, previous)?);
    Ok(())
}

// Closing the adapter can take seconds, or 20 while Windows opens a Bluetooth port. Wait off the
// UI thread and outside the lock so the window and the other session commands stay responsive.
#[tauri::command]
async fn stop_sniffer(state: State<'_, AppState>) -> Result<(), String> {
    let existing = state.sniffer.lock().map_err(|e| e.to_string())?.take();
    tauri::async_runtime::spawn_blocking(move || drop(existing))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_github_profiles(app: AppHandle) -> Result<ProfileSyncReport, String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _guard = state.catalog.try_lock().map_err(|_| "A vehicle update is in progress.")?;
        let result = sync_profiles_from_github(&resolve_resource_dir(&app, "profiles"), &data);
        // The user can leave the page before the result arrives.
        match &result {
            Ok(report) => record(&app, LogLevel::Info, "profiles",
                format!("Vehicle catalog checked. {} updated.", report.synced_ids.len())),
            Err(e) => record(&app, LogLevel::Error, "profiles", format!("Vehicle catalog update failed. {e}")),
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn start_session(
    app: AppHandle,
    state: State<'_, AppState>,
    config: SessionConfig,
) -> Result<(), String> {
    let mut guard = state.runtime.lock().map_err(|e| e.to_string())?;
    let previous = guard.take();
    let label = format!(
        "Starting {} session ({} / {})...",
        if config.simulate {
            "Simulator"
        } else if config.dry_run {
            "Preview"
        } else {
            "Live"
        },
        config.profile.id,
        config.preset.name
    );
    state.logs.push(Some(&app), LogLevel::Info, "runtime", label);
    match ControllerRuntime::start(app.clone(), config, previous, Arc::clone(&state.active_sessions)) {
        Ok(rt) => {
            *guard = Some(rt);
            Ok(())
        }
        Err(err) => {
            state
                .logs
                .push(Some(&app), LogLevel::Error, "runtime", err.clone());
            Err(err)
        }
    }
}

#[tauri::command]
async fn stop_session(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let existing = state.runtime.lock().map_err(|e| e.to_string())?.take();
    if let Some(existing) = existing {
        tauri::async_runtime::spawn_blocking(move || drop(existing))
            .await
            .map_err(|e| e.to_string())?;
        state
            .logs
            .push(Some(&app), LogLevel::Info, "runtime", "Session stopped.");
    }
    Ok(())
}

#[tauri::command]
fn update_active_preset(
    state: State<'_, AppState>,
    preset: BindingPreset,
) -> Result<(), String> {
    let guard = state.runtime.lock().map_err(|e| e.to_string())?;
    let rt = guard.as_ref().ok_or("The controller session has stopped.")?;
    rt.update_preset(preset);
    Ok(())
}

#[tauri::command]
fn set_session_dry_run(state: State<'_, AppState>, dry_run: bool) -> Result<(), String> {
    let guard = state.runtime.lock().map_err(|e| e.to_string())?;
    let rt = guard.as_ref().ok_or("The controller session has stopped.")?;
    rt.set_dry_run(dry_run);
    Ok(())
}

#[tauri::command]
fn trigger_tap_a(state: State<'_, AppState>) -> Result<(), String> {
    let guard = state.runtime.lock().map_err(|e| e.to_string())?;
    let rt = guard.as_ref().ok_or("The controller session has stopped.")?;
    rt.trigger_tap_a();
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    logging::init();
    let self_test = match self_test::requested(std::env::args()) {
        Ok(path) => path,
        Err(message) => {
            eprintln!("{message}");
            std::process::exit(2);
        }
    };
    if let Some(path) = self_test.clone() {
        self_test::start_time_limit(path);
    }
    let logs = AppLogStore::new();
    logs.push(
        None,
        LogLevel::Info,
        "app",
        format!(
            "OBD2Joy v{} ({}) initialized on {}/{}.",
            env!("CARGO_PKG_VERSION"),
            env!("APP_GIT_COMMIT"),
            std::env::consts::OS,
            std::env::consts::ARCH
        ),
    );
    let mut builder = tauri::Builder::default();
    // Two running apps would overwrite the layouts of each other and compete for the adapter. The
    // plugin must be the first. A self-test runs alone and on systems without a desktop session.
    if self_test.is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| startup::bring_to_front(app)));
    }
    builder
        .manage(AppState {
            runtime: Mutex::new(None),
            active_sessions: Arc::new(()),
            sniffer: Mutex::new(None),
            logs,
            saved: Mutex::new(None),
            catalog: Mutex::new(()),
            self_test,
        })
        .on_window_event(window_fit::on_event)
        .setup(|app| {
            let logs = &app.state::<AppState>().logs;
            if let Err(e) = app.path().app_log_dir().map_err(|e| e.to_string()).and_then(|dir| logs.open(&dir).map_err(|e| e.to_string())) {
                logs.push(None, LogLevel::Warn, "app", format!("Log entries are lost when the app closes. {e}"));
            }
            logging::attach(app.handle());
            startup::show_window(app.handle());
            Ok(())
        })
        .on_page_load(|webview, payload| self_test::on_page_load(webview, payload.event()))
        // Tauri denies new windows. The plugin sends target="_blank" links to the default browser.
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            get_build_info,
            get_platform_capabilities,
            get_prerequisites,
            get_logs,
            clear_logs,
            set_verbose_logging,
            list_profiles,
            startup::get_startup,
            startup::set_start_at_sign_in,
            startup::set_start_minimized,
            startup::set_interface_size,
            layouts::list_layouts,
            layouts::create_layout,
            layouts::save_layout,
            layouts::delete_layout,
            import_user_profile_json,
            remove_user_profile,
            export_vehicle_profile,
            export_logs,
            open_saved_file,
            list_serial_ports,
            open_bluetooth_settings,
            detect_connected_vehicle,
            scan_uds_dids,
            start_sniffer,
            stop_sniffer,
            sync_github_profiles,
            start_session,
            stop_session,
            set_session_dry_run,
            update_active_preset,
            trigger_tap_a,
            self_test::finish_self_test
        ])
        .build(tauri::generate_context!())
        .expect("error while running OBD2Joy")
        .run(|app, event| {
            // The event loop ends the process without dropping managed state. Keys sent to the
            // system would stay held, so stop the session explicitly.
            if matches!(event, RunEvent::Exit) {
                let state = app.state::<AppState>();
                if let Some(runtime) = state.runtime.lock().ok().and_then(|mut r| r.take()) {
                    runtime.request_stop();
                }
                wait_until_idle(&state.active_sessions, Duration::from_secs(3));
                // Without this entry, the last session ended with a crash.
                record(app, LogLevel::Info, "app", "OBD2Joy closed.");
            }
        });
}
