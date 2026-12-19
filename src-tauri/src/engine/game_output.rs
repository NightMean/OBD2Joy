use crate::mapping::engine::OutputFrame;
use crate::output::{create_output_backend, OutputBackend, OutputError};

/// A live session owns a real output device. Preview owns none.
#[derive(Default)]
pub(super) struct GameOutput {
    device: Option<Box<dyn OutputBackend>>,
    targets: (bool, bool),
    pub error: Option<String>,
}

impl GameOutput {
    pub fn live(&self) -> bool {
        self.device.is_some()
    }

    pub fn stop(&mut self) {
        if let Some(mut device) = self.device.take() {
            device.reset();
        }
    }

    pub fn send(&mut self, targets: (bool, bool), frame: &OutputFrame) -> Result<(), OutputError> {
        if self.targets != targets {
            self.stop();
        }
        let result = self.apply(targets, frame);
        if let Err(e) = &result {
            self.stop();
            self.error = Some(format!("Game output stopped. {e}"));
        } else {
            self.error = None;
        }
        result
    }

    fn apply(&mut self, targets: (bool, bool), frame: &OutputFrame) -> Result<(), OutputError> {
        if self.device.is_none() {
            self.device = Some(create_output_backend(targets.0, targets.1)?);
            self.targets = targets;
        }
        self.device.as_mut().expect("opened output").apply(frame)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    };

    struct Device(Arc<AtomicBool>);
    impl OutputBackend for Device {
        fn apply(&mut self, frame: &OutputFrame) -> Result<(), OutputError> {
            if frame.left_trigger != 0 {
                return Err(OutputError::InjectionFailed("offline".into()));
            }
            Ok(())
        }
        fn reset(&mut self) {
            self.0.store(true, Ordering::Relaxed);
        }
    }

    #[test]
    fn failed_output_releases_device_and_returns_to_preview() {
        let released = Arc::new(AtomicBool::new(false));
        let targets = (true, false);
        let mut output = GameOutput {
            device: Some(Box::new(Device(released.clone()))),
            targets,
            error: None,
        };
        let mut frame = OutputFrame::default();
        output.send(targets, &frame).unwrap();
        assert!(output.live());
        frame.left_trigger = 10;
        assert!(output.send(targets, &frame).is_err());
        assert!(released.load(Ordering::Relaxed));
        assert!(!output.live());
        assert!(output.error.is_some());
        assert!(output.send((false, false), &frame).is_err());
        assert!(!output.live());
    }
}
