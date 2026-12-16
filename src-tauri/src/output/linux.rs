use crate::mapping::engine::OutputFrame;
use crate::mapping::schema::GamepadButton;
use crate::output::{OutputBackend, OutputError};
use evdev::{
    uinput::VirtualDeviceBuilder, AbsInfo, AbsoluteAxisType, AttributeSet, EventType, InputEvent,
    Key, UinputAbsSetup,
};
use std::collections::BTreeSet;

pub struct LinuxOutput {
    gamepad: Option<evdev::uinput::VirtualDevice>,
    keyboard: Option<evdev::uinput::VirtualDevice>,
    held_buttons: BTreeSet<GamepadButton>,
    held_keys: BTreeSet<String>,
}

impl LinuxOutput {
    pub fn new(enable_gamepad: bool, enable_keyboard: bool) -> Result<Self, OutputError> {
        let gamepad = if enable_gamepad {
            let mut keys = AttributeSet::<Key>::new();
            for k in [
                Key::BTN_SOUTH,
                Key::BTN_EAST,
                Key::BTN_WEST,
                Key::BTN_NORTH,
                Key::BTN_TL,
                Key::BTN_TR,
                Key::BTN_START,
                Key::BTN_SELECT,
                Key::BTN_THUMBL,
                Key::BTN_THUMBR,
                Key::BTN_DPAD_UP,
                Key::BTN_DPAD_DOWN,
                Key::BTN_DPAD_LEFT,
                Key::BTN_DPAD_RIGHT,
            ] {
                keys.insert(k);
            }
            let stick = AbsInfo::new(0, -32768, 32767, 16, 128, 0);
            let trig = AbsInfo::new(0, 0, 255, 0, 0, 0);

            let dev = VirtualDeviceBuilder::new()
                .map_err(|e| OutputError::GamepadUnavailable(format!("uinput open failed: {e}")))?
                .name("OBD2Joy (Virtual Xbox 360)")
                .with_keys(&keys)
                .map_err(|e| OutputError::GamepadUnavailable(e.to_string()))?
                .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_X, stick))
                .map_err(|e| OutputError::GamepadUnavailable(e.to_string()))?
                .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_Y, stick))
                .map_err(|e| OutputError::GamepadUnavailable(e.to_string()))?
                .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_RX, stick))
                .map_err(|e| OutputError::GamepadUnavailable(e.to_string()))?
                .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_RY, stick))
                .map_err(|e| OutputError::GamepadUnavailable(e.to_string()))?
                .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_Z, trig))
                .map_err(|e| OutputError::GamepadUnavailable(e.to_string()))?
                .with_absolute_axis(&UinputAbsSetup::new(AbsoluteAxisType::ABS_RZ, trig))
                .map_err(|e| OutputError::GamepadUnavailable(e.to_string()))?
                .build()
                .map_err(|e| OutputError::GamepadUnavailable(e.to_string()))?;
            Some(dev)
        } else {
            None
        };

        let keyboard = if enable_keyboard {
            let mut keys = AttributeSet::<Key>::new();
            for code in ALL_LINUX_KEYS {
                keys.insert(*code);
            }
            let dev = VirtualDeviceBuilder::new()
                .map_err(|e| OutputError::KeyboardUnavailable(format!("uinput open failed: {e}")))?
                .name("OBD2Joy (Virtual Keyboard)")
                .with_keys(&keys)
                .map_err(|e| OutputError::KeyboardUnavailable(e.to_string()))?
                .build()
                .map_err(|e| OutputError::KeyboardUnavailable(e.to_string()))?;
            Some(dev)
        } else {
            None
        };

        Ok(Self {
            gamepad,
            keyboard,
            held_buttons: BTreeSet::new(),
            held_keys: BTreeSet::new(),
        })
    }
}

