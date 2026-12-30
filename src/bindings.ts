import type { BindingMode, BindingRule, GamepadAxis, SignalDefinition, VehicleProfile } from "./types";

// Match MappingEngine when switching targets leaves a preset value unset.
export function effectiveThreshold(rule: BindingRule) {
  return rule.threshold ?? (rule.mode === "threshold_low" ? -50 : 50);
}

/** A light press: a quarter of the travel from rest, in the units of the car input. */
export function defaultThreshold(signal: SignalDefinition | undefined, mode: BindingMode) {
  // Without a range, an input that must go below a value has negative values.
  const { min = mode === "threshold_low" ? -200 : 0, max = 100, rest = min < 0 ? 0 : min } = signal?.range ?? {};
  const end = mode === "threshold_low" && min < 0 ? min : max;
  return Math.round((rest + (end - rest) / 4) * 10) / 10;
}

export function modeForAxis(axis: GamepadAxis, signal: SignalDefinition | undefined, minOverride?: number | null): BindingMode {
  // A trigger must stay released while an input such as steering is at its center.
  const centered = (minOverride ?? signal?.range?.min ?? 0) < 0;
  return !centered && (axis === "left_trigger" || axis === "right_trigger") ? "unipolar_axis" : "bipolar_axis";
}

export function effectiveDeadzone(rule: BindingRule, signal: SignalDefinition) {
  return rule.deadzone ?? signal.range?.deadzone ?? 0;
}

export function supportsInversion(rule: BindingRule) {
  return rule.mode === "bipolar_axis" || rule.mode === "unipolar_axis" || rule.mode === "digital_hold";
}

export function positions(signal: SignalDefinition | undefined) {
  return signal?.decode.type === "selector" ? signal.decode.positions : [];
}

export function bindingAvailable(profile: VehicleProfile, rule: BindingRule) {
  const signal = profile.signals[rule.signal];
  if (!signal?.enabled) return false;
  switch (rule.mode) {
    case "selector_hold":
      return rule.target.type !== "gamepad_axis" && positions(signal).some(p => p.id === rule.position);
    case "digital_hold": return signal.kind === "digital";
    case "on_change": return rule.target.type !== "gamepad_axis" && (signal.kind === "digital" || signal.kind === "selector");
    case "rotary_inc":
    case "rotary_dec": return signal.kind === "rotary";
    default: return signal.kind === "analog";
  }
}
