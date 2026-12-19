import { settings } from "./locales/en/settings";
import { bindingAvailable } from "./bindings";
import type { BindingPreset, PlatformCapabilities, PrerequisiteItem, VehicleProfile, TelemetrySnapshot } from "./types";

export const baudRates = [38400, 115200, 230400, 500000];

export function presetName(preset: BindingPreset) {
  switch (preset.id) {
    case "xbox360_default": return "Xbox 360";
    case "keyboard_wasd": return "Keyboard (WASD)";
    case "hybrid_sim": return "Hybrid";
    default: return preset.name;
  }
}

export function presetExplanation(preset: BindingPreset) {
  const targets = (signal: string) => {
    const types = new Set(preset.bindings.filter(b => b.enabled && b.signal === signal).map(b => b.target.type));
    return types.size === 1 ? [...types][0] : undefined;
  };
  const steering = targets("steering_angle");
  const accelerator = targets("accelerator");
  const brake = targets("brake");
  if (steering === "gamepad_axis" && accelerator === "gamepad_axis" && brake === "gamepad_axis") {
    return "Analog steering and pedals. Turn the wheel or press a pedal halfway for partial input.";
  }
  if (accelerator === "keyboard_key" && brake === "keyboard_key") {
    if (steering === "gamepad_axis") {
      return "Steering is analog. The pedals act like keys, so acceleration and braking are either on or off.";
    }
    if (steering === "keyboard_key") {
      return "Steering and pedals act like keys. Once you cross a threshold, the key is fully pressed. There’s no gradual steering or braking.";
    }
  }
  return "Controller axes allow gradual input. Keys and buttons are either on or off. Check your mappings in Controls.";
}

export function previewIssue(
  preset: BindingPreset | null,
  profile: VehicleProfile | null,
  telemetry: TelemetrySnapshot,
  capabilities: PlatformCapabilities | null,
  prerequisites: PrerequisiteItem[],
) {
  if (!telemetry.connected) return "Waiting for the vehicle to reconnect.";
  const issue = outputIssue(preset ?? undefined, capabilities, prerequisites, profile);
  if (issue) return issue;
  const mapped = profile && preset?.bindings.some(b => b.enabled && bindingAvailable(profile, b) &&
    (Object.hasOwn(telemetry.signals, b.signal) || Object.hasOwn(telemetry.digital_signals, b.signal)));
  return mapped ? null : "No mapped input is responding. Check the vehicle and controls.";
}

export function unsupportedKey(preset: BindingPreset, capabilities: PlatformCapabilities | null, profile?: VehicleProfile | null) {
  if (!capabilities) return null;
  for (const binding of preset.bindings) {
    if (!binding.enabled || (profile && !bindingAvailable(profile, binding))) continue;
    const target = binding.target;
    if (target.type === "keyboard_key" && !capabilities.keyboard_codes.includes(target.key)) {
      return settings.unsupportedKey(target.key);
    }
  }
  return null;
}

export function outputIssue(preset: BindingPreset | undefined, capabilities: PlatformCapabilities | null, prerequisites: PrerequisiteItem[], profile?: VehicleProfile | null) {
  if (!preset) return "Choose a control preset.";
  const keyIssue = unsupportedKey(preset, capabilities, profile);
  if (keyIssue) return keyIssue;
  const gamepad = preset.bindings.some(b => b.enabled && (!profile || bindingAvailable(profile, b)) && b.target.type !== "keyboard_key");
  if (gamepad && capabilities && !capabilities.supports_gamepad) return capabilities.gamepad_note || "Gamepad output unavailable.";
  const missing = prerequisites.find(item => item.status === "missing" && (gamepad || item.id !== "vigembus"));
  return missing ? missing.detail + " See Settings for setup." : null;
}

const key = "obd2joy.setup";
export function lastSetup() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (typeof saved?.port === "string" && baudRates.includes(saved.baud) &&
        typeof saved.profile === "string" && typeof saved.preset === "string") {
      return saved as { port: string; baud: number; profile: string; preset: string };
    }
  } catch { /* Invalid preferences have no effect on a new connection. */ }
}

export function rememberSetup(port: string, baud: number, profile: string, preset: string) {
  localStorage.setItem(key, JSON.stringify({ port, baud, profile, preset }));
}