impl OutputBackend for LinuxOutput {
    fn apply(&mut self, frame: &OutputFrame) -> Result<(), OutputError> {
        if let Some(pad) = self.gamepad.as_mut() {
            let mut events = vec![
                InputEvent::new(EventType::ABSOLUTE, AbsoluteAxisType::ABS_X.0, frame.left_stick_x as i32),
                InputEvent::new(EventType::ABSOLUTE, AbsoluteAxisType::ABS_Y.0, frame.left_stick_y as i32),
                InputEvent::new(EventType::ABSOLUTE, AbsoluteAxisType::ABS_RX.0, frame.right_stick_x as i32),
                InputEvent::new(EventType::ABSOLUTE, AbsoluteAxisType::ABS_RY.0, frame.right_stick_y as i32),
                InputEvent::new(EventType::ABSOLUTE, AbsoluteAxisType::ABS_Z.0, frame.left_trigger as i32),
                InputEvent::new(EventType::ABSOLUTE, AbsoluteAxisType::ABS_RZ.0, frame.right_trigger as i32),
            ];
            for btn in frame.gamepad_buttons.difference(&self.held_buttons) {
                events.push(InputEvent::new(EventType::KEY, map_linux_button(*btn).code(), 1));
            }
            for btn in self.held_buttons.difference(&frame.gamepad_buttons) {
                events.push(InputEvent::new(EventType::KEY, map_linux_button(*btn).code(), 0));
            }
            pad.emit(&events)
                .map_err(|e| OutputError::InjectionFailed(e.to_string()))?;
            self.held_buttons = frame.gamepad_buttons.clone();
        }

        if let Some(kbd) = self.keyboard.as_mut() {
            let mut events = Vec::new();
            for key in frame.keyboard_keys.difference(&self.held_keys) {
                if let Some(k) = map_key_to_linux(key) {
                    events.push(InputEvent::new(EventType::KEY, k.code(), 1));
                }
            }
            for key in self.held_keys.difference(&frame.keyboard_keys) {
                if let Some(k) = map_key_to_linux(key) {
                    events.push(InputEvent::new(EventType::KEY, k.code(), 0));
                }
            }
            if !events.is_empty() {
                kbd.emit(&events)
                    .map_err(|e| OutputError::InjectionFailed(e.to_string()))?;
            }
            self.held_keys = frame.keyboard_keys.clone();
        }

        Ok(())
    }

    fn reset(&mut self) {
        let _ = self.apply(&OutputFrame::default());
    }
}

impl Drop for LinuxOutput {
    fn drop(&mut self) {
        self.reset();
    }
}

fn map_linux_button(btn: GamepadButton) -> Key {
    match btn {
        GamepadButton::A => Key::BTN_SOUTH,
        GamepadButton::B => Key::BTN_EAST,
        GamepadButton::X => Key::BTN_WEST,
        GamepadButton::Y => Key::BTN_NORTH,
        GamepadButton::Lb => Key::BTN_TL,
        GamepadButton::Rb => Key::BTN_TR,
        GamepadButton::Start => Key::BTN_START,
        GamepadButton::Back => Key::BTN_SELECT,
        GamepadButton::Ls => Key::BTN_THUMBL,
        GamepadButton::Rs => Key::BTN_THUMBR,
        GamepadButton::DpadUp => Key::BTN_DPAD_UP,
        GamepadButton::DpadDown => Key::BTN_DPAD_DOWN,
        GamepadButton::DpadLeft => Key::BTN_DPAD_LEFT,
        GamepadButton::DpadRight => Key::BTN_DPAD_RIGHT,
    }
}

