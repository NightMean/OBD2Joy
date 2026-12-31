import { effectiveDeadzone } from "./bindings";
import type { BindingRule, SignalDefinition } from "./types";

type Overrides = Pick<BindingRule, "min_override" | "max_override"> & { mode?: BindingRule["mode"] };

/**
 * The travel that the engine uses. A centered input, such as the wheel, starts at 0 and can have another
 * limit on the left. A negative reading selects the left side.
 */
export function span(rule: Overrides, signal: SignalDefinition, reading = 0) {
  // A stick can move both ways, so an input with an unknown range starts at 0 and uses the angles of a wheel.
  const stick = rule.mode === "bipolar_axis";
  const max = rule.max_override ?? signal.range?.max ?? (stick ? 180 : 100);
  const min = rule.min_override ?? signal.range?.min ?? (stick ? -max : 0);
  if (min >= 0) return { centered: false, rest: min, full: max };
  // A layout with only one angle uses it for both sides. The engine sends a missing angle as null.
  const left = rule.min_override ?? (rule.max_override == null ? min : max);
  return { centered: true, rest: 0, full: Math.abs(reading < 0 ? left : max) };
}

/** How far an axis moves for a reading, from 0 to 1. Keep it the same as MappingEngine. */
export function axisOutput(rule: BindingRule, signal: SignalDefinition, reading: number) {
  const { centered, rest, full } = span(rule, signal, reading), deadzone = effectiveDeadzone(rule, signal);
  const start = rest + deadzone, value = centered ? Math.abs(reading) : reading;
  const moved = value <= start ? 0 : Math.min(1, (value - start) / Math.max(1e-6, full - start)) ** rule.curve;
  return rule.invert && rule.mode === "unipolar_axis" ? 1 - moved : moved;
}
