use crate::mapping::engine::OutputFrame;
use crate::mapping::schema::GamepadButton;
use crate::output::{OutputBackend, OutputError};
use log::{info, warn};
use std::collections::BTreeSet;
use std::thread;
use std::time::{Duration, Instant};
use vigem_rust::{BusError, Client, ClientError, Ready, TargetHandle, X360Button, X360Report, Xbox360};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
    VIRTUAL_KEY,
};

pub struct WindowsOutput {
    _client: Option<Client>,
    gamepad: Option<TargetHandle<Xbox360, Ready>>,
    enable_keyboard: bool,
    held_keys: BTreeSet<String>,
}

impl WindowsOutput {
    pub fn new(enable_gamepad: bool, enable_keyboard: bool) -> Result<Self, OutputError> {
        let (client, gamepad) = if enable_gamepad {
            let client = Client::connect().map_err(|e| {
                OutputError::GamepadUnavailable(format!(
                    "Could not connect to ViGEmBus ({e}). Install ViGEmBus or choose keys in Controls."
                ))
            })?;
            let target = client
                .new_x360_target()
                .plug()
                .map_err(|e| OutputError::GamepadUnavailable(format!("ViGEm plug failed: {e}")))?
                .wait_for_ready()
                .map_err(|e| OutputError::GamepadUnavailable(format!("ViGEm ready failed: {e}")))?;
            // ViGEmBus starts the sticks slightly off center. It ignores a report with only zeros,
            // because this is what it has stored, so send a tiny movement first.
            for thumb_lx in [1, 0] {
                let report = X360Report { thumb_lx, ..Default::default() };
                deliver(|| target.update(&report))
                    .map_err(|e| OutputError::GamepadUnavailable(format!("ViGEm start position failed: {e}")))?;
            }
            info!("Connected virtual Xbox 360 controller via ViGEmBus.");
            (Some(client), Some(target))
        } else {
            (None, None)
        };

        Ok(Self {
            _client: client,
            gamepad,
            enable_keyboard,
            held_keys: BTreeSet::new(),
        })
    }

    fn send_vk_scan(key_code: &str, down: bool) -> Result<(), OutputError> {
        let Some((vk, scan)) = map_key_to_win32(key_code) else {
            return Err(OutputError::InjectionFailed(format!("Unsupported key {key_code}")));
        };
        // Send BOTH wVk and wScan with dwFlags = 0 / KEYEVENTF_KEYUP so Parsec's WH_KEYBOARD_LL
        // hook and DirectInput games both receive the key reliably.
        let flags = if down {
            KEYBD_EVENT_FLAGS(0)
        } else {
            KEYEVENTF_KEYUP
        };
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(vk),
                    wScan: scan,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        if unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) } != 1 {
            return Err(OutputError::InjectionFailed("Windows rejected keyboard input.".into()));
        }
        Ok(())
    }
}

/// ViGEmBus drops a report when the system has no read waiting. Send it again for a short time,
/// because a lost release would keep a button pressed.
fn deliver(mut send: impl FnMut() -> Result<(), ClientError>) -> Result<(), ClientError> {
    let deadline = Instant::now() + Duration::from_millis(100);
    loop {
        match send() {
            Err(ClientError::Bus(BusError::TargetNotReady { .. })) if Instant::now() < deadline => {
                thread::sleep(Duration::from_millis(1));
            }
            result => return result,
        }
    }
}

