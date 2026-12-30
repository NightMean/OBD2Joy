import { controls } from "./locales/en/controls";
import type { BindingTarget, GamepadAxis, GamepadButton } from "./types";

const AXIS_LABELS: Record<GamepadAxis, [string, string]> = {
  left_stick_x: ["Left stick ↔", "L stick ↔"],
  left_stick_y: ["Left stick ↕", "L stick ↕"],
  right_stick_x: ["Right stick ↔", "R stick ↔"],
  right_stick_y: ["Right stick ↕", "R stick ↕"],
  left_trigger: ["Left trigger", "LT"],
  right_trigger: ["Right trigger", "RT"],
};

export const BUTTON_LABELS: Record<GamepadButton, string> = {
  a: "A", b: "B", x: "X", y: "Y", lb: "LB", rb: "RB", ls: "LS", rs: "RS", back: "Back", start: "Start",
  dpad_up: "D-pad ↑", dpad_down: "D-pad ↓", dpad_left: "D-pad ←", dpad_right: "D-pad →",
};

const KEYS: Record<string, string> = {
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc", Backquote: "`", Minus: "-", Equal: "=",
  BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  ControlLeft: "Left Ctrl", ControlRight: "Right Ctrl", ShiftLeft: "Left Shift", ShiftRight: "Right Shift",
  AltLeft: "Left Alt", AltRight: "Right Alt", IntlBackslash: "<",
  CapsLock: "Caps Lock", NumLock: "Num Lock", ScrollLock: "Scroll Lock", PrintScreen: "Print Screen", PageUp: "Page Up", PageDown: "Page Down",
  NumpadDecimal: "Num .", NumpadAdd: "Num +", NumpadSubtract: "Num -", NumpadMultiply: "Num *", NumpadDivide: "Num /",
};

export function keyLabel(code: string): string {
  return KEYS[code] ?? code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ");
}

export function targetLabel(target: BindingTarget, short = false): string {
  if (target.type === "gamepad_axis") return AXIS_LABELS[target.axis][short ? 1 : 0];
  return target.type === "gamepad_button" ? BUTTON_LABELS[target.button] : keyLabel(target.key);
}

/** A keyboard key and a controller button can both be "A". */
export function targetTitle(target: BindingTarget): string {
  return `${target.type === "keyboard_key" ? controls.keyboard : controls.controller}: ${targetLabel(target)}`;
}
