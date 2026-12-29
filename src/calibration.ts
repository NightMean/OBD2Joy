import type { BindingPreset, BindingRule, SignalDefinition } from "./types";

export interface Range { min: number; max: number }
/** Ranges by input. They belong to the car, so every layout uses them. */
export type Calibration = Record<string, Range>;

const key = "obd2joy.calibration";
const valid = (r: Range | undefined) => Number.isFinite(r?.min) && Number.isFinite(r?.max) && r!.min < r!.max;

/** Calibrations by vehicle profile ID. */
export function loadCalibrations(): Record<string, Calibration> {
  try {
    const saved: Record<string, Calibration> = JSON.parse(localStorage.getItem(key) || "{}");
    return Object.fromEntries(Object.entries(saved).map(([id, ranges]) =>
      [id, Object.fromEntries(Object.entries(ranges).filter(([, r]) => valid(r)))]));
  } catch { return {}; } // A damaged entry leaves the ranges of the vehicle profile in use.
}

export function saveCalibrations(all: Record<string, Calibration>) {
  localStorage.setItem(key, JSON.stringify(all));
}

const isAxis = (rule: BindingRule) => rule.mode === "bipolar_axis" || rule.mode === "unipolar_axis";

/** Applies the ranges to the layout that the engine receives. The saved layout stays the same. */
export function calibrated(preset: BindingPreset, calibration: Calibration | undefined): BindingPreset {
  if (!calibration) return preset;
  return { ...preset, bindings: preset.bindings.map(rule => {
    const range = isAxis(rule) && Object.hasOwn(calibration, rule.signal) ? calibration[rule.signal] : undefined;
    return range ? { ...rule, min_override: range.min, max_override: range.max } : rule;
  }) };
}

/** The angle to each side that gives full steering now. */
export function steeringLimit(preset: BindingPreset | undefined, signal: SignalDefinition, saved: Range | undefined) {
  const rule = preset?.bindings.find(b => b.enabled && b.signal === "steering_angle" && isAxis(b));
  return Math.abs(saved?.max ?? rule?.max_override ?? signal.range?.max ?? 180);
}

/** The reading that gives 100% of a pedal, for example "19 bar". */
export function fullPress(signal: SignalDefinition, saved: Range | undefined) {
  const full = saved?.max ?? signal.range?.max ?? 100, unit = signal.range?.unit ?? "";
  return `${full < 10 ? Math.round(full * 10) / 10 : Math.round(full)}${unit === "%" || !unit ? unit : ` ${unit}`}`;
}

/** The range of a pedal from its lowest and highest reading. A light touch gives undefined. */
export function pedalRange(signal: SignalDefinition, seen: Range | undefined, now: number | undefined): Range | "held" | undefined {
  if (!seen) return undefined;
  const { min = 0, max = 100, deadzone = 0 } = signal.range ?? {};
  const travel = seen.max - seen.min;
  if (travel < Math.max((max - min) / 4, deadzone * 3)) return undefined;
  // The lowest reading is correct only after the pedal is released.
  const released = now !== undefined && now <= seen.min + travel / 10 && seen.min < min + (max - min) / 4;
  // A driver rarely presses exactly as hard again, so full output starts slightly earlier.
  return released ? { min: seen.min, max: seen.min + travel * 0.95 } : "held";
}

/** The angles that make sense for full steering, in degrees to each side. */
export const STEERING_LIMITS = { min: 20, max: 1080 };

/** The travel from rest to full, from -1 for full left to 1 for full right. A pedal is never negative. */
export function travel(signal: SignalDefinition, value: number, saved: Range | undefined, limit?: number) {
  if (limit !== undefined) return Math.max(-1, Math.min(1, value / limit));
  const min = saved?.min ?? signal.range?.min ?? 0, max = saved?.max ?? signal.range?.max ?? 100;
  return max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
}
