export type ProfileStatus = "verified" | "community" | "base";
export type ProfileLayer = "bundled" | "synced" | "retained" | "user";
export type MatchTier = "verified" | "compatible_unverified";

export interface VehicleTip {
  question: string;
  answer: string;
  signal?: string;
  jpeg?: string;
}

export interface ProfileMeta {
  tips?: VehicleTip[];
  make: string;
  model: string;
  years?: [number, number];
  platform?: string;
  tested_transmissions?: string[];
  status: ProfileStatus;
  contributors: string[];
  notes?: string;
}

export interface EcuFingerprint {
  tx: string;
  rx: string;
  did: string;
  prefix: string;
  label?: string;
}

export interface VehicleIdentification {
  vin_wmi: string[];
  vin_regex: string[];
  ecu_fingerprints: EcuFingerprint[];
}

export interface TransportConfig {
  protocol: string;
  mode: "uds_poll" | "passive_can" | "mixed";
  adaptive_timing: string;
  st_timeout_hex: string;
  low_priority_every_n: number;
  passive_can_filter: string;
  passive_can_mask: string;
}

export interface SignalRange {
  min?: number;
  max?: number;
  rest?: number;
  deadzone?: number;
  unit?: string;
}

export interface SelectorPosition {
  id: string;
  label: string;
  value: number;
}

export interface SignalDefinition {
  label?: string;
  enabled: boolean;
  kind: "analog" | "digital" | "rotary" | "selector";
  priority: "high" | "low";
  source:
    | { type: "uds"; tx: string; rx: string; service: string; id: string; expected_frames: number }
    | { type: "passive_can"; can_id: string }
    | { type: "lamps"; signals: string[]; off_after_ms: number };
  decode:
    | {
        type: "numeric";
        byte_offset: number;
        byte_length: number;
        bit_shift?: number;
        bit_length?: number | null;
        signed: boolean;
        endian: "big" | "little";
        scale: number;
        bias: number;
        no_reading?: number | null;
      }
    | { type: "selector"; byte_index: number; byte_length?: 1 | 2; bit_mask: number; positions: SelectorPosition[] }
    | { type: "bitmask"; byte_index: number; bit_mask: number; active_low: boolean }
    | { type: "rotary_counter"; byte_index: number; pulse_ms: number };
  range?: SignalRange;
}

export interface VehicleProfile {
  schema_version: number;
  min_app_version: string;
  id: string;
  extends?: string;
  meta: ProfileMeta;
  identification: VehicleIdentification;
  transport: TransportConfig;
  combined_reads?: { tx: string; requests: string[][] };
  signals: Record<string, SignalDefinition>;
}

export interface LoadedProfile {
  profile: VehicleProfile;
  layer: ProfileLayer;
  source_path: string;
  overrides_catalog: boolean;
}

export type GamepadAxis =
  | "left_stick_x"
  | "left_stick_y"
  | "right_stick_x"
  | "right_stick_y"
  | "left_trigger"
  | "right_trigger";

export type GamepadButton =
  | "a"
  | "b"
  | "x"
  | "y"
  | "lb"
  | "rb"
  | "start"
  | "back"
  | "ls"
  | "rs"
  | "dpad_up"
  | "dpad_down"
  | "dpad_left"
  | "dpad_right";

export type BindingTarget =
  | { type: "gamepad_axis"; axis: GamepadAxis }
  | { type: "gamepad_button"; button: GamepadButton }
  | { type: "keyboard_key"; key: string };

export type BindingMode =
  | "bipolar_axis"
  | "unipolar_axis"
  | "digital_hold"
  | "selector_hold"
  | "on_change"
  | "threshold_high"
  | "threshold_low"
  | "rotary_inc"
  | "rotary_dec";

export interface BindingRule {
  id: string;
  signal: string;
  enabled: boolean;
  target: BindingTarget;
  mode: BindingMode;
  position?: string;
  deadzone?: number;
  min_override?: number;
  max_override?: number;
  invert: boolean;
  curve: number;
  threshold?: number;
  hysteresis?: number;
  pulse_ms?: number;
  /** Holds the key while the state lasts. Otherwise it is a short press when the state starts. */
  hold?: boolean;
}

export interface BindingPreset {
  id: string;
  name: string;
  description: string;
  bindings: BindingRule[];
}

export interface SerialPortInfo {
  name: string;
  description: string;
  port_type: string;
}

export interface PlatformCapabilities {
  os: string;
  supports_gamepad: boolean;
  supports_keyboard: boolean;
  keyboard_codes: string[];
  gamepad_note?: string;
}

export type PrereqStatus = "ready" | "missing" | "unavailable" | "info";

export interface PrerequisiteItem {
  id: string;
  name: string;
  status: PrereqStatus;
  detail: string;
  action_label?: string;
  action_url?: string;
  required_for: string;
}

export interface StartupSettings {
  sign_in: boolean;
  minimized: boolean;
  /** In percent. */
  interface_size: number;
}

export type LogLevel = "verbose" | "info" | "warn" | "error";

export interface AppLogEntry {
  id: number;
  timestamp_ms: number;
  level: LogLevel;
  component: string;
  message: string;
  /** The entry is from an earlier start of the app. */
  earlier: boolean;
}

export interface AppBuildInfo {
  version: string;
  git_commit: string;
  os: string;
  arch: string;
}

export interface OutputFrame {
  left_stick_x: number;
  left_stick_y: number;
  right_stick_x: number;
  right_stick_y: number;
  left_trigger: number;
  right_trigger: number;
  gamepad_buttons: GamepadButton[];
  keyboard_keys: string[];
}

export interface TelemetrySnapshot {
  live: boolean;
  running: boolean;
  connected: boolean;
  status: string;
  error?: string;
  hz: number;
  signals: Record<string, number>;
  digital_signals: Record<string, boolean>;
  output: OutputFrame;
}

export interface SignalProbeResult {
  signal: string;
  responded: boolean;
  sample_hex?: string;
}

export interface ProfileMatch {
  profile_id: string;
  make: string;
  model: string;
  platform?: string;
  tier: MatchTier;
  score: number;
  reasons: string[];
  live_probes: SignalProbeResult[];
}

export interface DetectionReport {
  ecu_part_numbers: Record<string, string>;
  matches: ProfileMatch[];
  recommended_profile_id?: string;
}

export interface DiscoveredDid {
  did: string;
  length: number;
  hex: string;
  u16_be?: number;
  i16_be?: number;
  ascii: string;
  hidden: boolean;
}

export interface SnifferDiffEvent {
  source_id: string;
  hex: string;
  bytes: number[];
  changed_indices: number[];
}

export interface ProfileSyncReport {
  synced_ids: string[];
  requires_app_update: string[];
  retained: number;
}