impl OutputBackend for WindowsOutput {
    fn apply(&mut self, frame: &OutputFrame) -> Result<(), OutputError> {
        if let Some(pad) = self.gamepad.as_ref() {
            let mut report = X360Report {
                thumb_lx: frame.left_stick_x,
                thumb_ly: frame.left_stick_y,
                thumb_rx: frame.right_stick_x,
                thumb_ry: frame.right_stick_y,
                left_trigger: frame.left_trigger,
                right_trigger: frame.right_trigger,
                ..X360Report::default()
            };

            for btn in &frame.gamepad_buttons {
                report.buttons.insert(map_x360_button(*btn));
            }
            deliver(|| pad.update(&report)).map_err(|e| OutputError::InjectionFailed(e.to_string()))?;
        }

        if self.enable_keyboard {
            let previous = self.held_keys.clone();
            for key in previous.difference(&frame.keyboard_keys) {
                Self::send_vk_scan(key, false)?;
                self.held_keys.remove(key);
            }
            for key in frame.keyboard_keys.difference(&previous) {
                Self::send_vk_scan(key, true)?;
                self.held_keys.insert(key.clone());
            }
        }

        Ok(())
    }

    fn reset(&mut self) {
        if let Some(pad) = self.gamepad.as_ref() {
            let _ = deliver(|| pad.update(&X360Report::default()));
        }
        for key in self.held_keys.clone() {
            if let Err(e) = Self::send_vk_scan(&key, false) { warn!("{e}"); }
        }
        self.held_keys.clear();
    }
}

impl Drop for WindowsOutput {
    fn drop(&mut self) {
        self.reset();
    }
}

fn map_x360_button(btn: GamepadButton) -> X360Button {
    match btn {
        GamepadButton::A => X360Button::A,
        GamepadButton::B => X360Button::B,
        GamepadButton::X => X360Button::X,
        GamepadButton::Y => X360Button::Y,
        GamepadButton::Lb => X360Button::LEFT_SHOULDER,
        GamepadButton::Rb => X360Button::RIGHT_SHOULDER,
        GamepadButton::Start => X360Button::START,
        GamepadButton::Back => X360Button::BACK,
        GamepadButton::Ls => X360Button::LEFT_THUMB,
        GamepadButton::Rs => X360Button::RIGHT_THUMB,
        GamepadButton::DpadUp => X360Button::DPAD_UP,
        GamepadButton::DpadDown => X360Button::DPAD_DOWN,
        GamepadButton::DpadLeft => X360Button::DPAD_LEFT,
        GamepadButton::DpadRight => X360Button::DPAD_RIGHT,
    }
}

/// Map W3C `KeyboardEvent.code` strings to `(Virtual-Key, Hardware Scan Code)`.
fn map_key_to_win32(code: &str) -> Option<(u16, u16)> {
    KEY_MAP.iter().find(|(name, _)| *name == code).map(|(_, key)| *key)
}

