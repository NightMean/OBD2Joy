import { bindingAvailable, defaultThreshold, modeForAxis, positions } from "./bindings";
import { targetKey } from "./capture";
import { friendlySignalName } from "./controlLabels";
import { controls as t } from "./locales/en/controls";
import type { BindingMode, BindingPreset, BindingRule, BindingTarget, GamepadAxis, OutputFrame, SelectorPosition, TelemetrySnapshot, VehicleProfile } from "./types";

/** One state of a control that can have its own key, such as a gear or the left turn signal. */
export interface Part {
  key: string;
  signal: string;
  label: string;
  /** The binding modes that belong to this part. */
  modes: BindingMode[];
  position?: string;
  /** The off state of a switch. */
  invert?: boolean;
  /** The direction of the steering. A trigger moves only one way, so it belongs to one side. */
  side?: "both" | "left" | "right";
}

/** What the driver sees as one control. The turn signals are two inputs but one control. */
export interface Control {
  id: string;
  name: string;
  kind: "steering" | "pedal" | "gear" | "other";
  signals: string[];
}

const PEDALS = ["clutch", "brake", "accelerator"];
const BLINKERS = ["blinker_left", "blinker_right"];
const NAMES: Record<string, string> = {
  steering_angle: t.steering, clutch: t.clutch, brake: t.brake, accelerator: t.accelerator,
};

/** The inputs that only feed another control, such as the lamp of each turn signal. */
function lampsOf(profile: VehicleProfile) {
  return Object.values(profile.signals).flatMap(s => s.enabled && s.source.type === "lamps" ? s.source.signals : []);
}

export function controlsOf(profile: VehicleProfile): Control[] {
  const list: Control[] = [];
  const add = (kind: Control["kind"], id: string, name = NAMES[id] ?? friendlySignalName(profile, id), signals = [id]) =>
    list.push({ id, name, kind, signals });
  const lamps = lampsOf(profile);
  const enabled = Object.keys(profile.signals).filter(id => profile.signals[id].enabled && !lamps.includes(id));
  const analog = (id: string) => profile.signals[id]?.enabled && profile.signals[id].kind === "analog";
  if (analog("steering_angle")) add("steering", "steering_angle");
  for (const id of PEDALS) if (analog(id)) add("pedal", id);
  if (profile.signals.gear_selector?.enabled && positions(profile.signals.gear_selector).length) add("gear", "gear_selector");
  const both = BLINKERS.every(id => enabled.includes(id) && profile.signals[id].kind === "digital");
  for (const id of enabled) {
    if (list.some(c => c.signals.includes(id))) continue;
    if (both && BLINKERS.includes(id)) add("other", "blinkers", t.turnSignals, BLINKERS);
    else add("other", id);
  }
  return list;
}

const AXIS: BindingMode[] = ["bipolar_axis", "unipolar_axis"];
export const isAxisRule = (rule: BindingRule) => AXIS.includes(rule.mode);
const isTrigger = (target: BindingTarget) =>
  target.type === "gamepad_axis" && (target.axis === "left_trigger" || target.axis === "right_trigger");
/** One direction of the steering on a trigger. The engine reverses the reading for the left side. */
export const isSideTrigger = (rule: BindingRule) => rule.mode === "bipolar_axis" && isTrigger(rule.target);
function belongs(rule: BindingRule, part: Part) {
  if (rule.signal !== part.signal || (part.position && rule.position !== part.position)
    || (part.invert !== undefined && rule.invert !== part.invert)) return false;
  if (part.side && isSideTrigger(rule)) return part.side === (rule.invert ? "left" : "right");
  return part.modes.includes(rule.mode);
}

export function rulesFor(layout: BindingPreset, part: Part) {
  return layout.bindings.filter(rule => belongs(rule, part));
}

/** The usual sign of a gear position: 1 to 7, R, N, + or −. Other labels stay the same. */
export function gearSymbol({ id, label }: SelectorPosition) {
  const text = label.trim();
  if (id === "shift_up" || /^\+$|\(\+\)$/.test(text)) return "+";
  if (id === "shift_down" || /^[-−–]$|\([-−–]\)$/.test(text)) return "−";
  if (/^(r|reverse)$/i.test(text)) return "R";
  if (/^(n|neutral)$/i.test(text)) return "N";
  return /^([1-7])(st|nd|rd|th)?$/i.exec(text)?.[1] ?? text;
}

