import { settings } from "./locales/en/settings";
import { bindingAvailable } from "./bindings";
import type { BindingPreset, PlatformCapabilities, PrerequisiteItem, VehicleProfile, TelemetrySnapshot } from "./types";

export const baudRates = [38400, 115200, 230400, 500000];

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
  const used = preset?.bindings.filter(b => b.enabled && profile && bindingAvailable(profile, b)) ?? [];
  if (!used.length) return "Give at least one control a key or a controller button.";
  return used.some(b => Object.hasOwn(telemetry.signals, b.signal) || Object.hasOwn(telemetry.digital_signals, b.signal)) ? null
    : "No control with a key or button answers. Check that the ignition is on, or choose a key for a control that moves.";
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
  if (!preset) return "The layouts did not load. Restart the app.";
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
        typeof saved.profile === "string") {
      return saved as { port: string; baud: number; profile: string };
    }
  } catch { /* Invalid preferences have no effect on a new connection. */ }
}

export function rememberSetup(port: string, baud: number, profile: string) {
  localStorage.setItem(key, JSON.stringify({ port, baud, profile }));
}
