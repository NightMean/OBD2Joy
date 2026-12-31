import { describe, expect, test } from "vitest";
import {
  assign, controlsOf, holdKeys, isSent, mappedTo, oneKeyForEachState, onlyFor, partsOf, rulesFor, steeringSides, steerSide, steerWithKeys,
  steerWithStick, stickOf,
} from "./controls";
import type { BindingPreset, BindingTarget, SignalDefinition, TelemetrySnapshot, VehicleProfile } from "./types";

const signal = (kind: SignalDefinition["kind"], more: object = {}) => ({ enabled: true, kind, source: { type: "uds" }, decode: { type: "numeric" }, ...more });
const profile = { signals: {
  left_lamp: signal("digital"),
  horn: signal("digital"),
  blinker_left: signal("digital", { source: { type: "lamps", signals: ["left_lamp"] } }),
  blinker_right: signal("digital"),
  accelerator: signal("analog", { range: { min: 0, max: 100 } }),
  brake: signal("analog", { range: { min: 0, max: 60 } }),
  steering_angle: signal("analog", { range: { min: -500, max: 500 } }),
  light_switch: signal("selector", { decode: { type: "selector", positions: [{ id: "off", label: "Off", value: 0 }, { id: "low", label: "Low", value: 1 }] } }),
  broken: signal("digital", { enabled: false }),
} } as unknown as VehicleProfile;
const controls = controlsOf(profile);
const control = (id: string) => controls.find(c => c.id === id)!;

const key = (name: string): BindingTarget => ({ type: "keyboard_key", key: name });
const axis = (name: "left_stick_x" | "right_stick_x" | "left_trigger" | "right_trigger"): BindingTarget => ({ type: "gamepad_axis", axis: name });
const empty: BindingPreset = { id: "test", name: "Test", description: "", bindings: [] };
const part = (id: string, name: string, layout = empty) => partsOf(profile, control(id), layout).find(p => p.key.endsWith(`:${name}`))!;
const targets = (layout: BindingPreset) => layout.bindings.map(r => r.target.type === "gamepad_axis" ? r.target.axis : r.target.type === "keyboard_key" ? r.target.key : r.target.button);

test("the list has the driving controls first, both turn signals as one control and no lamps", () => {
  expect(controls.map(c => c.id)).toEqual(["steering_angle", "brake", "accelerator", "horn", "blinkers", "light_switch"]);
});

describe("one key", () => {
  test("a key instead of a trigger starts with the settings of a key", () => {
    const press = part("accelerator", "press");
    const trigger = assign(empty, profile, press, 0, axis("right_trigger"));
    expect(trigger.bindings[0]).toMatchObject({ mode: "unipolar_axis" });
    const next = assign({ ...trigger, bindings: [{ ...trigger.bindings[0], curve: 3 }] }, profile, press, 0, key("KeyW"));
    expect(next.bindings).toMatchObject([{ id: trigger.bindings[0].id, mode: "threshold_high", threshold: 25, curve: 1, target: key("KeyW") }]);
  });

  test("a pedal cannot have the same key two times", () => {
    const press = part("accelerator", "press"), once = assign(empty, profile, press, 0, key("KeyW"));
    expect(assign(once, profile, press, 1, key("KeyW"))).toBe(once);
    expect(targets(assign(once, profile, press, 1, key("ArrowUp")))).toEqual(["KeyW", "ArrowUp"]);
  });

  test("on, off and each change of a switch have separate keys", () => {
    let layout = assign(empty, profile, part("horn", "on"), 0, key("KeyH"));
    layout = assign(layout, profile, part("horn", "off"), 0, key("KeyJ"));
    layout = assign(layout, profile, part("horn", "change"), 0, key("KeyK"));
    expect(["on", "off", "change"].map(name => targets({ ...layout, bindings: rulesFor(layout, part("horn", name)) }))).toEqual([["KeyH"], ["KeyJ"], ["KeyK"]]);
    expect(targets(assign(layout, profile, part("horn", "off"), 0, null))).toEqual(["KeyH", "KeyK"]);
  });

  test("a new state holds its key when the other states do", () => {
    const held = holdKeys(assign(empty, profile, part("light_switch", "off"), 0, key("Digit1")), control("light_switch"), true);
    const both = assign(held, profile, part("light_switch", "low"), 0, key("Digit2"));
    expect(both.bindings.map(r => [r.position, r.hold])).toEqual([["off", true], ["low", true]]);
    expect(assign(both, profile, part("light_switch", "change"), 0, key("Digit3")).bindings[2].hold).toBeFalsy();
  });
});

