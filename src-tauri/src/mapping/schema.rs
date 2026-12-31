use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct BindingPreset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub bindings: Vec<BindingRule>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
pub struct BindingRule {
    pub id: String,
    pub signal: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub target: BindingTarget,
    pub mode: BindingMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<String>,
    #[serde(default)]
    pub deadzone: Option<f64>,
    #[serde(default)]
    pub min_override: Option<f64>,
    #[serde(default)]
    pub max_override: Option<f64>,
    #[serde(default)]
    pub invert: bool,
    #[serde(default = "default_curve")]
    pub curve: f64,
    #[serde(default)]
    pub threshold: Option<f64>,
    #[serde(default)]
    pub hysteresis: Option<f64>,
    #[serde(default)]
    pub pulse_ms: Option<u64>,
    /// Hold the key while its state lasts. Without this, a state presses its key briefly when it starts.
    #[serde(default)]
    pub hold: bool,
}

fn default_true() -> bool {
    true
}
fn default_curve() -> f64 {
    1.0
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BindingTarget {
    GamepadAxis { axis: GamepadAxis },
    GamepadButton { button: GamepadButton },
    KeyboardKey { key: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum GamepadAxis {
    LeftStickX,
    LeftStickY,
    RightStickX,
    RightStickY,
    LeftTrigger,
    RightTrigger,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum GamepadButton {
    A,
    B,
    X,
    Y,
    Lb,
    Rb,
    Start,
    Back,
    Ls,
    Rs,
    DpadUp,
    DpadDown,
    DpadLeft,
    DpadRight,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum BindingMode {
    BipolarAxis,
    UnipolarAxis,
    DigitalHold,
    SelectorHold,
    /// A short press each time a switch or a dial changes, whatever its new state is.
    OnChange,
    ThresholdHigh,
    ThresholdLow,
    RotaryInc,
    RotaryDec,
}
