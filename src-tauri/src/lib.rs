use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct AppBuildInfo {
    pub version: &'static str,
    pub git_commit: &'static str,
    pub os: &'static str,
    pub arch: &'static str,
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::init();
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![get_build_info])
        .run(tauri::generate_context!())
        .expect("error while running OBD2Joy");
}
