use crate::mapping::schema::{
    BindingMode, BindingPreset, BindingTarget, GamepadAxis, GamepadButton,
};
use crate::vehicle::decoder::DecodedValue;
use crate::vehicle::schema::VehicleProfile;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Default, Serialize)]
pub struct OutputFrame {
    pub left_stick_x: i16,
    pub left_stick_y: i16,
    pub right_stick_x: i16,
    pub right_stick_y: i16,
    pub left_trigger: u8,
    pub right_trigger: u8,
    pub gamepad_buttons: BTreeSet<GamepadButton>,
    pub keyboard_keys: BTreeSet<String>,
}

impl OutputFrame {
    pub fn uses_gamepad(&self) -> bool {
        self.left_stick_x != 0
            || self.left_stick_y != 0
            || self.right_stick_x != 0
            || self.right_stick_y != 0
            || self.left_trigger != 0
            || self.right_trigger != 0
            || !self.gamepad_buttons.is_empty()
    }
}

pub struct MappingEngine {
    preset: BindingPreset,
    threshold_state: HashMap<String, bool>,
    rotary_prev: HashMap<String, u8>,
    pulse_until: HashMap<String, Instant>,
    tap_a_until: Option<Instant>,
}

impl MappingEngine {
    pub fn new(preset: BindingPreset) -> Self {
        Self {
            preset,
            threshold_state: HashMap::new(),
            rotary_prev: HashMap::new(),
            pulse_until: HashMap::new(),
            tap_a_until: None,
        }
    }

    pub fn set_preset(&mut self, preset: BindingPreset) {
        self.preset = preset;
        self.threshold_state.clear();
        self.pulse_until.clear();
    }

    pub fn preset(&self) -> &BindingPreset {
        &self.preset
    }

    pub fn preset_uses_gamepad(&self) -> bool {
        self.preset.bindings.iter().any(|b| {
            b.enabled
                && matches!(
                    b.target,
                    BindingTarget::GamepadAxis { .. } | BindingTarget::GamepadButton { .. }
                )
        })
    }

    pub fn preset_uses_keyboard(&self) -> bool {
        self.preset
            .bindings
            .iter()
            .any(|b| b.enabled && matches!(b.target, BindingTarget::KeyboardKey { .. }))
    }

    /// Hold Xbox 360 A button briefly (used to claim Controller 1 in Parsec).
    pub fn trigger_tap_a(&mut self, duration_ms: u64) {
        self.tap_a_until = Some(Instant::now() + Duration::from_millis(duration_ms));
    }