/** A button that opens the boot. It has no open and closed state of its own. */
export const BOOT_BUTTON = /(boot|trunk|tailgate|liftgate|hatch)_(\w+_)?(button|switch|release|opener|handle)|(power|electric|open|close)_(boot|trunk|tailgate|liftgate|hatch)/;

/** The names of the two states of a switch: on and off. */
export const stateNames = (id: string): [string, string] =>
  /lock/.test(id) ? [t.locked, t.unlocked] : /handbrake|parking_brake/.test(id) ? [t.pulled, t.released] :
  !BOOT_BUTTON.test(id) && /door|boot|trunk|tailgate|liftgate|bonnet|(^|_)hood/.test(id) ? [t.doorOpen, t.doorClosed] : [t.on, t.off];

export function positionLabel(control: Control, position: SelectorPosition) {
  if (control.kind !== "gear") return position.label;
  const symbol = gearSymbol(position);
  return symbol === "+" || symbol === "−" ? t.manual(symbol) : symbol;
}

/** Steering has one part for a stick, and one for each direction with keys or triggers. */
export function partsOf(profile: VehicleProfile, control: Control, layout: BindingPreset): Part[] {
  return control.signals.flatMap((signal): Part[] => {
    const definition = profile.signals[signal];
    const part = (key: string, label: string, modes: BindingMode[], position?: string): Part =>
      ({ key: `${signal}:${key}`, signal, label, modes, position });
    switch (definition.kind) {
      case "selector":
        return [...positions(definition).map(p => part(p.id, positionLabel(control, p), ["selector_hold"], p.id)), part("change", t.eachChange, ["on_change"])];
      case "rotary":
        return [part("down", t.turnDown, ["rotary_dec"]), part("up", t.turnUp, ["rotary_inc"])];
      case "digital": {
        const [on, off] = stateNames(signal), side = signal.endsWith("left") ? t.left : t.right;
        const label = (state: string) => control.signals.length < 2 ? state : `${side}: ${state}`;
        return [{ ...part("on", label(on), ["digital_hold"]), invert: false }, { ...part("off", label(off), ["digital_hold"]), invert: true },
          part("change", label(t.eachChange), ["on_change"])];
      }
    }
    if ((definition.range?.min ?? 0) >= 0) return [part("press", control.name, [...AXIS, "threshold_high", "threshold_low"])];
    const rules = layout.bindings.filter(r => r.signal === signal);
    const axis: Part = { ...part("axis", control.name, AXIS), side: "both" };
    const sides = steeringSides(signal);
    const onStick = (r: BindingRule) => isAxisRule(r) && !isSideTrigger(r);
    if (rules.every(onStick)) return [axis];
    return rules.some(onStick) ? [axis, ...sides] : sides;
  });
}

let created = 0;
const newId = () => `rule_${Date.now()}_${created++}`;

function modeFor(profile: VehicleProfile, part: Part, target: BindingTarget): BindingMode {
  if (target.type === "gamepad_axis") return modeForAxis(target.axis, profile.signals[part.signal]);
  return part.modes.find(mode => !AXIS.includes(mode)) ?? "threshold_high";
}

function newRule(profile: VehicleProfile, part: Part, target: BindingTarget): BindingRule {
  const mode = modeFor(profile, part, target);
  const threshold = mode === "threshold_high" || mode === "threshold_low";
  return {
    id: newId(), signal: part.signal, enabled: true, target, mode, position: part.position, invert: part.invert ?? false, curve: 1,
    threshold: threshold ? defaultThreshold(profile.signals[part.signal], mode) : undefined,
    hysteresis: threshold ? 2 : undefined,
  };
}

