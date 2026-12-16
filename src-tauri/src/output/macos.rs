use crate::mapping::engine::OutputFrame;
use crate::output::{OutputBackend, OutputError};
use core_graphics::event::{CGEvent, CGEventTapLocation};
use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
use std::collections::BTreeSet;

pub struct MacOsOutput {
    enable_keyboard: bool,
    held_keys: BTreeSet<String>,
}

impl MacOsOutput {
    pub fn new(enable_gamepad: bool, enable_keyboard: bool) -> Result<Self, OutputError> {
        if enable_gamepad && !enable_keyboard {
            return Err(OutputError::GamepadUnavailable(
                "Virtual gamepads are not supported natively on macOS. Switch to a Keyboard preset or Dry-Run mode."
                    .to_string(),
            ));
        }
        Ok(Self {
            enable_keyboard,
            held_keys: BTreeSet::new(),
        })
    }

    fn post_key(code: &str, down: bool) {
        let Some(vk) = map_key_to_macos(code) else {
            return;
        };
        if let Ok(source) = CGEventSource::new(CGEventSourceStateID::HIDSystemState) {
            if let Ok(ev) = CGEvent::new_keyboard_event(source, vk, down) {
                ev.post(CGEventTapLocation::HID);
            }
        }
    }
}

impl OutputBackend for MacOsOutput {
    fn apply(&mut self, frame: &OutputFrame) -> Result<(), OutputError> {
        if self.enable_keyboard {
            for key in frame.keyboard_keys.difference(&self.held_keys) {
                Self::post_key(key, true);
            }
            for key in self.held_keys.difference(&frame.keyboard_keys) {
                Self::post_key(key, false);
            }
            self.held_keys = frame.keyboard_keys.clone();
        }
        Ok(())
    }

    fn reset(&mut self) {
        for key in self.held_keys.clone() {
            Self::post_key(&key, false);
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
    Some(match code {
        "KeyA" => 0x00, "KeyS" => 0x01, "KeyD" => 0x02, "KeyF" => 0x03, "KeyH" => 0x04,
        "KeyG" => 0x05, "KeyZ" => 0x06, "KeyX" => 0x07, "KeyC" => 0x08, "KeyV" => 0x09,
        "KeyB" => 0x0B, "KeyQ" => 0x0C, "KeyW" => 0x0D, "KeyE" => 0x0E, "KeyR" => 0x0F,
        "KeyY" => 0x10, "KeyT" => 0x11, "Digit1" => 0x12, "Digit2" => 0x13, "Digit3" => 0x14,
        "Digit4" => 0x15, "Digit6" => 0x16, "Digit5" => 0x17, "Digit9" => 0x19, "Digit7" => 0x1A,
        "Digit8" => 0x1C, "Digit0" => 0x1D, "BracketRight" => 0x1E, "KeyO" => 0x1F, "KeyU" => 0x20,
        "BracketLeft" => 0x21, "KeyI" => 0x22, "KeyP" => 0x23, "Enter" => 0x24, "KeyL" => 0x25,
        "KeyJ" => 0x26, "KeyK" => 0x28, "Comma" => 0x2B, "KeyN" => 0x2D, "KeyM" => 0x2E,
        "Period" => 0x2F, "Tab" => 0x30, "Space" => 0x31, "Escape" => 0x35,
        "ShiftLeft" => 0x38, "AltLeft" => 0x3A, "ControlLeft" => 0x3B, "ShiftRight" => 0x3C,
        "ArrowLeft" => 0x7B, "ArrowRight" => 0x7C, "ArrowDown" => 0x7D, "ArrowUp" => 0x7E,
        _ => return None,
    })
}