const ALL_LINUX_KEYS: &[Key] = &[
    Key::KEY_A, Key::KEY_B, Key::KEY_C, Key::KEY_D, Key::KEY_E, Key::KEY_F, Key::KEY_G,
    Key::KEY_H, Key::KEY_I, Key::KEY_J, Key::KEY_K, Key::KEY_L, Key::KEY_M, Key::KEY_N,
    Key::KEY_O, Key::KEY_P, Key::KEY_Q, Key::KEY_R, Key::KEY_S, Key::KEY_T, Key::KEY_U,
    Key::KEY_V, Key::KEY_W, Key::KEY_X, Key::KEY_Y, Key::KEY_Z, Key::KEY_0, Key::KEY_1,
    Key::KEY_2, Key::KEY_3, Key::KEY_4, Key::KEY_5, Key::KEY_6, Key::KEY_7, Key::KEY_8,
    Key::KEY_9, Key::KEY_SPACE, Key::KEY_ENTER, Key::KEY_ESC, Key::KEY_TAB, Key::KEY_LEFTSHIFT,
    Key::KEY_RIGHTSHIFT, Key::KEY_LEFTCTRL, Key::KEY_LEFTALT, Key::KEY_UP, Key::KEY_DOWN,
    Key::KEY_LEFT, Key::KEY_RIGHT, Key::KEY_LEFTBRACE, Key::KEY_RIGHTBRACE, Key::KEY_COMMA,
    Key::KEY_DOT, Key::KEY_F1, Key::KEY_F2, Key::KEY_F3, Key::KEY_F4, Key::KEY_F5, Key::KEY_F6,
    Key::KEY_F7, Key::KEY_F8, Key::KEY_F9, Key::KEY_F10, Key::KEY_F11, Key::KEY_F12,
];

fn map_key_to_linux(code: &str) -> Option<Key> {
    Some(match code {
        "KeyA" => Key::KEY_A, "KeyB" => Key::KEY_B, "KeyC" => Key::KEY_C, "KeyD" => Key::KEY_D,
        "KeyE" => Key::KEY_E, "KeyF" => Key::KEY_F, "KeyG" => Key::KEY_G, "KeyH" => Key::KEY_H,
        "KeyI" => Key::KEY_I, "KeyJ" => Key::KEY_J, "KeyK" => Key::KEY_K, "KeyL" => Key::KEY_L,
        "KeyM" => Key::KEY_M, "KeyN" => Key::KEY_N, "KeyO" => Key::KEY_O, "KeyP" => Key::KEY_P,
        "KeyQ" => Key::KEY_Q, "KeyR" => Key::KEY_R, "KeyS" => Key::KEY_S, "KeyT" => Key::KEY_T,
        "KeyU" => Key::KEY_U, "KeyV" => Key::KEY_V, "KeyW" => Key::KEY_W, "KeyX" => Key::KEY_X,
        "KeyY" => Key::KEY_Y, "KeyZ" => Key::KEY_Z,
        "Digit0" => Key::KEY_0, "Digit1" => Key::KEY_1, "Digit2" => Key::KEY_2, "Digit3" => Key::KEY_3,
        "Digit4" => Key::KEY_4, "Digit5" => Key::KEY_5, "Digit6" => Key::KEY_6, "Digit7" => Key::KEY_7,
        "Digit8" => Key::KEY_8, "Digit9" => Key::KEY_9,
        "Space" => Key::KEY_SPACE, "Enter" => Key::KEY_ENTER, "Escape" => Key::KEY_ESC,
        "Tab" => Key::KEY_TAB, "ShiftLeft" => Key::KEY_LEFTSHIFT, "ShiftRight" => Key::KEY_RIGHTSHIFT,
        "ControlLeft" => Key::KEY_LEFTCTRL, "AltLeft" => Key::KEY_LEFTALT,
        "ArrowUp" => Key::KEY_UP, "ArrowDown" => Key::KEY_DOWN, "ArrowLeft" => Key::KEY_LEFT,
        "ArrowRight" => Key::KEY_RIGHT, "BracketLeft" => Key::KEY_LEFTBRACE,
        "BracketRight" => Key::KEY_RIGHTBRACE, "Comma" => Key::KEY_COMMA, "Period" => Key::KEY_DOT,
        "F1" => Key::KEY_F1, "F2" => Key::KEY_F2, "F3" => Key::KEY_F3, "F4" => Key::KEY_F4,
        "F5" => Key::KEY_F5, "F6" => Key::KEY_F6, "F7" => Key::KEY_F7, "F8" => Key::KEY_F8,
        "F9" => Key::KEY_F9, "F10" => Key::KEY_F10, "F11" => Key::KEY_F11, "F12" => Key::KEY_F12,
        _ => return None,
    })
}
