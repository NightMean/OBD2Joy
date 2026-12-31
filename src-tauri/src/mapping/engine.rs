use crate::mapping::schema::{
    BindingMode, BindingPreset, BindingRule, BindingTarget, GamepadAxis, GamepadButton,
};
use crate::vehicle::decoder::DecodedValue;
use crate::vehicle::schema::{SignalDecode, SignalKind, VehicleProfile};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::time::{Duration, Instant};

/// Long enough for a game to see it, and short enough not to count as a held key.
const PRESS_MS: u64 = 120;
/// A module can miss a reply. After a longer gap, for example without the ignition, the state counts as new.
const SHORT_GAP: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Default, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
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
    /// The last state of a switch or a dial, and when it was read.
    last_state: HashMap<String, (u16, Instant)>,
    pulse_until: HashMap<String, Instant>,
    tap_a_until: Option<Instant>,
}

impl BindingRule {
    fn available(&self, profile: &VehicleProfile) -> bool {
        let Some(signal) = profile.signals.get(&self.signal) else {
            return false;
        };
        if !self.enabled || !signal.enabled {
            return false;
        }
        match self.mode {
            BindingMode::SelectorHold => self.selector_value(profile).is_some(),
            BindingMode::DigitalHold => signal.kind == SignalKind::Digital,
            BindingMode::OnChange => {
                matches!(signal.kind, SignalKind::Digital | SignalKind::Selector)
                    && !matches!(self.target, BindingTarget::GamepadAxis { .. })
            }
            BindingMode::RotaryInc | BindingMode::RotaryDec => signal.kind == SignalKind::Rotary,
            _ => signal.kind == SignalKind::Analog,
        }
    }

    fn selector_value(&self, profile: &VehicleProfile) -> Option<u16> {
        if matches!(self.target, BindingTarget::GamepadAxis { .. }) {
            return None;
        }
        let id = self.position.as_deref()?;
        let SignalDecode::Selector { positions, .. } = &profile.signals.get(&self.signal)?.decode
        else {
            return None;
        };
        positions.iter().find(|p| p.id == id).map(|p| p.value)
    }
}

impl MappingEngine {
    pub fn new(preset: BindingPreset) -> Self {
        Self {
            preset,
            threshold_state: HashMap::new(),
            rotary_prev: HashMap::new(),
            last_state: HashMap::new(),
            pulse_until: HashMap::new(),
            tap_a_until: None,
        }
    }

    pub fn set_preset(&mut self, preset: BindingPreset) {
        self.preset = preset;
        self.reset_inputs();
    }

    pub fn reset_inputs(&mut self) {
        self.tap_a_until = None;
        self.rotary_prev.clear();
        self.last_state.clear();
        self.threshold_state.clear();
        self.pulse_until.clear();
    }

    /// Whether the layout uses this input.
    pub fn uses(&self, signal: &str, profile: &VehicleProfile) -> bool {
        self.preset.bindings.iter().any(|rule| rule.signal == signal && rule.available(profile))
    }

    pub fn input_status(
        &self,
        profile: &VehicleProfile,
        values: &BTreeMap<String, DecodedValue>,
    ) -> ((bool, bool), bool) {
        let (mut gamepad, mut keyboard, mut responding) = (false, false, false);
        for rule in self.preset.bindings.iter().filter(|r| r.available(profile)) {
            match rule.target {
                BindingTarget::KeyboardKey { .. } => keyboard = true,
                _ => gamepad = true,
            }
            responding |= values.contains_key(&rule.signal);
        }
        ((gamepad, keyboard), responding)
    }

    /// Hold Xbox 360 A button briefly (used to claim Controller 1 in Parsec).
    pub fn trigger_tap_a(&mut self, duration_ms: u64) {
        self.tap_a_until = Some(Instant::now() + Duration::from_millis(duration_ms));
    }