describe("steering", () => {
  const [left, right] = steeringSides("steering_angle");
  const stick = steerWithStick(empty, profile, "steering_angle", axis("left_stick_x"));
  const tuned: BindingPreset = { ...stick, bindings: [{ ...stick.bindings[0], deadzone: 4, curve: 2, invert: true }] };

  test("a trigger for one side takes the other trigger along and keeps the settings", () => {
    const layout = steerSide(tuned, profile, right, axis("left_trigger"));
    expect(stickOf(layout, "steering_angle")).toBeUndefined();
    expect(targets({ ...layout, bindings: rulesFor(layout, left) })).toEqual(["right_trigger"]);
    expect(targets({ ...layout, bindings: rulesFor(layout, right) })).toEqual(["left_trigger"]);
    expect(layout.bindings).toMatchObject([{ deadzone: 4, curve: 2, invert: true }, { deadzone: 4, curve: 2, invert: false }]);
  });

  test("another stick keeps the settings, but a trigger for the left side does not count as reversed", () => {
    const moved = steerWithStick(tuned, profile, "steering_angle", axis("right_stick_x"));
    expect(moved.bindings).toMatchObject([{ target: axis("right_stick_x"), deadzone: 4, curve: 2, invert: true }]);
    const triggers = steerSide(stick, profile, left, axis("left_trigger"));
    expect(steerWithStick(triggers, profile, "steering_angle", axis("left_stick_x")).bindings).toMatchObject([{ invert: false }]);
  });

  test("a key for one side removes the stick", () => {
    const layout = steerSide(tuned, profile, left, key("KeyA"));
    expect(layout.bindings).toMatchObject([{ mode: "threshold_low", threshold: -125, target: key("KeyA") }]);
  });

  test("two keys press to the correct side", () => {
    const layout = steerWithKeys(tuned, profile, "steering_angle", "KeyA", "KeyD");
    expect(layout.bindings).toMatchObject([
      { mode: "threshold_low", threshold: -125, target: key("KeyA") }, { mode: "threshold_high", threshold: 125, target: key("KeyD") },
    ]);
  });
});

describe("a key that two controls use", () => {
  let layout = assign(empty, profile, part("accelerator", "press"), 0, key("KeyW"));
  layout = assign(layout, profile, part("horn", "on"), 0, key("KeyW"));
  layout = assign(layout, profile, part("horn", "off"), 0, key("KeyJ"));

  test("the app names the other control and can take the key away from it", () => {
    const press = part("accelerator", "press");
    expect(mappedTo(profile, controls, layout, control("accelerator"), press, key("KeyW"))).toEqual(["Horn"]);
    expect(layout.bindings.length - onlyFor(profile, control("accelerator"), layout, key("KeyW")).bindings.length).toBe(1);
    expect(targets(onlyFor(profile, control("accelerator"), layout, key("KeyW")))).toEqual(["KeyW", "KeyJ"]);
  });

  test("only the state that is active now shows as sent", () => {
    const telemetry = { signals: {}, digital_signals: { horn: false }, output: { keyboard_keys: ["KeyW", "KeyJ"], gamepad_buttons: [] } } as unknown as TelemetrySnapshot;
    const [, on, off] = layout.bindings;
    expect([on, off].map(rule => isSent(profile, telemetry, rule))).toEqual([false, true]);
  });
});

test("an old layout with two keys for a state keeps the first one", () => {
  const first = assign(empty, profile, part("horn", "on"), 0, key("KeyH")).bindings[0];
  const pedals = [0, 1].map(i => ({ ...first, id: `pedal${i}`, signal: "brake", mode: "threshold_high" as const }));
  const layout = { ...empty, bindings: [first, { ...first, id: "second", target: key("KeyJ") }, { ...first, id: "off", invert: true }, ...pedals] };
  expect(oneKeyForEachState(layout).bindings.map(r => r.id)).toEqual([first.id, "off", "pedal0", "pedal1"]);
});