    pub fn evaluate(
        &mut self,
        values: &BTreeMap<String, DecodedValue>,
        profile: &VehicleProfile,
        now: Instant,
    ) -> OutputFrame {
        let mut frame = OutputFrame::default();

        for rule in &self.preset.bindings {
            if !rule.enabled {
                continue;
            }
            let Some(val) = values.get(&rule.signal) else {
                continue;
            };
            let range = profile.signals.get(&rule.signal).and_then(|s| s.range.as_ref());

            match rule.mode {
                BindingMode::BipolarAxis => {
                    if let DecodedValue::Analog(v) = *val {
                        let max_abs = rule
                            .max_override
                            .or_else(|| range.and_then(|r| r.max))
                            .unwrap_or(180.0)
                            .abs()
                            .max(1e-6);
                        let dz = rule
                            .deadzone
                            .or_else(|| range.and_then(|r| r.deadzone))
                            .unwrap_or(0.0);
                        let norm = map_bipolar(v, max_abs, dz, rule.invert, rule.curve);
                        if let BindingTarget::GamepadAxis { axis } = rule.target {
                            apply_bipolar_axis(&mut frame, axis, norm);
                        }
                    }
                }
                BindingMode::UnipolarAxis => {
                    if let DecodedValue::Analog(v) = *val {
                        let min_v = rule
                            .min_override
                            .or_else(|| range.and_then(|r| r.min))
                            .unwrap_or(0.0);
                        let max_v = rule
                            .max_override
                            .or_else(|| range.and_then(|r| r.max))
                            .unwrap_or(100.0);
                        let dz = rule
                            .deadzone
                            .or_else(|| range.and_then(|r| r.deadzone))
                            .unwrap_or(0.0);
                        let norm = map_unipolar(v, min_v, max_v, dz, rule.invert, rule.curve);
                        if let BindingTarget::GamepadAxis { axis } = rule.target {
                            apply_unipolar_axis(&mut frame, axis, norm);
                        }
                    }
                }
                BindingMode::DigitalHold => {
                    if let DecodedValue::Digital(active) = *val {
                        let pressed = if rule.invert { !active } else { active };
                        if pressed {
                            apply_digital_target(&mut frame, &rule.target);
                        }
                    }
                }
                BindingMode::ThresholdHigh => {
                    if let DecodedValue::Analog(v) = *val {
                        let thresh = rule.threshold.unwrap_or(50.0);
                        let hyst = rule.hysteresis.unwrap_or(0.0).abs();
                        let prev = *self.threshold_state.get(&rule.id).unwrap_or(&false);
                        let active = if prev {
                            v >= (thresh - hyst)
                        } else {
                            v >= thresh
                        };
                        self.threshold_state.insert(rule.id.clone(), active);
                        if active {
                            apply_digital_target(&mut frame, &rule.target);
                        }
                    }
                }
                BindingMode::ThresholdLow => {
                    if let DecodedValue::Analog(v) = *val {
                        let thresh = rule.threshold.unwrap_or(-50.0);
                        let hyst = rule.hysteresis.unwrap_or(0.0).abs();
                        let prev = *self.threshold_state.get(&rule.id).unwrap_or(&false);
                        let active = if prev {
                            v <= (thresh + hyst)
                        } else {
                            v <= thresh
                        };
                        self.threshold_state.insert(rule.id.clone(), active);
                        if active {
                            apply_digital_target(&mut frame, &rule.target);
                        }
                    }
                }
                BindingMode::RotaryInc | BindingMode::RotaryDec => {
                    if let DecodedValue::RotaryRaw(raw) = *val {
                        if let Some(&prev) = self.rotary_prev.get(&rule.signal) {
                            if raw != prev {
                                let diff = raw.wrapping_sub(prev);
                                let is_inc = diff < 128;
                                let matched = (rule.mode == BindingMode::RotaryInc && is_inc)
                                    || (rule.mode == BindingMode::RotaryDec && !is_inc);
                                if matched {
                                    let ms = rule.pulse_ms.unwrap_or(80);
                                    self.pulse_until
                                        .insert(rule.id.clone(), now + Duration::from_millis(ms));
                                }
                            }
                        }
                        self.rotary_prev.insert(rule.signal.clone(), raw);
                    }
                    if let Some(&until) = self.pulse_until.get(&rule.id) {
                        if now < until {
                            apply_digital_target(&mut frame, &rule.target);
                        } else {
                            self.pulse_until.remove(&rule.id);
                        }
                    }
                }
            }
        }

        if let Some(until) = self.tap_a_until {
            if now < until {
                frame.gamepad_buttons.insert(GamepadButton::A);
            } else {
                self.tap_a_until = None;
            }
        }

        frame
    }
}

fn map_bipolar(val: f64, max_abs: f64, deadzone: f64, invert: bool, curve: f64) -> f64 {
    if val.abs() <= deadzone {
        return 0.0;
    }
    let sign = if val < 0.0 { -1.0 } else { 1.0 };
    let effective = val.abs() - deadzone;
    let span = (max_abs - deadzone).max(1e-6);
    let mut mag = (effective / span).clamp(0.0, 1.0);
    if (curve - 1.0).abs() > 1e-3 && curve > 0.0 {
        mag = mag.powf(curve);
    }
    let mut out = mag * sign;
    if invert {
        out = -out;
    }
    out.clamp(-1.0, 1.0)
}

fn map_unipolar(
    val: f64,
    min_v: f64,
    max_v: f64,
    deadzone: f64,
    invert: bool,
    curve: f64,
) -> f64 {
    let start = min_v + deadzone;
    if val <= start {
        return if invert { 1.0 } else { 0.0 };
    }
    let span = (max_v - start).max(1e-6);
    let mut mag = ((val - start) / span).clamp(0.0, 1.0);
    if (curve - 1.0).abs() > 1e-3 && curve > 0.0 {
        mag = mag.powf(curve);
    }
    if invert {
        1.0 - mag
    } else {
        mag
    }
}

fn apply_bipolar_axis(frame: &mut OutputFrame, axis: GamepadAxis, norm: f64) {
    let v = (norm * 32767.0).round().clamp(-32768.0, 32767.0) as i16;
    match axis {
        GamepadAxis::LeftStickX => frame.left_stick_x = v,
        GamepadAxis::LeftStickY => frame.left_stick_y = v,
        GamepadAxis::RightStickX => frame.right_stick_x = v,
        GamepadAxis::RightStickY => frame.right_stick_y = v,
        GamepadAxis::LeftTrigger => {
            frame.left_trigger = (norm.max(0.0) * 255.0).round().clamp(0.0, 255.0) as u8;
        }
        GamepadAxis::RightTrigger => {
            frame.right_trigger = (norm.max(0.0) * 255.0).round().clamp(0.0, 255.0) as u8;
        }
    }
}

