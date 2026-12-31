use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const SUPPORTED_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields))]
#[serde(deny_unknown_fields)]
pub struct VehicleProfile {
    #[serde(rename = "$schema", skip_serializing_if = "Option::is_none")]
    pub schema_uri: Option<String>,
    pub schema_version: u32,
    pub min_app_version: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extends: Option<String>,
    pub meta: ProfileMeta,
    #[serde(default)]
    pub identification: VehicleIdentification,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transport: Option<TransportConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub combined_reads: Option<CombinedReads>,
    #[serde(default)]
    pub signals: BTreeMap<String, SignalDefinition>,
}

/// Inputs that one request can read, because all modules listen to `tx`. The inputs of a request
/// come from different modules or all from the same module.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct CombinedReads {
    pub tx: String,
    /// The signal IDs of each request. A module answers in this order.
    pub requests: Vec<Vec<String>>,
}

/// One value of a request that several modules answer. `tx` is the address of its own module.
#[derive(Debug, Clone)]
pub struct CombinedRead {
    pub tx: String,
    pub rx: String,
    pub id: String,
    pub expected_frames: u8,
}

impl CombinedRead {
    /// `None` for a source that is not a UDS 22 read.
    pub fn new(source: &SignalSource) -> Option<Self> {
        match source {
            SignalSource::Uds { tx, rx, service, id, expected_frames } if service == "22" => Some(Self {
                tx: tx.to_ascii_uppercase(),
                rx: rx.to_ascii_uppercase(),
                id: id.to_ascii_uppercase(),
                expected_frames: *expected_frames,
            }),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields))]
#[serde(deny_unknown_fields)]
pub struct ProfileMeta {
    pub make: String,
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub years: Option<[u16; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(test, ts(optional, as = "Option<Vec<String>>"))]
    pub tested_transmissions: Vec<String>,
    pub status: ProfileStatus,
    #[serde(default)]
    pub contributors: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(test, ts(optional, as = "Option<Vec<VehicleTip>>"))]
    pub tips: Vec<VehicleTip>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields))]
#[serde(deny_unknown_fields)]
pub struct VehicleTip {
    pub question: String,
    pub answer: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signal: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jpeg: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProfileStatus {
    Verified,
    Community,
    /// Readings that several cars share. It is not a car.
    Base,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct VehicleIdentification {
    #[serde(default)]
    pub vin_wmi: Vec<String>,
    #[serde(default)]
    pub vin_regex: Vec<String>,
    #[serde(default)]
    pub ecu_fingerprints: Vec<EcuFingerprint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields))]
