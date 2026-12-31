import { afterEach, expect, test, vi } from "vitest";
import { calibrated, loadCalibrations, pedalRange, steeringLimits } from "./calibration";
import type { BindingPreset, SignalDefinition } from "./types";

const layout = { id: "test", name: "Test", description: "", bindings: [
  { id: "stick", signal: "steering_angle", enabled: true, mode: "bipolar_axis", target: { type: "gamepad_axis", axis: "left_stick_x" }, invert: false, curve: 1, min_override: -180, max_override: 180 },
  { id: "key", signal: "brake", enabled: true, mode: "threshold_high", target: { type: "keyboard_key", key: "KeyS" }, invert: false, curve: 1 },
] } as BindingPreset;
const brake = { kind: "analog", range: { min: 0, max: 60, deadzone: 1, unit: "bar" } } as SignalDefinition;
const wheel = { kind: "analog", range: { min: -500, max: 500 } } as SignalDefinition;

afterEach(() => vi.unstubAllGlobals());

test("a calibration changes only sticks and triggers, and never the saved layout", () => {
  const before = structuredClone(layout);
  const { bindings } = calibrated(layout, { steering_angle: { min: -90, max: 120 }, brake: { min: 0, max: 20 } });
  expect(bindings[0]).toMatchObject({ min_override: -90, max_override: 120 });
  expect(bindings[1]).toEqual(layout.bindings[1]);
  expect(layout).toEqual(before);
});

test("the calibration of the car has priority over the angles of the layout", () => {
  expect(steeringLimits(layout, wheel, undefined)).toEqual({ left: 180, right: 180 });
  expect(steeringLimits(layout, wheel, { min: -90, max: 120 })).toEqual({ left: 90, right: 120 });
  expect(steeringLimits(undefined, wheel, undefined)).toEqual({ left: 500, right: 500 });
});

test.each([
  ["nothing", undefined, undefined],
  ["a light touch", { min: 0, max: 8 }, undefined],
  ["a full press starts slightly earlier than the hardest press", { min: 0, max: 40 }, { min: 0, max: 38 }],
  ["a pedal that rests above zero", { min: 5, max: 45 }, { min: 5, max: 43 }],
  ["a pedal that was never released uses the rest of the car", { min: 20, max: 40 }, { min: 0, max: 38 }],
])("pedal range from %s", (_, seen, range) => expect(pedalRange(brake, seen)).toEqual(range));

test.each([
  ["a damaged file", "{oops", {}],
  ["damaged ranges", JSON.stringify({ car: { brake: { min: 0, max: 20 }, clutch: { min: 5, max: 5 }, accelerator: { min: null, max: 90 } } }), { car: { brake: { min: 0, max: 20 } } }],
])("%s never reaches the engine", (_, text, saved) => {
  vi.stubGlobal("localStorage", { getItem: () => text });
  expect(loadCalibrations()).toEqual(saved);
});
