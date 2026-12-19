import type { BindingPreset, PlatformCapabilities, PrerequisiteItem } from "./types";

export const baudRates = [38400, 115200, 230400, 500000];

export function presetName(preset: BindingPreset) {
  switch (preset.id) {
    case "xbox360_default": return "Xbox 360";
    case "keyboard_wasd": return "Keyboard (WASD)";
    case "hybrid_sim": return "Hybrid";
    default: return preset.name;
  }
}

export function outputIssue(preset: BindingPreset | undefined, capabilities: PlatformCapabilities | null, prerequisites: PrerequisiteItem[]) {
  if (!preset) return "Choose a control preset.";
  const gamepad = preset.bindings.some(b => b.enabled && b.target.type !== "keyboard_key");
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
