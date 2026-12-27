#[cfg(target_os = "linux")]
pub mod linux;
#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(target_os = "windows")]
pub mod windows;

use crate::mapping::engine::OutputFrame;
use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Clone, Serialize)]
pub struct PlatformCapabilities {
    pub os: &'static str,
    pub supports_gamepad: bool,
    pub supports_keyboard: bool,
    pub keyboard_codes: Vec<&'static str>,
    pub gamepad_note: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PrereqStatus {
    Ready,
    Missing,
    Unavailable,
    Info,
}

#[derive(Debug, Clone, Serialize)]
pub struct PrerequisiteItem {
    pub id: String,
    pub name: String,
    pub status: PrereqStatus,
    pub detail: String,
    pub action_label: Option<String>,
    pub action_url: Option<String>,
    pub required_for: String,
}

#[derive(Debug, Error)]
pub enum OutputError {
    #[error("Virtual gamepad driver unavailable: {0}")]
    GamepadUnavailable(String),
    #[error("Keyboard output unavailable: {0}")]
    KeyboardUnavailable(String),
    #[error("Output injection failed: {0}")]
    InjectionFailed(String),
}

pub trait OutputBackend: Send {
    fn apply(&mut self, frame: &OutputFrame) -> Result<(), OutputError>;
    fn reset(&mut self);
}

pub fn platform_capabilities() -> PlatformCapabilities {
    #[cfg(target_os = "windows")]
    {
        PlatformCapabilities {
            os: "windows",
            keyboard_codes: windows::KEY_MAP.iter().map(|(name, _)| *name).collect(),
            supports_gamepad: true,
            supports_keyboard: true,
            gamepad_note: Some("Requires ViGEmBus driver for virtual Xbox 360 mode.".to_string()),
        }
    }
    #[cfg(target_os = "linux")]
    {
        PlatformCapabilities {
            os: "linux",
            keyboard_codes: linux::KEY_MAP.iter().map(|(name, _)| *name).collect(),
            supports_gamepad: true,
            supports_keyboard: true,
            gamepad_note: Some(
                "Uses native Linux kernel uinput (requires /dev/uinput write permission)."
                    .to_string(),
            ),
        }
    }
    #[cfg(target_os = "macos")]
    {
        PlatformCapabilities {
            os: "macos",
            keyboard_codes: macos::KEY_MAP.iter().map(|(name, _)| *name).collect(),
            supports_gamepad: false,
            supports_keyboard: true,
            gamepad_note: Some(
                "macOS blocks user-space virtual gamepads without a signed DriverKit extension. Use Keyboard mode or Preview mode."
                    .to_string(),
            ),
        }
    }
}

/// Inspect only external OS drivers/permissions that the user may need to install or enable.
/// Built-in features (serial transport, Windows SendInput, bundled profiles) are omitted.
pub fn check_prerequisites() -> Vec<PrerequisiteItem> {
    let mut items = Vec::new();

    #[cfg(target_os = "windows")]
    {
        let vigem_ok = vigem_rust::Client::connect().is_ok();
        items.push(if vigem_ok {
            PrerequisiteItem {
                id: "vigembus".to_string(),
                name: "ViGEmBus Virtual Controller Driver".to_string(),
                status: PrereqStatus::Ready,
                detail: "Installed and ready for virtual Xbox 360 controller output.".to_string(),
                action_label: None,
                action_url: None,
                required_for: "Xbox 360 & Hybrid modes".to_string(),
            }
        } else {
            PrerequisiteItem {
                id: "vigembus".to_string(),
                name: "ViGEmBus Virtual Controller Driver".to_string(),
                status: PrereqStatus::Missing,
                detail: "Required to emulate an Xbox 360 controller on Windows. Keyboard mode works without it.".to_string(),
                action_label: Some("Download ViGEmBus".to_string()),
                action_url: Some("https://github.com/nefarius/ViGEmBus/releases".to_string()),
                required_for: "Xbox 360 & Hybrid modes".to_string(),
            }
        });
    }

    #[cfg(target_os = "linux")]
    {
        let uinput_writable = std::fs::OpenOptions::new()
            .write(true)
            .open("/dev/uinput")
            .is_ok();
        items.push(if uinput_writable {
            PrerequisiteItem {
                id: "linux_uinput".to_string(),
                name: "Linux uinput Permission (/dev/uinput)".to_string(),
                status: PrereqStatus::Ready,
                detail: "Writable for native Xbox 360 controller and keyboard output.".to_string(),
                action_label: None,
                action_url: None,
                required_for: "Gamepad & Keyboard modes".to_string(),
            }
        } else {
            PrerequisiteItem {
                id: "linux_uinput".to_string(),
                name: "Linux uinput Permission (/dev/uinput)".to_string(),
                status: PrereqStatus::Missing,
                detail: "Grant your user write access to /dev/uinput via a udev rule, then log out and back in.".to_string(),
                action_label: None,
                action_url: None,
                required_for: "Gamepad & Keyboard modes".to_string(),
            }
        });
    }

    #[cfg(target_os = "macos")]
    {
        items.push(PrerequisiteItem {
            id: "macos_accessibility".to_string(),
            name: "macOS Accessibility Permission".to_string(),
            // Not "missing": the first attempt to enable output opens the macOS request.
            status: if macos::accessibility_allowed(false) { PrereqStatus::Ready } else { PrereqStatus::Info },
            detail: "Allow OBD2Joy in System Settings > Privacy & Security > Accessibility for keyboard output. Native virtual gamepads are not supported on macOS.".to_string(),
            action_label: None,
            action_url: None,
            required_for: "Keyboard mode".to_string(),
        });
    }

    items
}

pub fn create_output_backend(
    enable_gamepad: bool,
    enable_keyboard: bool,
) -> Result<Box<dyn OutputBackend>, OutputError> {
    if !enable_gamepad && !enable_keyboard {
        return Err(OutputError::InjectionFailed("Enable at least one control binding.".into()));
    }

    #[cfg(target_os = "windows")]
    {
        Ok(Box::new(windows::WindowsOutput::new(
            enable_gamepad,
            enable_keyboard,
        )?))
    }

    #[cfg(target_os = "linux")]
    {
        Ok(Box::new(linux::LinuxOutput::new(
            enable_gamepad,
            enable_keyboard,
        )?))
    }

    #[cfg(target_os = "macos")]
    {
        Ok(Box::new(macos::MacOsOutput::new(
            enable_gamepad,
            enable_keyboard,
        )?))
    }
}
