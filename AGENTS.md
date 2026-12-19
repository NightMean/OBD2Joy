# Project Steering — OBD2Joy

## Branch Layout & Publication
- `main`: Universal cross-OS Tauri v2 (Rust + React/TypeScript) application.
- `legacy-python`: Preserves the original single-file Python/Tkinter v1 script.
- `docs/` is ignored locally via `.git/info/exclude` (private field notes and planning docs stay untracked).

## Core Architectural Invariants
- **Read-only vehicle access:** Enforce one Rust read policy for every profile, including local imports, detection and Discovery. Profile status describes compatibility only. Keep the lightweight PR check in `frontend-and-profiles` aligned with [CONTRIBUTING.md](CONTRIBUTING.md). Use a dismissible controller notice without automatic parking checks.
- **Strict separation of Vehicle Profiles and Control Bindings:** Vehicle profiles under `profiles/` only map raw OBD/UDS/CAN bytes to canonical signal IDs (`steering_angle`, `accelerator`, `brake`, etc.) and support `extends` inheritance. Gamepad/keyboard targets live solely in `presets/` and user presets.
- **Windows Parsec compatibility:** Win32 `SendInput` in `src-tauri/src/output/windows.rs` MUST send both `wVk` and `wScan` with `dwFlags = 0` / `KEYEVENTF_KEYUP` (Parsec ignores `KEYEVENTF_SCANCODE`-only events). Keep the `Tap A (3s)` helper wired in the HUD so users can claim Controller 1 in Parsec.
- **ELM327 Passive CAN (`ATMA`) recovery:** Always drain until the `>` prompt before restarting `ATMA` after `BUFFER FULL` or `STOPPED`.
- **Profile Sync gating:** Never install a remote profile whose `schema_version > SUPPORTED_SCHEMA_VERSION` or `min_app_version > current_app_version`.

## Local Build & CI Budget Notes
- If `F:` is low on disk space, set `CARGO_TARGET_DIR` to a drive with free space (e.g., `%LOCALAPPDATA%\cargo-targets\obd2joy`) when running `cargo test` or `npm run tauri dev`.
- **GitHub Actions free-tier budget:** Keep automatic push/PR CI limited to fast Linux-only checks (`frontend-and-profiles`). Keep heavy Rust/cross-OS matrix jobs (`rust-tests`) manual (`workflow_dispatch`) and releases strictly tag-triggered (`v*`).
