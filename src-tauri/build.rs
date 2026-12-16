fn main() {
    // Capture git commit hash & dirty state for build identity
    let commit = std::process::Command::new("git")
        .args(["rev-parse", "--short", "HEAD"])
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "unknown".to_string());
    println!("cargo:rustc-env=APP_GIT_COMMIT={commit}");
    println!("cargo:rerun-if-changed=../.git/HEAD");

    tauri_build::build();
}
