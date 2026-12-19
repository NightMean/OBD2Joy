import { bindingAvailable } from "./bindings";
import type { BindingTarget, GamepadAxis, GamepadButton, VehicleProfile, BindingPreset } from "./types";

export const AXES: { value: GamepadAxis; label: string }[] = [
  { value: "left_stick_x", label: "Left Stick X" },
  { value: "left_stick_y", label: "Left Stick Y" },
  { value: "right_stick_x", label: "Right Stick X" },
  { value: "right_stick_y", label: "Right Stick Y" },
  { value: "left_trigger", label: "Left Trigger (LT)" },
  { value: "right_trigger", label: "Right Trigger (RT)" },
];

export const BUTTONS: { value: GamepadButton; label: string }[] = [
  { value: "a", label: "Button A" },
  { value: "b", label: "Button B" },
  { value: "x", label: "Button X" },
  { value: "y", label: "Button Y" },
  { value: "lb", label: "Left Bumper (LB)" },
  { value: "rb", label: "Right Bumper (RB)" },
  { value: "start", label: "Start" },
  { value: "back", label: "Back" },
  { value: "ls", label: "Left Stick Click" },
  { value: "rs", label: "Right Stick Click" },
  { value: "dpad_up", label: "D-Pad Up" },
  { value: "dpad_down", label: "D-Pad Down" },
  { value: "dpad_left", label: "D-Pad Left" },
  { value: "dpad_right", label: "D-Pad Right" },
];

export function formatKeyLabel(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return code;
}

export function formatTargetBadge(target: BindingTarget): { label: string; isXbox: boolean } {
  if (target.type === "gamepad_axis") {
    const found = AXES.find((a) => a.value === target.axis);
    return { label: found?.label ?? target.axis, isXbox: true };
  }
  if (target.type === "gamepad_button") {
    const found = BUTTONS.find((b) => b.value === target.button);
    return { label: found?.label ?? target.button.toUpperCase(), isXbox: true };
  }
  return { label: formatKeyLabel(target.key), isXbox: false };
}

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
    .map(b => formatTargetBadge(b.target).label).join(" / ") || "Unmapped";
}
