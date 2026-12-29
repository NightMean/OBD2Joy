import { bindingAvailable } from "./bindings";
import { targetLabel } from "./keyLabels";
import type { VehicleProfile, BindingPreset } from "./types";

const CANONICAL_LABELS: Record<string, string> = {
  steering_angle: "Steering Wheel",
  accelerator: "Accelerator Pedal",
  brake: "Brake Pedal",
  clutch: "Clutch Pedal",
  gear_selector: "Gear selector",
  paddle_up: "Shift up",
  paddle_down: "Shift down",
  handbrake: "Handbrake",
  rpm: "Engine RPM",
  vehicle_speed: "Vehicle Speed",
  hvac_ac: "Climatronic A/C",
  hvac_auto: "Climatronic AUTO",
};

export function friendlySignalName(profile: VehicleProfile, signalId: string): string {
  const fromProfile = profile.signals[signalId]?.label;
  if (fromProfile) return fromProfile;
  if (CANONICAL_LABELS[signalId]) return CANONICAL_LABELS[signalId];
  return signalId
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

export function targetLabels(profile: VehicleProfile, preset: BindingPreset | undefined, signal: string, position?: string) {
  return preset?.bindings.filter(b => b.enabled && b.signal === signal && bindingAvailable(profile, b) &&
      (b.mode !== "selector_hold" || b.position === position))
    .map(b => targetLabel(b.target)).join(" / ") || "Unmapped";
}