// NumpadEnter is missing, because without the extended flag Windows delivers it as Enter.
pub(super) const KEY_MAP: &[(&str, (u16, u16))] = &[
    ("KeyA", (0x41, 0x1E)),
    ("KeyB", (0x42, 0x30)),
    ("KeyC", (0x43, 0x2E)),
    ("KeyD", (0x44, 0x20)),
    ("KeyE", (0x45, 0x12)),
    ("KeyF", (0x46, 0x21)),
    ("KeyG", (0x47, 0x22)),
    ("KeyH", (0x48, 0x23)),
    ("KeyI", (0x49, 0x17)),
    ("KeyJ", (0x4A, 0x24)),
    ("KeyK", (0x4B, 0x25)),
    ("KeyL", (0x4C, 0x26)),
    ("KeyM", (0x4D, 0x32)),
    ("KeyN", (0x4E, 0x31)),
    ("KeyO", (0x4F, 0x18)),
    ("KeyP", (0x50, 0x19)),
    ("KeyQ", (0x51, 0x10)),
    ("KeyR", (0x52, 0x13)),
    ("KeyS", (0x53, 0x1F)),
    ("KeyT", (0x54, 0x14)),
    ("KeyU", (0x55, 0x16)),
    ("KeyV", (0x56, 0x2F)),
    ("KeyW", (0x57, 0x11)),
    ("KeyX", (0x58, 0x2D)),
    ("KeyY", (0x59, 0x15)),
    ("KeyZ", (0x5A, 0x2C)),
    ("Digit0", (0x30, 0x0B)),
    ("Digit1", (0x31, 0x02)),
    ("Digit2", (0x32, 0x03)),
    ("Digit3", (0x33, 0x04)),
    ("Digit4", (0x34, 0x05)),
    ("Digit5", (0x35, 0x06)),
    ("Digit6", (0x36, 0x07)),
    ("Digit7", (0x37, 0x08)),
    ("Digit8", (0x38, 0x09)),
    ("Digit9", (0x39, 0x0A)),
    ("Space", (0x20, 0x39)),
    ("Enter", (0x0D, 0x1C)),
    ("Escape", (0x1B, 0x01)),
    ("Tab", (0x09, 0x0F)),
    ("ShiftLeft", (0xA0, 0x2A)),
    ("ShiftRight", (0xA1, 0x36)),
    ("ControlLeft", (0xA2, 0x1D)),
    ("AltLeft", (0xA4, 0x38)),
    ("ArrowUp", (0x26, 0x48)),
    ("ArrowDown", (0x28, 0x50)),
    ("ArrowLeft", (0x25, 0x4B)),
    ("ArrowRight", (0x27, 0x4D)),
    ("BracketLeft", (0xDB, 0x1A)),
    ("BracketRight", (0xDD, 0x1B)),
    ("Comma", (0xBC, 0x33)),
    ("Period", (0xBE, 0x34)),
    ("F1", (0x70, 0x3B)),
    ("F2", (0x71, 0x3C)),
    ("F3", (0x72, 0x3D)),
    ("F4", (0x73, 0x3E)),
    ("F5", (0x74, 0x3F)),
    ("F6", (0x75, 0x40)),
    ("F7", (0x76, 0x41)),
    ("F8", (0x77, 0x42)),
    ("F9", (0x78, 0x43)),
    ("F10", (0x79, 0x44)),
    ("F11", (0x7A, 0x57)),
    ("F12", (0x7B, 0x58)),
    ("Minus", (0xBD, 0x0C)),
    ("Equal", (0xBB, 0x0D)),
    ("Semicolon", (0xBA, 0x27)),
    ("Quote", (0xDE, 0x28)),
    ("Backquote", (0xC0, 0x29)),
    ("Backslash", (0xDC, 0x2B)),
    ("Slash", (0xBF, 0x35)),
    ("IntlBackslash", (0xE2, 0x56)),
    ("Backspace", (0x08, 0x0E)),
    ("CapsLock", (0x14, 0x3A)),
    ("ControlRight", (0xA3, 0x1D)),
    ("AltRight", (0xA5, 0x38)),
    ("Insert", (0x2D, 0x52)),
    ("Delete", (0x2E, 0x53)),
    ("Home", (0x24, 0x47)),
    ("End", (0x23, 0x4F)),
    ("PageUp", (0x21, 0x49)),
    ("PageDown", (0x22, 0x51)),
    ("PrintScreen", (0x2C, 0x37)),
    ("ScrollLock", (0x91, 0x46)),
    ("Pause", (0x13, 0x45)),
    ("NumLock", (0x90, 0x45)),
    ("Numpad0", (0x60, 0x52)),
    ("Numpad1", (0x61, 0x4F)),
    ("Numpad2", (0x62, 0x50)),
    ("Numpad3", (0x63, 0x51)),
    ("Numpad4", (0x64, 0x4B)),
    ("Numpad5", (0x65, 0x4C)),
    ("Numpad6", (0x66, 0x4D)),
    ("Numpad7", (0x67, 0x47)),
    ("Numpad8", (0x68, 0x48)),
    ("Numpad9", (0x69, 0x49)),
    ("NumpadDecimal", (0x6E, 0x53)),
    ("NumpadAdd", (0x6B, 0x4E)),
    ("NumpadSubtract", (0x6D, 0x4A)),
    ("NumpadMultiply", (0x6A, 0x37)),
    ("NumpadDivide", (0x6F, 0x35)),
];