fn apply_unipolar_axis(frame: &mut OutputFrame, axis: GamepadAxis, norm: f64) {
    match axis {
        GamepadAxis::LeftTrigger => {
            frame.left_trigger = (norm * 255.0).round().clamp(0.0, 255.0) as u8;
        }
        GamepadAxis::RightTrigger => {
            frame.right_trigger = (norm * 255.0).round().clamp(0.0, 255.0) as u8;
        }
        other => apply_bipolar_axis(frame, other, norm * 2.0 - 1.0),
    }
}

fn apply_digital_target(frame: &mut OutputFrame, target: &BindingTarget) {
    match target {
        BindingTarget::GamepadButton { button } => {
            frame.gamepad_buttons.insert(*button);
        }
        BindingTarget::KeyboardKey { key } => {
            frame.keyboard_keys.insert(key.clone());
        }
        BindingTarget::GamepadAxis { axis } => {
            apply_unipolar_axis(frame, *axis, 1.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vehicle::loader::{ProfileLayer, ProfileRepository};
    use std::path::Path;

    fn load_octavia() -> VehicleProfile {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
        let mut repo = ProfileRepository::new();
        repo.load_dir(&dir, ProfileLayer::Bundled).unwrap();
        repo.resolve("vag/skoda_octavia_mk3").unwrap().profile
    }

    fn load_preset(name: &str) -> BindingPreset {
        let p = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../presets")
            .join(format!("{name}.json"));
        serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
    }

    #[test]
    fn evaluates_hybrid_preset_with_analog_wheel_and_keyboard_pedals() {
        let profile = load_octavia();
        let preset = load_preset("hybrid_sim");
        let mut engine = MappingEngine::new(preset);

        let mut vals = BTreeMap::new();
        vals.insert("steering_angle".to_string(), DecodedValue::Analog(-91.0));
        vals.insert("accelerator".to_string(), DecodedValue::Analog(40.0));
        vals.insert("brake".to_string(), DecodedValue::Analog(0.2));

        let frame = engine.evaluate(&vals, &profile, Instant::now());
        assert!(frame.left_stick_x < -15000, "expected negative left stick X");
        assert!(frame.keyboard_keys.contains("KeyW"));
        assert!(!frame.keyboard_keys.contains("KeyS"));
    }

    #[test]
    fn hysteresis_prevents_wasd_key_chatter() {
        let profile = load_octavia();
        let preset = load_preset("keyboard_wasd");
        let mut engine = MappingEngine::new(preset);
        let now = Instant::now();

        let mut vals = BTreeMap::new();
        // Cross +40 deg threshold -> KeyD turns ON
        vals.insert("steering_angle".to_string(), DecodedValue::Analog(42.0));
        let f1 = engine.evaluate(&vals, &profile, now);
        assert!(f1.keyboard_keys.contains("KeyD"));

        // Drop to +38 deg (still above 40 - 4 = 36) -> KeyD stays ON
        vals.insert("steering_angle".to_string(), DecodedValue::Analog(38.0));
        let f2 = engine.evaluate(&vals, &profile, now);
        assert!(f2.keyboard_keys.contains("KeyD"));

        // Drop below 36 -> KeyD turns OFF
        vals.insert("steering_angle".to_string(), DecodedValue::Analog(35.0));
        let f3 = engine.evaluate(&vals, &profile, now);
        assert!(!f3.keyboard_keys.contains("KeyD"));
    }

    #[test]
    fn tap_a_claims_controller_temporarily() {
        let profile = load_octavia();
        let preset = load_preset("xbox360_default");
        let mut engine = MappingEngine::new(preset);
        let now = Instant::now();
        engine.trigger_tap_a(200);

        let f1 = engine.evaluate(&BTreeMap::new(), &profile, now);
        assert!(f1.gamepad_buttons.contains(&GamepadButton::A));

        let f2 = engine.evaluate(
            &BTreeMap::new(),
            &profile,
            now + Duration::from_millis(250),
        );
        assert!(!f2.gamepad_buttons.contains(&GamepadButton::A));
    }
}
