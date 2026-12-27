use crate::mapping::engine::OutputFrame;
use crate::output::{OutputBackend, OutputError};
use core_foundation::base::TCFType;
use core_foundation::boolean::CFBoolean;
use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
use core_foundation::string::{CFString, CFStringRef};
use core_graphics::event::{CGEvent, CGEventTapLocation};
use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
use std::collections::BTreeSet;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    static kAXTrustedCheckOptionPrompt: CFStringRef;
    fn AXIsProcessTrustedWithOptions(options: CFDictionaryRef) -> u8;
}

/// macOS drops keyboard events without an error when this permission is missing.
pub(super) fn accessibility_allowed(ask: bool) -> bool {
    // SAFETY: the constant is a valid CFString, and the options live until the call returns.
    unsafe {
        let key = CFString::wrap_under_get_rule(kAXTrustedCheckOptionPrompt);
        let options = CFDictionary::from_CFType_pairs(&[(key, CFBoolean::from(ask))]);
        AXIsProcessTrustedWithOptions(options.as_concrete_TypeRef()) != 0
    }
}

pub struct MacOsOutput {
    enable_keyboard: bool,
    held_keys: BTreeSet<String>,
}

impl MacOsOutput {
    pub fn new(enable_gamepad: bool, enable_keyboard: bool) -> Result<Self, OutputError> {
        if enable_gamepad {
            return Err(OutputError::GamepadUnavailable(
                "Virtual gamepads are not supported natively on macOS. Switch to a Keyboard preset or Dry-Run mode."
                    .to_string(),
            ));
        }
        if enable_keyboard && !accessibility_allowed(true) {
            return Err(OutputError::KeyboardUnavailable(
                "Allow OBD2Joy in System Settings > Privacy & Security > Accessibility. Then enable output again. Restart the app if this message returns."
                    .to_string(),
            ));
        }
        Ok(Self {
            enable_keyboard,
            held_keys: BTreeSet::new(),
        })
    }

    fn post_key(code: &str, down: bool) -> Result<(), OutputError> {
        let vk = map_key_to_macos(code)
            .ok_or_else(|| OutputError::InjectionFailed(format!("Unsupported key {code}")))?;
        let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState)
            .map_err(|_| OutputError::KeyboardUnavailable("Cannot open keyboard event source.".into()))?;
        let event = CGEvent::new_keyboard_event(source, vk, down)
            .map_err(|_| OutputError::InjectionFailed("Cannot create keyboard event.".into()))?;
        event.post(CGEventTapLocation::HID);
        Ok(())
    }
}

impl OutputBackend for MacOsOutput {
    fn apply(&mut self, frame: &OutputFrame) -> Result<(), OutputError> {
        if self.enable_keyboard {
            let previous = self.held_keys.clone();
            for key in previous.difference(&frame.keyboard_keys) {
                Self::post_key(key, false)?;
                self.held_keys.remove(key);
            }
            for key in frame.keyboard_keys.difference(&previous) {
                Self::post_key(key, true)?;
                self.held_keys.insert(key.clone());
            }
        }
        Ok(())
    }

    fn reset(&mut self) {
        for key in self.held_keys.clone() {
            if let Err(e) = Self::post_key(&key, false) { log::warn!("{e}"); }
        }
        self.held_keys.clear();
    }
}

impl Drop for MacOsOutput {
    fn drop(&mut self) {
        self.reset();
    }
}

fn map_key_to_macos(code: &str) -> Option<u16> {
    KEY_MAP.iter().find(|(name, _)| *name == code).map(|(_, key)| *key)
}

pub(super) const KEY_MAP: &[(&str, u16)] = &[
    ("KeyA", 0x00),
    ("KeyS", 0x01),
    ("KeyD", 0x02),
    ("KeyF", 0x03),
    ("KeyH", 0x04),
    ("KeyG", 0x05),
    ("KeyZ", 0x06),
    ("KeyX", 0x07),
    ("KeyC", 0x08),
    ("KeyV", 0x09),
    ("KeyB", 0x0B),
    ("KeyQ", 0x0C),
    ("KeyW", 0x0D),
    ("KeyE", 0x0E),
    ("KeyR", 0x0F),
    ("KeyY", 0x10),
    ("KeyT", 0x11),
    ("Digit1", 0x12),
    ("Digit2", 0x13),
    ("Digit3", 0x14),
    ("Digit4", 0x15),
    ("Digit6", 0x16),
    ("Digit5", 0x17),
    ("Digit9", 0x19),
    ("Digit7", 0x1A),
    ("Digit8", 0x1C),
    ("Digit0", 0x1D),
    ("BracketRight", 0x1E),
    ("KeyO", 0x1F),
    ("KeyU", 0x20),
    ("BracketLeft", 0x21),
    ("KeyI", 0x22),
    ("KeyP", 0x23),
    ("Enter", 0x24),
    ("KeyL", 0x25),
    ("KeyJ", 0x26),
    ("KeyK", 0x28),
    ("Comma", 0x2B),
    ("KeyN", 0x2D),
    ("KeyM", 0x2E),
    ("Period", 0x2F),
    ("Tab", 0x30),
    ("Space", 0x31),
    ("Escape", 0x35),
    ("ShiftLeft", 0x38),
    ("AltLeft", 0x3A),
    ("ControlLeft", 0x3B),
    ("ShiftRight", 0x3C),
    ("ArrowLeft", 0x7B),
    ("ArrowRight", 0x7C),
    ("ArrowDown", 0x7D),
    ("ArrowUp", 0x7E),
];