    /// Whether a short press is over, so that its key must be released.
    pub fn press_ended(&self, now: Instant) -> bool {
        self.pulse_until.values().chain(&self.tap_a_until).any(|until| now >= *until)
    }

    pub fn evaluate(
        &mut self,
        values: &BTreeMap<String, DecodedValue>,
        profile: &VehicleProfile,
        now: Instant,
    ) -> OutputFrame {
        let mut frame = OutputFrame::default();

        for rule in &self.preset.bindings {
            if !rule.available(profile) {
                continue;
            }
            let Some(val) = values.get(&rule.signal) else {
                self.threshold_state.remove(&rule.id);
                self.rotary_prev.remove(&rule.id);
                self.pulse_until.remove(&rule.id);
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
                        // An input without negative values, such as a pedal, rests at its minimum.
                        let base = rule
                            .min_override
                            .or_else(|| range.and_then(|r| r.min))
                            .unwrap_or(0.0)
                            .max(0.0);
                        let v = if base > 0.0 { (v - base).max(0.0) } else { v };
                        // The left side can have its own angle. A layout with only one angle uses it for both.
                        let left = rule
                            .min_override
                            .or_else(|| range.and_then(|r| r.min).filter(|_| rule.max_override.is_none()))
                            .filter(|min| *min < 0.0)
                            .map_or(max_abs, f64::abs);
                        let full = if v < 0.0 { left } else { max_abs - base };
                        let norm = map_bipolar(v, full, dz, rule.invert, rule.curve);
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
                BindingMode::SelectorHold | BindingMode::DigitalHold | BindingMode::OnChange => {
                    let state = match *val {
                        DecodedValue::Digital(on) => u16::from(on),
                        DecodedValue::Selector(code) => code,
                        _ => continue,
                    };
                    let active = match rule.mode {
                        BindingMode::SelectorHold => rule.selector_value(profile) == Some(state),
                        BindingMode::DigitalHold => (state == 1) != rule.invert,
                        _ => true,
                    };
                    let pressed = if !rule.hold || rule.mode == BindingMode::OnChange {
                        let before = self.last_state.insert(rule.id.clone(), (state, now));
                        let changed = before.is_some_and(|(old, seen)| old != state && now.duration_since(seen) <= SHORT_GAP);
                        if changed && active {
                            let ms = rule.pulse_ms.unwrap_or(PRESS_MS);
                            if let Some(end) = now.checked_add(Duration::from_millis(ms)) {
                                self.pulse_until.insert(rule.id.clone(), end);
                            }
                        }
                        still_pressed(&mut self.pulse_until, &rule.id, now)
                    } else {
                        active
                    };
                    if pressed {
                        apply_digital_target(&mut frame, &rule.target);
                    }
                }
                BindingMode::ThresholdHigh => {
                    if let DecodedValue::Analog(v) = *val {
                        let thresh = rule.threshold.unwrap_or(50.0);
                        let hyst = rule.hysteresis.unwrap_or(0.0).abs();
                        let prev = *self.threshold_state.get(&rule.id).unwrap_or(&false);
                        let rest = range.and_then(|r| r.rest.or(r.min));
                        let active = if prev {
                            v >= release_point(thresh, thresh - hyst, rest)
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
                        let rest = range.and_then(|r| r.rest.or(r.max));
                        let active = if prev {
                            v <= release_point(thresh, thresh + hyst, rest)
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
                    if let (DecodedValue::RotaryRaw(raw), SignalDecode::RotaryCounter { pulse_ms, .. }) =
                        (*val, &profile.signals[&rule.signal].decode)
                    {
                        // Each direction must see the previous sample, regardless of binding order.
                        if let Some(prev) = self.rotary_prev.insert(rule.id.clone(), raw) {
                            if raw != prev {
                                let diff = raw.wrapping_sub(prev);
                                let is_inc = diff < 128;
                                let matched = (rule.mode == BindingMode::RotaryInc && is_inc)
                                    || (rule.mode == BindingMode::RotaryDec && !is_inc);
                                if matched {
                                    let ms = rule.pulse_ms.unwrap_or(*pulse_ms);
                                    if let Some(end) = now.checked_add(Duration::from_millis(ms)) {
                                        self.pulse_until.insert(rule.id.clone(), end);
                                    }
                                }
                            }
                        }
                    }
                    if still_pressed(&mut self.pulse_until, &rule.id, now) {
                        apply_digital_target(&mut frame, &rule.target);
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

fn still_pressed(pulse_until: &mut HashMap<String, Instant>, id: &str, now: Instant) -> bool {
    let pressed = pulse_until.get(id).is_some_and(|until| now < *until);
    if !pressed {
        pulse_until.remove(id);
    }
    pressed
}

/// Where a pressed threshold key is released. Hysteresis that reaches the resting value of the
/// input would hold the key forever, so it covers at most half of the distance to that value.
fn release_point(threshold: f64, wanted: f64, rest: Option<f64>) -> f64 {
    let Some(rest) = rest else { return wanted };
    let halfway = (threshold + rest) / 2.0;
    if rest < threshold && wanted < threshold {
        wanted.max(halfway)
    } else if rest > threshold && wanted > threshold {
        wanted.min(halfway)
    } else {
        wanted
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

/// Two controls can share an axis. The one that moves it further wins, so a control at rest never
/// releases the axis of another one.
fn apply_bipolar_axis(frame: &mut OutputFrame, axis: GamepadAxis, norm: f64) {
    let stick = |current: &mut i16| {
        let v = (norm * 32767.0).round().clamp(-32768.0, 32767.0) as i16;
        if v.unsigned_abs() > current.unsigned_abs() {
            *current = v;
        }
    };
    match axis {
        GamepadAxis::LeftStickX => stick(&mut frame.left_stick_x),
        GamepadAxis::LeftStickY => stick(&mut frame.left_stick_y),
        GamepadAxis::RightStickX => stick(&mut frame.right_stick_x),
        GamepadAxis::RightStickY => stick(&mut frame.right_stick_y),
        // A trigger has only one direction.
        GamepadAxis::LeftTrigger | GamepadAxis::RightTrigger => apply_unipolar_axis(frame, axis, norm),
    }
}

fn apply_unipolar_axis(frame: &mut OutputFrame, axis: GamepadAxis, norm: f64) {
    let current = match axis {
        GamepadAxis::LeftTrigger => &mut frame.left_trigger,
        GamepadAxis::RightTrigger => &mut frame.right_trigger,
        other => return apply_bipolar_axis(frame, other, norm * 2.0 - 1.0),
    };
    *current = (*current).max((norm * 255.0).round().clamp(0.0, 255.0) as u8);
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
    fn mixes_an_analog_wheel_with_keyboard_pedals() {
        let profile = load_octavia();
        let mut preset = load_preset("controller");
        preset.bindings.retain(|r| r.signal == "steering_angle");
        let pedals = load_preset("keyboard").bindings.into_iter().filter(|r| r.signal != "steering_angle");
        preset.bindings.extend(pedals);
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

    /// The frontend runs the same file for the graph of a control.
    #[test]
    fn axes_match_the_cases_of_the_frontend() {
        let cases: serde_json::Value = serde_json::from_str(include_str!("../../../src/response.cases.json")).unwrap();
        for case in cases.as_array().unwrap() {
            let stick = case["mode"] == "bipolar_axis";
            let mut rule = serde_json::json!({
                "id": "axis", "signal": "steering_angle", "mode": case["mode"],
                "target": { "type": "gamepad_axis", "axis": if stick { "left_stick_x" } else { "left_trigger" } },
            });
            rule.as_object_mut().unwrap().extend(case["rule"].as_object().unwrap().clone());
            let mut preset = load_preset("controller");
            preset.bindings = vec![serde_json::from_value(rule).unwrap()];
            let mut profile = load_octavia();
            profile.signals.get_mut("steering_angle").unwrap().range = serde_json::from_value(case["range"].clone()).unwrap();
            let mut engine = MappingEngine::new(preset);
            for pair in case["readings"].as_array().unwrap() {
                let (reading, expected) = (pair[0].as_f64().unwrap(), pair[1].as_f64().unwrap());
                let vals = BTreeMap::from([("steering_angle".into(), DecodedValue::Analog(reading))]);
                let frame = engine.evaluate(&vals, &profile, Instant::now());
                let output = if stick { f64::from(frame.left_stick_x).abs() / 32767.0 } else { f64::from(frame.left_trigger) / 255.0 };
                assert!((output - expected).abs() < 0.003, "{}, reading {reading}: {output}", case["name"]);
            }
        }
    }

    #[test]
    fn steering_uses_the_angle_of_each_side() {
        let profile = load_octavia();
        let mut preset = load_preset("controller");
        preset.bindings.retain(|r| r.signal == "steering_angle");
        // The dead zone is 2 degrees. A layout with only one angle uses it for both sides.
        for (min, max, half_left, half_right) in [(Some(-60.0), Some(120.0), -31.0, 61.0), (None, Some(90.0), -46.0, 46.0)] {
            preset.bindings[0].min_override = min;
            preset.bindings[0].max_override = max;
            let mut engine = MappingEngine::new(preset.clone());
            for (angle, expected) in [(half_left, -0.5), (half_right, 0.5)] {
                let vals = BTreeMap::from([("steering_angle".into(), DecodedValue::Analog(angle))]);
                let stick = f64::from(engine.evaluate(&vals, &profile, Instant::now()).left_stick_x) / 32767.0;
                assert!((stick - expected).abs() < 0.001, "{min:?} {max:?} {angle}: {stick}");
            }
        }
    }

    #[test]
    fn controls_can_share_a_trigger() {
        let profile = load_octavia();
        let mut preset = load_preset("controller");
        let mut right = preset.bindings.iter().find(|r| r.signal == "steering_angle").unwrap().clone();
        preset.bindings.retain(|r| r.signal != "steering_angle");
        right.target = BindingTarget::GamepadAxis { axis: GamepadAxis::RightTrigger };
        let mut left = right.clone();
        left.id = "steer_left".into();
        left.target = BindingTarget::GamepadAxis { axis: GamepadAxis::LeftTrigger };
        left.invert = true;
        preset.bindings.extend([left, right]);

        // A control at rest must not release the trigger of another one, in any order of the keys.
        for _ in 0..2 {
            let mut engine = MappingEngine::new(preset.clone());
            for (angle, gas, brake, expected) in [
                (0.0, 0.0, 0.0, (0, 0)),
                (-180.0, 0.0, 0.0, (255, 0)),
                (180.0, 0.0, 0.0, (0, 255)),
                (0.0, 0.0, 200.0, (255, 0)),
                (0.0, 100.0, 0.0, (0, 255)),
            ] {
                let vals = BTreeMap::from([
                    ("steering_angle".into(), DecodedValue::Analog(angle)),
                    ("accelerator".into(), DecodedValue::Analog(gas)),
                    ("brake".into(), DecodedValue::Analog(brake)),
                ]);
                let frame = engine.evaluate(&vals, &profile, Instant::now());
                assert_eq!((frame.left_trigger, frame.right_trigger), expected, "{angle} {gas} {brake}");
            }
            preset.bindings.reverse();
        }
    }

    #[test]
    fn hysteresis_prevents_wasd_key_chatter() {
        let profile = load_octavia();
        let preset = load_preset("keyboard");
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

        vals.insert("steering_angle".into(), DecodedValue::Analog(42.0));
        engine.evaluate(&vals, &profile, now);
        engine.evaluate(&BTreeMap::new(), &profile, now);
        vals.insert("steering_angle".into(), DecodedValue::Analog(38.0));
        assert!(!engine.evaluate(&vals, &profile, now).keyboard_keys.contains("KeyD"));

        // A light threshold near the resting pedal (14.1 %) must still release the key.
        let mut preset = load_preset("keyboard");
        preset.bindings.iter_mut().find(|r| r.id == "gas_w").unwrap().threshold = Some(16.0);
        engine.set_preset(preset);
        for (pedal, pressed) in [(14.1176, false), (20.0, true), (15.5, true), (14.1176, false)] {
            let vals = BTreeMap::from([("accelerator".into(), DecodedValue::Analog(pedal))]);
            let frame = engine.evaluate(&vals, &profile, now);
            assert_eq!(frame.keyboard_keys.contains("KeyW"), pressed, "{pedal}");
        }
    }

    #[test]
    fn selector_holds_only_the_named_position_and_releases_on_lost_input() {
        use crate::vehicle::decoder::decode_signal;
        let mut profile = load_octavia();
        let mut shifter = profile.signals["accelerator"].clone();
        shifter.kind = SignalKind::Selector;
        shifter.decode = serde_json::from_str(
            r#"{
            "type":"selector","byte_index":1,"bit_mask":15,
            "positions":[{"id":"neutral","label":"N","value":0},
                         {"id":"first","label":"1","value":7},
                         {"id":"second","label":"2","value":3}]
        }"#,
        )
        .unwrap();
        profile.signals.insert("gear".into(), shifter);
        let preset = serde_json::from_str(
            r#"{"id":"test","name":"Test","bindings":[
            {"id":"one","signal":"gear","mode":"selector_hold","hold":true,"position":"first",
             "target":{"type":"keyboard_key","key":"Digit1"}},
            {"id":"two","signal":"gear","mode":"selector_hold","hold":true,"position":"second",
             "target":{"type":"gamepad_button","button":"b"}}
        ]}"#,
        )
        .unwrap();
        let mut engine = MappingEngine::new(preset);
        for (payload, first, second, responding) in [
            (&[0, 0x87][..], true, false, true),
            (&[0, 3], false, true, true),
            (&[0, 0], false, false, true),
            (&[0, 7], true, false, true),
            (&[0, 9], false, false, false),
            (&[], false, false, false),
        ] {
            let values = decode_signal(payload, &profile.signals["gear"].decode)
                .map(|v| ("gear".into(), v))
                .into_iter()
                .collect();
            assert_eq!(engine.input_status(&profile, &values).1, responding);
            let frame = engine.evaluate(&values, &profile, Instant::now());
            assert_eq!(frame.keyboard_keys.contains("Digit1"), first);
            assert_eq!(frame.gamepad_buttons.contains(&GamepadButton::B), second);
        }
    }

    #[test]
    fn octavia_light_switch_distinguishes_the_same_bit_in_each_byte() {
        use crate::vehicle::decoder::decode_signal;
        let profile = load_octavia();
        let mut engine = MappingEngine::new(serde_json::from_str(
            r#"{"id":"test","name":"Lights","bindings":[
            {"id":"park","signal":"light_switch","mode":"selector_hold","hold":true,"position":"parking_lights",
             "target":{"type":"keyboard_key","key":"KeyL"}},
            {"id":"dip","signal":"light_switch","mode":"selector_hold","hold":true,"position":"dipped_headlights",
             "target":{"type":"gamepad_button","button":"b"}}
        ]}"#,
        ).unwrap());
        for (bytes, parking, dipped) in [
            (&[16, 0][..], true, false),
            (&[0, 16], false, true),
            (&[16], false, false),
            (&[16, 16], false, false),
            (&[1, 0], false, false),
        ] {
            let values = decode_signal(bytes, &profile.signals["light_switch"].decode)
                .map(|v| ("light_switch".into(), v))
                .into_iter()
                .collect();
            let frame = engine.evaluate(&values, &profile, Instant::now());
            assert_eq!(frame.keyboard_keys.contains("KeyL"), parking);
            assert_eq!(frame.gamepad_buttons.contains(&GamepadButton::B), dipped);
        }
    }

    #[test]
    fn both_directions_share_one_counter_and_lost_samples_cancel_pulses() {
        let mut profile = load_octavia();
        let mut knob = profile.signals["accelerator"].clone();
        knob.kind = SignalKind::Rotary;
        knob.decode = SignalDecode::RotaryCounter { byte_index: 0, pulse_ms: 120 };
        profile.signals.insert("dial".into(), knob);
        let mut engine = MappingEngine::new(serde_json::from_str(
            r#"{"id":"test","name":"Dial","bindings":[
            {"id":"up","signal":"dial","mode":"rotary_inc",
             "target":{"type":"keyboard_key","key":"KeyW"}},
            {"id":"down","signal":"dial","mode":"rotary_dec",
             "target":{"type":"keyboard_key","key":"KeyS"}}
        ]}"#,
        ).unwrap());
        let start = Instant::now();
        for (ms, raw, expected) in [
            (0, Some(0), None),
            (10, Some(255), Some("KeyS")),
            (110, Some(255), Some("KeyS")),
            (130, Some(255), None),
            (140, Some(0), Some("KeyW")),
            (150, None, None),
            (160, Some(8), None),
        ] {
            let values = raw.map(|n| ("dial".into(), DecodedValue::RotaryRaw(n))).into_iter().collect();
            let frame = engine.evaluate(&values, &profile, start + Duration::from_millis(ms));
            assert_eq!(frame.keyboard_keys, expected.map(String::from).into_iter().collect(), "at {ms} ms");
        }
    }

    #[test]
    fn short_presses_come_once_for_each_new_state() {
        let profile = load_octavia();
        let mut engine = MappingEngine::new(serde_json::from_str(
            r#"{"id":"test","name":"Short","bindings":[
            {"id":"lock","signal":"central_lock","mode":"on_change","target":{"type":"keyboard_key","key":"KeyF"}},
            {"id":"lights","signal":"light_switch","mode":"on_change","target":{"type":"keyboard_key","key":"KeyL"}},
            {"id":"open","signal":"central_lock","mode":"digital_hold","invert":true,"target":{"type":"keyboard_key","key":"KeyO"}},
            {"id":"dip","signal":"light_switch","mode":"selector_hold","position":"dipped_headlights","target":{"type":"keyboard_key","key":"KeyD"}}
        ]}"#,
        ).unwrap());
        let start = Instant::now();
        for (ms, locked, lights, expected) in [
            // The state at the start is not a change.
            (0, Some(false), Some(16), &[][..]),
            (400, Some(true), Some(16), &["KeyF"]),
            (500, Some(true), Some(16), &["KeyF"]),
            (530, Some(true), Some(16), &[]),
            (900, Some(false), Some(1), &["KeyF", "KeyL", "KeyO"]),
            (1300, Some(false), Some(4096), &["KeyL"]),
            // A missed reply does not hide a change.
            (1700, Some(false), None, &[]),
            (2100, Some(false), Some(16), &["KeyD", "KeyL"]),
            // The state after a long time without the ignition is not a change.
            (2500, None, None, &[]),
            (9000, Some(true), Some(1), &[]),
        ] {
            let values = [
                locked.map(|on| ("central_lock".to_string(), DecodedValue::Digital(on))),
                lights.map(|code| ("light_switch".to_string(), DecodedValue::Selector(code))),
            ].into_iter().flatten().collect();
            let frame = engine.evaluate(&values, &profile, start + Duration::from_millis(ms));
            assert_eq!(frame.keyboard_keys, expected.iter().map(|key| key.to_string()).collect(), "at {ms} ms");
        }
    }

    #[test]
    fn tap_a_claims_controller_temporarily() {
        let profile = load_octavia();
        let preset = load_preset("controller");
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
