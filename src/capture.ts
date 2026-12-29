import { useEffect, useRef } from "react";
import type { BindingTarget, GamepadAxis, GamepadButton, PlatformCapabilities } from "./types";

const PAD_BUTTONS: Record<number, GamepadButton> = {
  0: "a", 1: "b", 2: "x", 3: "y", 4: "lb", 5: "rb", 8: "back", 9: "start", 10: "ls", 11: "rs",
  12: "dpad_up", 13: "dpad_down", 14: "dpad_left", 15: "dpad_right",
};
const STICK_AXES: GamepadAxis[] = ["left_stick_x", "left_stick_y", "right_stick_x", "right_stick_y"];

/** A text that is equal only for the same key, button or axis. */
export function targetKey(target: BindingTarget): string {
  if (target.type === "keyboard_key") return `key:${target.key}`;
  if (target.type === "gamepad_button") return `button:${target.button}`;
  return `axis:${target.axis}`;
}

function pressedTargets(pad: Gamepad, allowAxis: boolean): BindingTarget[] {
  const targets: BindingTarget[] = [];
  if (allowAxis && pad.buttons[6]?.value > 0.5) targets.push({ type: "gamepad_axis", axis: "left_trigger" });
  if (allowAxis && pad.buttons[7]?.value > 0.5) targets.push({ type: "gamepad_axis", axis: "right_trigger" });
  for (const [index, button] of Object.entries(PAD_BUTTONS)) {
    if (pad.buttons[Number(index)]?.pressed) targets.push({ type: "gamepad_button", button });
  }
  if (allowAxis) STICK_AXES.forEach((axis, index) => {
    if (Math.abs(pad.axes[index] ?? 0) > 0.65) targets.push({ type: "gamepad_axis", axis });
  });
  return targets;
}

interface Options {
  active: boolean;
  allowAxis: boolean;
  capabilities: PlatformCapabilities | null;
  onTarget: (target: BindingTarget) => void;
  onCancel: () => void;
  onUnsupported: (code: string) => void;
}

/** Waits for one key, controller button or axis. Escape cancels. */
export function useCapture(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const { active, allowAxis, capabilities } = options;

  useEffect(() => {
    if (!active) return;
    let rightAlt = 0;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      // Enter still repeats while the key that opened the capture is held.
      if (e.repeat) return;
      if (e.code === "Escape") return latest.current.onCancel();
      window.clearTimeout(rightAlt);
      if (!capabilities?.keyboard_codes.includes(e.code)) return latest.current.onUnsupported(e.code);
      // While it is held, Enter would press the focused button again and reopen the capture.
      const ignoreRepeat = (next: KeyboardEvent) => {
        if (!next.repeat) return;
        next.preventDefault();
        next.stopPropagation();
      };
      window.addEventListener("keydown", ignoreRepeat, true);
      window.addEventListener("keyup", () => window.removeEventListener("keydown", ignoreRepeat, true), { capture: true, once: true });
      const save = () => latest.current.onTarget({ type: "keyboard_key", key: e.code });
      // Many European keyboards report the right Alt key as the left Ctrl key first.
      if (e.code === "ControlLeft") rightAlt = window.setTimeout(save, 30);
      else save();
    };
    // Windows reports only the release of this key.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "PrintScreen" || !capabilities?.keyboard_codes.includes(e.code)) return;
      e.preventDefault();
      latest.current.onTarget({ type: "keyboard_key", key: e.code });
    };

    let frame = 0;
    // Inputs held since the capture opened, such as a worn stick, count only after a release.
    let held: Set<string> | undefined;
    const poll = () => {
      if (!capabilities?.supports_gamepad) return;
      const pressed = new Map<string, BindingTarget>();
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        for (const target of pressedTargets(pad, allowAxis)) pressed.set(`${pad.index} ${targetKey(target)}`, target);
      }
      held = new Set([...(held ?? pressed.keys())].filter(key => pressed.has(key)));
      for (const [key, target] of pressed) {
        if (!held.has(key)) return latest.current.onTarget(target);
      }
      frame = window.requestAnimationFrame(poll);
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    frame = window.requestAnimationFrame(poll);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.clearTimeout(rightAlt);
      window.cancelAnimationFrame(frame);
    };
  }, [active, allowAxis, capabilities]);
}