/** Sets or removes the key number `index` of a part. */
export function assign(layout: BindingPreset, profile: VehicleProfile, part: Part, index: number, target: BindingTarget | null): BindingPreset {
  const current = rulesFor(layout, part)[index];
  if (target && rulesFor(layout, part).some((r, i) => i !== index && targetKey(r.target) === targetKey(target))) return layout;
  if (!target) return { ...layout, bindings: layout.bindings.filter(r => r !== current) };
  if (part.side && isTrigger(target)) {
    const next = sideTrigger(layout, profile, part.signal, target, part.side === "left");
    return { ...layout, bindings: current ? layout.bindings.map(r => r === current ? next : r) : [...layout.bindings, next] };
  }
  if (!current) {
    const next = newRule(profile, part, target);
    // All states of a control press their keys in the same way.
    const hold = isStateRule(next) && layout.bindings.some(r => r.signal === part.signal && r.hold);
    return { ...layout, bindings: [...layout.bindings, hold ? { ...next, hold } : next] };
  }
  const wasAxis = isAxisRule(current), axis = target.type === "gamepad_axis";
  // An axis and a key use different settings, so a change of the type starts with the defaults.
  const next = wasAxis !== axis ? { ...newRule(profile, part, target), id: current.id }
    : { ...current, target, enabled: true, mode: axis ? modeForAxis(target.axis, profile.signals[part.signal], current.min_override) : current.mode };
  return { ...layout, bindings: layout.bindings.map(r => r === current ? next : r) };
}

/** A steering axis with the range, the dead zone and the response that the steering already has. */
function steeringAxis(layout: BindingPreset, profile: VehicleProfile, signal: string, target: BindingTarget): BindingRule {
  const own = layout.bindings.find(r => r.signal === signal && isAxisRule(r));
  const fresh = newRule(profile, { key: "axis", signal, label: "", modes: AXIS }, target);
  return own ? { ...own, id: fresh.id, target, mode: fresh.mode, enabled: true, invert: !isSideTrigger(own) && own.invert } : fresh;
}
const sideTrigger = (layout: BindingPreset, profile: VehicleProfile, signal: string, target: BindingTarget, left: boolean) =>
  ({ ...steeringAxis(layout, profile, signal, target), invert: left });
const withSteering = (layout: BindingPreset, signal: string, rules: BindingRule[]): BindingPreset =>
  ({ ...layout, bindings: [...layout.bindings.filter(r => r.signal !== signal), ...rules] });

/** The two directions of the steering, also while one stick covers both. */
export const steeringSides = (signal: string): Part[] => [
  { key: `${signal}:left`, signal, label: t.steerLeft, modes: ["threshold_low"], side: "left" },
  { key: `${signal}:right`, signal, label: t.steerRight, modes: ["threshold_high"], side: "right" },
];
export const stickOf = (layout: BindingPreset, signal: string) =>
  layout.bindings.find(r => r.signal === signal && isAxisRule(r) && !isSideTrigger(r));

/** Steering is either one stick, or one key, button or trigger for each side. */
export const steerWithStick = (layout: BindingPreset, profile: VehicleProfile, signal: string, target: BindingTarget) =>
  withSteering(layout, signal, [steeringAxis(layout, profile, signal, target)]);

/** Sets one side. A stick covers both sides, so it goes away, and a trigger takes the other trigger along. */
export function steerSide(layout: BindingPreset, profile: VehicleProfile, side: Part, target: BindingTarget): BindingPreset {
  if (!stickOf(layout, side.signal)) return assign(layout, profile, side, 0, target);
  if (!isTrigger(target)) return assign(withSteering(layout, side.signal, []), profile, side, 0, target);
  const chosen = target.type === "gamepad_axis" && target.axis === "left_trigger";
  const triggers: GamepadAxis[] = chosen === (side.side === "left") ? ["left_trigger", "right_trigger"] : ["right_trigger", "left_trigger"];
  return withSteering(layout, side.signal, triggers.map((axis, i) => sideTrigger(layout, profile, side.signal, { type: "gamepad_axis", axis }, i === 0)));
}

export function steerWithKeys(layout: BindingPreset, profile: VehicleProfile, signal: string, left: string, right: string): BindingPreset {
  const rule = (mode: BindingMode, key: string) =>
    newRule(profile, { key: mode, signal, label: "", modes: [mode] }, { type: "keyboard_key", key });
  return withSteering(layout, signal, [rule("threshold_low", left), rule("threshold_high", right)]);
}

function sends(output: OutputFrame, target: BindingTarget) {
  switch (target.type) {
    case "keyboard_key": return output.keyboard_keys.includes(target.key);
    case "gamepad_button": return output.gamepad_buttons.includes(target.button);
    case "gamepad_axis": return output[target.axis] !== 0;
  }
}

/** The position of a selector now, if the car reports a known one. */
export function currentPosition(profile: VehicleProfile, telemetry: TelemetrySnapshot, signal: string) {
  const value = telemetry.signals[signal];
  return positions(profile.signals[signal]).find(p => p.value === value);
}

