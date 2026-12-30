import { span } from "./response";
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

export interface Sides { left: number; right: number }

/** The angle to each side that gives full steering now. */
export function steeringLimits(preset: BindingPreset | undefined, signal: SignalDefinition, saved: Range | undefined): Sides {
  const rule = saved ? { min_override: saved.min, max_override: saved.max }
    : preset?.bindings.find(b => b.enabled && b.signal === "steering_angle" && isAxis(b)) ?? {};
  const ranged = signal.range ? signal : { ...signal, range: { min: -180, max: 180 } };
  return { left: span(rule, ranged, -1).full, right: span(rule, ranged, 1).full };
}

/** The number that the user sees and edits. A small number, for example a voltage, needs a decimal. */
export const readable = (value: number) => value < 10 ? Math.round(value * 10) / 10 : Math.round(value);

const withUnit = (value: number | string, unit = "") => `${value}${unit === "%" || !unit ? unit : ` ${unit}`}`;

/** The reading that gives 100% of a pedal, for example "19 bar". */
export const fullPress = (signal: SignalDefinition, saved: Range | undefined) =>
  withUnit(readable(saved?.max ?? signal.range?.max ?? 100), signal.range?.unit);

/** How hard a pedal is pressed now. A released pedal can read slightly below its range. */
const pressNow = (signal: SignalDefinition, value: number) => readable(Math.max(signal.range?.min ?? 0, value));

export const press = (signal: SignalDefinition, value: number) => withUnit(pressNow(signal, value), signal.range?.unit);

/** For example "12 of 26 bar". */
export const pressOfFull = (signal: SignalDefinition, value: number, saved: Range | undefined) =>
  `${pressNow(signal, value)} of ${fullPress(signal, saved)}`;

/** The range of a pedal from its lowest and highest reading. A light touch gives undefined. */
export function pedalRange(signal: SignalDefinition, seen: Range | undefined): Range | undefined {
  if (!seen) return undefined;
  const { min = 0, max = 100, deadzone = 0 } = signal.range ?? {};
  if (seen.max - seen.min < Math.max((max - min) / 4, deadzone * 3)) return undefined;
  // The lowest reading is correct only if the pedal was released.
  const rest = seen.min < min + (max - min) / 4 ? seen.min : min;
  // A driver rarely presses exactly as hard again, so full output starts slightly earlier.
  return { min: rest, max: readable(rest + (seen.max - rest) * 0.95) };
}

/** The values for 100% of a pedal that a user can type. */
export function pedalLimits(signal: SignalDefinition): Range {
  const { min = 0, max = 100, unit } = signal.range ?? {};
  return { min: readable(min + (max - min) / 10), max: unit === "%" ? 100 : readable(min + (max - min) * 3) };
}

/** The angles that make sense for full steering, in degrees to each side. */
export const STEERING_LIMITS = { min: 20, max: 1080 };

/** The travel from rest to full, from -1 for full left to 1 for full right. A pedal is never negative. */
export function travel(signal: SignalDefinition, value: number, saved: Range | undefined, limit?: number) {
  if (limit !== undefined) return Math.max(-1, Math.min(1, value / limit));
  const min = saved?.min ?? signal.range?.min ?? 0, max = saved?.max ?? signal.range?.max ?? 100;
  return max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
}
