use crate::mapping::engine::OutputFrame;
use crate::output::{create_output_backend, OutputBackend, OutputError};

type Device = Box<dyn OutputBackend>;
type Open = Box<dyn Fn(bool, bool) -> Result<Device, OutputError> + Send>;

/// The virtual controller stays connected for the whole session, because some games look for one
/// only at their start and others pause when it disappears. It rests until the user enables game
/// output. The keyboard exists only while game output is on.
pub(super) struct GameOutput {
    open: Open,
    pad: Option<Device>,
    /// Prevents a new attempt in every cycle. Enabling game output tries again.
    pad_failed: bool,
    keyboard: Option<Device>,
    live: bool,
    pub error: Option<String>,
}

impl Default for GameOutput {
    fn default() -> Self {
        Self {
            open: Box::new(create_output_backend),
            pad: None,
            pad_failed: false,
            keyboard: None,
            live: false,
            error: None,
        }
    }
}

impl GameOutput {
    pub fn live(&self) -> bool {
        self.live
    }

    /// Release every key and control. The controller stays connected.
    pub fn stop(&mut self) {
        if !self.live {
            return;
        }
        self.live = false;
        self.close_keyboard();
        // A controller that does not accept the release must not stay with a pressed button.
        if self.pad.as_mut().is_some_and(|pad| pad.apply(&OutputFrame::default()).is_err()) {
            self.pad = None;
        }
    }

    /// Keep an idle controller connected while the layout uses one.
    pub fn rest(&mut self, uses_pad: bool) -> Result<(), OutputError> {
        self.stop();
        if !uses_pad {
            self.pad = None;
            self.pad_failed = false;
        } else if self.pad.is_none() && !self.pad_failed {
            let pad = (self.open)(true, false);
            self.pad_failed = pad.is_err();
            self.pad = Some(pad?);
        }
        Ok(())
    }

    pub fn send(&mut self, (uses_pad, uses_keyboard): (bool, bool), frame: &OutputFrame) -> Result<(), OutputError> {
        let result = self.apply(uses_pad, uses_keyboard, frame);
        self.live = true;
        if let Err(e) = &result {
            self.stop();
            self.error = Some(format!("Game output stopped. {e}"));
        } else {
            self.error = None;
        }
        result
    }

    pub fn close(&mut self) {
        self.stop();
        self.pad = None;
    }

    fn apply(&mut self, uses_pad: bool, uses_keyboard: bool, frame: &OutputFrame) -> Result<(), OutputError> {
        if !uses_pad && !uses_keyboard {
            return Err(OutputError::InjectionFailed("Give at least one control a key or a controller button.".into()));
        }
        if !uses_pad {
            self.pad = None;
        } else if self.pad.is_none() {
            self.pad = Some((self.open)(true, false)?);
        }
        self.pad_failed = false;
        if !uses_keyboard {
            self.close_keyboard();
        } else if self.keyboard.is_none() {
            self.keyboard = Some((self.open)(false, true)?);
        }
        for device in [&mut self.pad, &mut self.keyboard].into_iter().flatten() {
            device.apply(frame)?;
        }
        Ok(())
    }

    fn close_keyboard(&mut self) {
        if let Some(mut keyboard) = self.keyboard.take() {
            keyboard.reset();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    struct Recorder(&'static str, Arc<Mutex<Vec<String>>>);
    impl OutputBackend for Recorder {
        fn apply(&mut self, frame: &OutputFrame) -> Result<(), OutputError> {
            if frame.left_trigger == 99 {
                return Err(OutputError::InjectionFailed("offline".into()));
            }
            self.1.lock().unwrap().push(format!("{} {}", self.0, frame.left_trigger));
            Ok(())
        }
        fn reset(&mut self) {}
    }
    impl Drop for Recorder {
        fn drop(&mut self) {
            self.1.lock().unwrap().push(format!("{} closed", self.0));
        }
    }

    #[test]
    fn controller_rests_until_enabled_and_stays_connected_until_close() {
        let events = Arc::new(Mutex::new(Vec::new()));
        let log = events.clone();
        let mut output = GameOutput {
            open: Box::new(move |pad, _| {
                let name = if pad { "pad" } else { "keys" };
                log.lock().unwrap().push(format!("{name} opened"));
                Ok(Box::new(Recorder(name, log.clone())))
            }),
            ..Default::default()
        };
        let taken = || std::mem::take(&mut *events.lock().unwrap());
        let frame = |left_trigger| OutputFrame { left_trigger, ..Default::default() };

        output.rest(true).unwrap();
        output.rest(true).unwrap();
        assert_eq!(taken(), ["pad opened"]);
        assert!(!output.live());

        output.send((true, true), &frame(10)).unwrap();
        assert_eq!(taken(), ["keys opened", "pad 10", "keys 10"]);
        assert!(output.live());

        output.stop();
        assert_eq!(taken(), ["keys closed", "pad 0"]);
        assert!(!output.live());

        // A failure returns to the preview and releases the controls.
        output.send((true, false), &frame(10)).unwrap();
        assert!(output.send((true, false), &frame(99)).is_err());
        assert_eq!(taken(), ["pad 10", "pad 0"]);
        assert!(!output.live());
        assert!(output.error.is_some());

        output.close();
        assert_eq!(taken(), ["pad closed"]);
    }
}
