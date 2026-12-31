import { expect, test } from "vitest";
import cases from "./response.cases.json";
import { axisOutput } from "./response";
import type { BindingRule, SignalDefinition } from "./types";

// The engine runs the same file, so the graph always shows what the game receives.
test.each(cases)("$name", ({ mode, range, rule, readings }) => {
  // The engine sends each missing setting as null.
  const full = { deadzone: null, min_override: null, max_override: null, invert: false, curve: 1, ...rule, mode } as unknown as BindingRule;
  const signal = { kind: "analog", range: range ?? undefined } as SignalDefinition;
  for (const [reading, output] of readings) expect(axisOutput(full, signal, reading), `reading ${reading}`).toBeCloseTo(output, 5);
});