#[serde(deny_unknown_fields)]
pub struct EcuFingerprint {
    pub tx: String,
    pub rx: String,
    pub did: String,
    pub prefix: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct TransportConfig {
    #[serde(default = "default_protocol")]
    pub protocol: CanProtocol,
    #[serde(default = "default_mode")]
    pub mode: TransportMode,
    #[serde(default = "default_adaptive_timing")]
    pub adaptive_timing: String,
    #[serde(default = "default_st_timeout")]
    pub st_timeout_hex: String,
    #[serde(default = "default_low_priority_every_n")]
    pub low_priority_every_n: u32,
    #[serde(default)]
    pub passive_can_filter: String,
    #[serde(default)]
    pub passive_can_mask: String,
}

impl Default for TransportConfig {
    fn default() -> Self {
        Self {
            protocol: default_protocol(),
            mode: default_mode(),
            adaptive_timing: default_adaptive_timing(),
            st_timeout_hex: default_st_timeout(),
            low_priority_every_n: default_low_priority_every_n(),
            passive_can_filter: String::new(),
            passive_can_mask: String::new(),
        }
    }
}

fn default_protocol() -> CanProtocol {
    CanProtocol::Iso1576511bit500k
}
fn default_mode() -> TransportMode {
    TransportMode::UdsPoll
}
fn default_adaptive_timing() -> String {
    "ATAT2".to_string()
}
fn default_st_timeout() -> String {
    "19".to_string()
}
fn default_low_priority_every_n() -> u32 {
    5
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum CanProtocol {
    Auto,
    #[serde(rename = "iso15765_11bit_500k")]
    Iso1576511bit500k,
    #[serde(rename = "iso15765_29bit_500k")]
    Iso1576529bit500k,
    #[serde(rename = "iso15765_11bit_250k")]
    Iso1576511bit250k,
    #[serde(rename = "iso15765_29bit_250k")]
    Iso1576529bit250k,
}

impl CanProtocol {
    pub fn elm327_atsp(self) -> &'static str {
        match self {
            CanProtocol::Auto => "ATSP0",
            CanProtocol::Iso1576511bit500k => "ATSP6",
            CanProtocol::Iso1576529bit500k => "ATSP7",
            CanProtocol::Iso1576511bit250k => "ATSP8",
            CanProtocol::Iso1576529bit250k => "ATSP9",
        }
    }

    pub fn is_29bit(self) -> Option<bool> {
        match self {
            CanProtocol::Auto => None,
            CanProtocol::Iso1576511bit500k | CanProtocol::Iso1576511bit250k => Some(false),
            CanProtocol::Iso1576529bit500k | CanProtocol::Iso1576529bit250k => Some(true),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum TransportMode {
    UdsPoll,
    PassiveCan,
    Mixed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields))]
#[serde(deny_unknown_fields)]
pub struct SignalDefinition {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub kind: SignalKind,
    #[serde(default = "default_priority")]
    pub priority: SignalPriority,
    pub source: SignalSource,
    pub decode: SignalDecode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub range: Option<SignalRange>,
}

fn default_true() -> bool {
    true
}
fn default_priority() -> SignalPriority {
    SignalPriority::High
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum SignalKind {
    Analog,
    Digital,
    Selector,
    Rotary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum SignalPriority {
    High,
    Low,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(tag = "type", rename_all = "snake_case")]
#[serde(deny_unknown_fields)]
pub enum SignalSource {
    Uds {
        tx: String,
        rx: String,
        service: String,
        id: String,
        #[serde(default = "default_expected_frames")]
        expected_frames: u8,
    },
    PassiveCan {
        can_id: String,
    },
    /// Lamps that flash, such as the two turn signals. The app reads one byte from them, with a bit
    /// for each input in this order. A lamp counts as off when it is dark for `off_after_ms`.
    Lamps {
        signals: Vec<String>,
        off_after_ms: u64,
    },
}

fn default_expected_frames() -> u8 {
    1
}

fn default_selector_length() -> usize {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields))]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum SignalDecode {
    Selector {
        byte_index: usize,
        #[serde(default = "default_selector_length")]
        byte_length: usize,
        bit_mask: u16,
        positions: Vec<SelectorPosition>,
    },
    Numeric {
        byte_offset: usize,
        byte_length: usize,
        #[serde(default)]
        bit_shift: usize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        bit_length: Option<usize>,
        #[serde(default)]
        signed: bool,
        #[serde(default = "default_endian")]
        endian: Endianness,
        #[serde(default = "default_scale")]
        scale: f64,
        #[serde(default)]
        bias: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        sign_byte_index: Option<usize>,
        #[serde(default = "default_sign_neg")]
        sign_negative_val: u8,
        /// The raw value that a control unit sends while it has no reading yet.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        no_reading: Option<i64>,
    },
    Bitmask {
        byte_index: usize,
        bit_mask: u8,
        #[serde(default)]
        active_low: bool,
    },
    RotaryCounter {
        byte_index: usize,
        #[serde(default = "default_pulse_ms")]
        pulse_ms: u64,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SelectorPosition {
    pub id: String,
    pub label: String,
    pub value: u16,
}

fn default_endian() -> Endianness {
    Endianness::Big
}
fn default_scale() -> f64 {
    1.0
}
fn default_sign_neg() -> u8 {
    1
}
fn default_pulse_ms() -> u64 {
    80
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Endianness {
    Big,
    Little,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields))]
#[serde(deny_unknown_fields)]
pub struct SignalRange {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rest: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadzone: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}
