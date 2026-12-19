import type { BindingRule, SignalDefinition, VehicleProfile } from "./types";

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
    case "rotary_inc":
    case "rotary_dec": return signal.kind === "rotary";
    default: return signal.kind === "analog";
  }
}
