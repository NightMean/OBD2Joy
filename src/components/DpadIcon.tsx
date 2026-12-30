import type { GamepadButton } from "../types";

const TURN: Partial<Record<GamepadButton, number>> = { dpad_up: 0, dpad_right: 90, dpad_down: 180, dpad_left: 270 };

/** The D-pad of a controller with one side marked. A plain arrow looks like an arrow key. */
export const DpadIcon = ({ button }: { button: GamepadButton }) =>
  <svg className="dpad-icon" width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" opacity=".6"/>
    <path d="M9 2h6v7H9z" fill="currentColor" transform={`rotate(${TURN[button]} 12 12)`}/>
  </svg>;
