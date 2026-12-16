pub mod discovery;
pub mod engine;
pub mod mapping;
pub mod output;
pub mod sync;
pub mod transport;
pub mod vehicle;

use discovery::{run_uds_scan, DiscoveredDid, SnifferHandle, SnifferRequest, UdsScanRequest};
use engine::logs::{AppLogEntry, AppLogStore, LogLevel};
use engine::runtime::{ControllerRuntime, SessionConfig};
use mapping::schema::BindingPreset;
use output::{check_prerequisites, platform_capabilities, PlatformCapabilities, PrerequisiteItem};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use sync::github_profiles::{
    sync_profiles_from_github, ProfileSyncReport, DEFAULT_GITHUB_BRANCH, DEFAULT_GITHUB_REPO,
};
use tauri::{AppHandle, Manager, State};
use transport::elm327::Elm327Transport;
use transport::simulator::SimulatorTransport;
use transport::{ObdTransport, SerialPortInfo};
use vehicle::detector::{detect_vehicle, DetectionReport};
use vehicle::loader::{LoadedProfile, ProfileLayer, ProfileRepository};
use vehicle::schema::{VehicleProfile, SUPPORTED_SCHEMA_VERSION};

pub struct AppState {
    pub runtime: Mutex<Option<ControllerRuntime>>,
    pub sniffer: Mutex<Option<SnifferHandle>>,
    pub logs: AppLogStore,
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
        let candidate = res_dir.join(sub);
        if candidate.exists() {
            return candidate;
        }
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(sub)
}

fn load_all_profiles(app: &AppHandle) -> Result<Vec<LoadedProfile>, String> {
    let mut repo = ProfileRepository::new();
    let bundled = resolve_resource_dir(app, "profiles");
    repo.load_dir(&bundled, ProfileLayer::Bundled)
        .map_err(|e| e.to_string())?;

    if let Ok(data_dir) = app.path().app_data_dir() {
        let _ = repo.load_dir(&data_dir.join("synced_profiles"), ProfileLayer::Synced);
        let _ = repo.load_dir(&data_dir.join("user_profiles"), ProfileLayer::User);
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
                if let Ok(text) = fs::read_to_string(&path) {
                    if let Ok(preset) = serde_json::from_str::<BindingPreset>(&text) {
                        map.insert(preset.id.clone(), preset);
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
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(&preset).map_err(|e| e.to_string())?;
    fs::write(dir.join(format!("{safe_id}.json")), json).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_user_profile(app: AppHandle, profile: VehicleProfile) -> Result<String, String> {
    if profile.id.contains("..") || !profile.id.contains('/') {
        return Err("Profile ID must be formatted as '<brand>/<model>'.".to_string());
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("user_profiles");
    let dest = dir.join(format!("{}.json", profile.id));
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&profile).map_err(|e| e.to_string())?;
    fs::write(&dest, &json).map_err(|e| e.to_string())?;
    Ok(json)
}

#[tauri::command]
fn import_user_profile_json(
    app: AppHandle,
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<String, String> {
    let profile: VehicleProfile =
        serde_json::from_str(&raw_json).map_err(|e| format!("Invalid vehicle profile JSON: {e}"))?;
    if profile.schema_version > SUPPORTED_SCHEMA_VERSION {
        return Err(format!(
            "Profile '{}' uses schema v{}, which requires a newer OBD2Joy version.",
            profile.id, profile.schema_version
        ));
    }
    if profile.id.contains("..") || !profile.id.contains('/') {
        return Err("Profile ID must be formatted as '<brand>/<model>'.".to_string());
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("user_profiles");
    let dest = dir.join(format!("{}.json", profile.id));
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let pretty = serde_json::to_string_pretty(&profile).map_err(|e| e.to_string())?;
    fs::write(&dest, pretty).map_err(|e| e.to_string())?;
    state.logs.push(
        Some(&app),
        LogLevel::Info,
        "profiles",
        format!("Imported local profile '{}'.", profile.id),
    );
    Ok(profile.id)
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
    tauri::async_runtime::spawn_blocking(move || {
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
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn scan_uds_dids(request: UdsScanRequest) -> Result<Vec<DiscoveredDid>, String> {
    tauri::async_runtime::spawn_blocking(move || run_uds_scan(request))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn start_sniffer(
    app: AppHandle,
    state: State<'_, AppState>,
    request: SnifferRequest,
) -> Result<(), String> {
    let mut guard = state.sniffer.lock().map_err(|e| e.to_string())?;
    if let Some(mut existing) = guard.take() {
        existing.stop();
    }
    *guard = Some(SnifferHandle::start(app, request)?);
    Ok(())
}

#[tauri::command]
fn stop_sniffer(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.sniffer.lock().map_err(|e| e.to_string())?;
    if let Some(mut existing) = guard.take() {
        existing.stop();
    }
    Ok(())
}

#[tauri::command]
async fn sync_github_profiles(app: AppHandle) -> Result<ProfileSyncReport, String> {
    let target_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("synced_profiles");
    let app_ver = env!("CARGO_PKG_VERSION").to_string();
    tauri::async_runtime::spawn_blocking(move || {
        sync_profiles_from_github(DEFAULT_GITHUB_REPO, DEFAULT_GITHUB_BRANCH, &target_dir, &app_ver)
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
    if let Some(mut existing) = guard.take() {
        existing.stop();
    }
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
    match ControllerRuntime::start(app.clone(), config) {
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
fn stop_session(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.runtime.lock().map_err(|e| e.to_string())?;
    if let Some(mut existing) = guard.take() {
        existing.stop();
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
    if let Some(rt) = guard.as_ref() {
        rt.update_preset(preset);
    }
    Ok(())
}

#[tauri::command]
fn set_session_dry_run(state: State<'_, AppState>, dry_run: bool) -> Result<(), String> {
    let guard = state.runtime.lock().map_err(|e| e.to_string())?;
    if let Some(rt) = guard.as_ref() {
        rt.set_dry_run(dry_run);
    }
    Ok(())
}

#[tauri::command]
fn trigger_tap_a(state: State<'_, AppState>) -> Result<(), String> {
    let guard = state.runtime.lock().map_err(|e| e.to_string())?;
    if let Some(rt) = guard.as_ref() {
        rt.trigger_tap_a();
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::init();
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
            sniffer: Mutex::new(None),
            logs,
        })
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
            save_user_profile,
            import_user_profile_json,
            list_serial_ports,
            detect_connected_vehicle,
            scan_uds_dids,
            start_sniffer,
            stop_sniffer,
            sync_github_profiles,
            start_session,
            stop_session,
            set_session_dry_run,
            update_active_preset,
            trigger_tap_a
        ])
        .run(tauri::generate_context!())
        .expect("error while running OBD2Joy");
}
