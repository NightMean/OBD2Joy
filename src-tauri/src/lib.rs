pub mod discovery;
pub mod engine;
pub mod mapping;
pub mod output;
mod self_test;
mod storage;
pub mod sync;
pub mod transport;
pub mod vehicle;

use discovery::{run_uds_scan, DiscoveredDid, SnifferHandle, SnifferRequest, UdsScanRequest};
use engine::logs::{AppLogEntry, AppLogStore, LogLevel};
use engine::runtime::{wait_until_idle, ControllerRuntime, SessionConfig};
use mapping::schema::BindingPreset;
use output::{check_prerequisites, platform_capabilities, PlatformCapabilities, PrerequisiteItem};
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use sync::github_profiles::{
    sync_profiles_from_github, ProfileSyncReport, installed, remove_local, save_local,
};
use tauri::{AppHandle, Manager, RunEvent, State};
use transport::elm327::Elm327Transport;
use transport::simulator::SimulatorTransport;
use transport::{ObdTransport, SerialPortInfo};
use vehicle::detector::{detect_vehicle, DetectionReport};
use vehicle::loader::LoadedProfile;
use vehicle::schema::VehicleProfile;

pub struct AppState {
    pub runtime: Mutex<Option<ControllerRuntime>>,
    /// Shared with every session thread, so exit can wait for a session that is still closing.
    active_sessions: Arc<()>,
    pub sniffer: Mutex<Option<SnifferHandle>>,
    pub logs: AppLogStore,
    catalog: Mutex<()>,
    /// The report file when the app was started with `--self-test`.
    self_test: Option<PathBuf>,
}

/// Add an entry to the Logs page.
pub(crate) fn record(app: &AppHandle, level: LogLevel, component: &str, message: impl Into<String>) {
    app.state::<AppState>().logs.push(Some(app), level, component, message);
}

#[derive(Debug, Clone, Serialize)]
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

fn load_all_profiles(app: &AppHandle) -> Result<Vec<LoadedProfile>, String> {
    let mut warnings = Vec::new();
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let repo = installed(&resolve_resource_dir(app, "profiles"), &data, &mut warnings)?;
    if !warnings.is_empty() {
        app.state::<AppState>().logs.push(Some(app), LogLevel::Warn, "profiles",
            format!("Skipped {} invalid vehicle entries. Check the profile files and import again.", warnings.len()));
    }
    repo.resolve_all().map_err(|e| e.to_string())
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
fn clear_logs(state: State<'_, AppState>) {
    state.logs.clear();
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

#[tauri::command]
fn list_presets(app: AppHandle) -> Result<Vec<BindingPreset>, String> {
    let mut map = std::collections::BTreeMap::new();
    let dirs = [
        Some(resolve_resource_dir(&app, "presets")),
        app.path().app_data_dir().ok().map(|d| d.join("user_presets")),
    ];
    for dir in dirs.into_iter().flatten() {
        if !dir.exists() {
            continue;
        }
        let entries = fs::read_dir(&dir).map_err(|e| e.to_string())?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("json") {
                let preset = fs::read_to_string(&path)
                    .map_err(|e| e.to_string())
                    .and_then(|text| serde_json::from_str::<BindingPreset>(&text).map_err(|e| e.to_string()));
                match preset {
                    Ok(preset) => {
                        map.insert(preset.id.clone(), preset);
                    }
                    Err(e) => {
                        let name = entry.file_name();
                        record(&app, LogLevel::Warn, "presets",
                            format!("Skipped control preset file {}. {e}", name.to_string_lossy()));
                    }
                }
            }
        }
    }
    Ok(map.into_values().collect())
}

#[tauri::command]
fn save_user_preset(app: AppHandle, preset: BindingPreset) -> Result<(), String> {
    let safe_id: String = preset
        .id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if safe_id.is_empty() {
        return Err("Preset ID must contain alphanumeric characters.".to_string());
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("user_presets");
    let json = serde_json::to_vec_pretty(&preset).map_err(|e| e.to_string())?;
    storage::atomic_write(&dir.join(format!("{safe_id}.json")), &json)
}

fn save_user_profile(app: AppHandle, profile: VehicleProfile) -> Result<String, String> {
    let state = app.state::<AppState>();
    let _guard = state.catalog.try_lock().map_err(|_| "A vehicle update is in progress.")?;
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    save_local(&resolve_resource_dir(&app, "profiles"), &data, profile)
}

#[tauri::command]
fn export_vehicle_profile(app: AppHandle, mut profile: VehicleProfile) -> Result<String, String> {
    vehicle::policy::profile(&profile)?;
    // The UI supplies the resolved profile. Keep the file usable without its parent.
    profile.extends = None;
    // Only the catalog can call a vehicle verified. Other states affect detection, so keep them.
    if profile.meta.status == vehicle::schema::ProfileStatus::Verified {
        profile.meta.status = vehicle::schema::ProfileStatus::Community;
    }
    let body = serde_json::to_string_pretty(&profile).map_err(|e| e.to_string())?;
    if body.len() > 2 * 1024 * 1024 {
        return Err("The exported profile exceeds 2 MiB. Reduce the size of its pictures.".into());
    }
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    let name = format!("obd2joy-{}", profile.id.replace('/', "-"));
    for n in 0..1000 {
        let suffix = if n == 0 { String::new() } else { format!("-{n}") };
        let path = dir.join(format!("{name}{suffix}.json"));
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                if let Err(e) = file.write_all(body.as_bytes()).and_then(|_| file.sync_all()) {
                    drop(file);
                    fs::remove_file(&path).map_err(|cleanup| format!("Incomplete export. {e}. Cleanup failed. {cleanup}"))?;
                    return Err(format!("Could not save the profile in Downloads. {e}"));
                }
                return Ok(path.display().to_string());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Cannot write to Downloads. {e}")),
        }
    }
    Err("Rename previous exports in Downloads and try again.".into())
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
        transport.close();
        res
    })
    .await
    .map_err(|e| e.to_string())?;
    if let Err(e) = &result {
        record(&app, LogLevel::Error, "connection", format!("Vehicle check failed. {e}"));
    }
    result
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
    env_logger::init();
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
    tauri::Builder::default()
        .manage(AppState {
            runtime: Mutex::new(None),
            active_sessions: Arc::new(()),
            sniffer: Mutex::new(None),
            logs,
            catalog: Mutex::new(()),
            self_test,
        })
        .on_page_load(|webview, payload| self_test::on_page_load(webview, payload.event()))
        // Tauri denies new windows. The plugin sends target="_blank" links to the default browser.
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            get_build_info,
            get_platform_capabilities,
            get_prerequisites,
            get_logs,
            clear_logs,
            list_profiles,
            list_presets,
            save_user_preset,
            import_user_profile_json,
            remove_user_profile,
            export_vehicle_profile,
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
            }
        });
}
