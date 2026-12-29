import { effectiveDeadzone } from "./bindings";
import type { BindingRule, SignalDefinition } from "./types";

/** The travel that the engine uses. A centered input, such as the wheel, starts at 0. */
export function span(rule: BindingRule, signal: SignalDefinition) {
  const min = rule.min_override ?? signal.range?.min ?? 0, max = rule.max_override ?? signal.range?.max ?? 100;
  return min < 0 ? { centered: true, rest: 0, full: Math.abs(max) } : { centered: false, rest: min, full: max };
}

/** How far an axis moves for a reading, from 0 to 1. Keep it the same as MappingEngine. */
export function axisOutput(rule: BindingRule, signal: SignalDefinition, reading: number) {
  const { centered, rest, full } = span(rule, signal), deadzone = effectiveDeadzone(rule, signal);
  const start = rest + deadzone, value = centered ? Math.abs(reading) : reading;
  const moved = value <= start ? 0 : Math.min(1, (value - start) / Math.max(1e-6, full - start)) ** rule.curve;
  return rule.invert && rule.mode === "unipolar_axis" ? 1 - moved : moved;
}