/** Whether this binding is sent now. Two controls can share a key, so the control itself must be active too. */
export function isSent(profile: VehicleProfile, telemetry: TelemetrySnapshot, rule: BindingRule) {
  if (!rule.enabled || !bindingAvailable(profile, rule) || !sends(telemetry.output, rule.target)) return false;
  if (rule.mode === "selector_hold") return currentPosition(profile, telemetry, rule.signal)?.id === rule.position;
  if (rule.mode === "digital_hold") return telemetry.digital_signals[rule.signal] !== rule.invert;
  if (isSideTrigger(rule) && (profile.signals[rule.signal].range?.min ?? 0) < 0) return telemetry.signals[rule.signal] < 0 === rule.invert;
  return true;
}

/** The enabled keys of other controls that send the same key, button or axis. */
function othersWith(profile: VehicleProfile, own: Control | undefined, layout: BindingPreset, target: BindingTarget) {
  const key = targetKey(target);
  return layout.bindings.filter(r => r.enabled && !own?.signals.includes(r.signal) && bindingAvailable(profile, r) && targetKey(r.target) === key);
}
const namesOf = (controls: Control[], rules: BindingRule[]) =>
  controls.filter(c => rules.some(r => c.signals.includes(r.signal))).map(c => c.name);

/** The names of other controls that send the same key, button or axis. */
export function sharedWith(profile: VehicleProfile, controls: Control[], layout: BindingPreset, rule: BindingRule) {
  if (!rule.enabled) return [];
  return namesOf(controls, othersWith(profile, controls.find(c => c.signals.includes(rule.signal)), layout, rule.target));
}

/** The names of the other controls, and of the other parts of this control, that already use a target. */
export function mappedTo(profile: VehicleProfile, controls: Control[], layout: BindingPreset, own: Control, part: Part, target: BindingTarget) {
  const parts = partsOf(profile, own, layout).filter(p => p.key !== part.key && rulesFor(layout, p).some(r => r.enabled && targetKey(r.target) === targetKey(target)));
  return [...parts.map(p => p.label), ...namesOf(controls, othersWith(profile, own, layout, target))];
}

/** Takes a key, button or axis away from the other controls of this car. */
export function onlyFor(profile: VehicleProfile, own: Control, layout: BindingPreset, target: BindingTarget): BindingPreset {
  const others = othersWith(profile, own, layout, target);
  return { ...layout, bindings: layout.bindings.filter(r => !others.includes(r)) };
}

/** Uses all keys of a control again. */
export const turnOn = (layout: BindingPreset, control: Control): BindingPreset =>
  ({ ...layout, bindings: layout.bindings.map(r => control.signals.includes(r.signal) ? { ...r, enabled: true } : r) });

/** The keys of the states of a control. The key for each change is always a short press. */
const isStateRule = (rule: BindingRule) => rule.mode === "digital_hold" || rule.mode === "selector_hold";
const stateRules = (layout: BindingPreset, control: Control) => layout.bindings.filter(r => control.signals.includes(r.signal) && isStateRule(r));
export const hasStateKeys = (layout: BindingPreset, control: Control) => stateRules(layout, control).length > 0;
export const holdsKeys = (layout: BindingPreset, control: Control) => stateRules(layout, control).some(r => r.hold);
export function holdKeys(layout: BindingPreset, control: Control, hold: boolean): BindingPreset {
  const keys = stateRules(layout, control);
  return { ...layout, bindings: layout.bindings.map(r => keys.includes(r) ? { ...r, hold } : r) };
}

/** A state of a switch has one key. An older layout can have more, and the user could not see or remove them. */
export function oneKeyForEachState(layout: BindingPreset): BindingPreset {
  const seen = new Set<string>();
  const bindings = layout.bindings.filter(r => {
    if (r.mode !== "digital_hold" && r.mode !== "on_change") return true;
    const state = `${r.signal} ${r.mode} ${r.mode === "digital_hold" && r.invert}`;
    return !seen.has(state) && !!seen.add(state);
  });
  return bindings.length === layout.bindings.length ? layout : { ...layout, bindings };
}

/** Whether a stick or a trigger follows the full travel of the control. Keys use no calibration. */
export const followsTravel = (profile: VehicleProfile, layout: BindingPreset, control: Control) =>
  layout.bindings.some(r => r.enabled && r.signal === control.id && isAxisRule(r) && bindingAvailable(profile, r));
