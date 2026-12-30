import type { ReactNode } from "react";
import type { GamepadAxis, GamepadButton } from "../types";

const outline = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinejoin: "round", opacity: .6 } as const;

const Icon = ({ name, width = 24, children }: { name: string; width?: number; children: ReactNode }) =>
  <svg className={`pad-icon pad-${name}`} width={width} height="24" viewBox={`0 0 ${width} 24`} aria-hidden="true">{children}</svg>;
/** Capital letters with their center at x and y. In this font, they are 0.7 of the font size high. */
const Letters = ({ x, y = 12, size = 9.5, children }: { x: number; y?: number; size?: number; children: string }) =>
  <text x={x} y={y + size * .35} fontSize={size}>{children}</text>;

/** A trigger is a tall lever with its round side to the outside of the controller. */
const Trigger = ({ right }: { right?: boolean }) => <Icon name="trigger" width={26}>
  <path {...outline} transform={right ? undefined : "matrix(-1 0 0 1 26 0)"}
    d="M5.8 2h12.4a3.8 3.8 0 0 1 3.8 3.2C23.5 14.5 20 22 10.8 22H5.6c-2 0-3-1.5-2.2-3.3 2-4.3 2.9-8.5.4-13.6C2.9 3.4 3.9 2 5.8 2z"/>
  <Letters x={right ? 13.2 : 12.4} y={11.5}>{right ? "RT" : "LT"}</Letters>
</Icon>;

/** A bumper is a low bar with one round corner. */
const Bumper = ({ right }: { right?: boolean }) => <Icon name="bumper" width={28}>
  <path {...outline} transform={right ? "matrix(-1 0 0 1 28 0)" : undefined}
    d="M10.5 5H24a2.5 2.5 0 0 1 2.5 2.5v7A3.5 3.5 0 0 1 23 18H4a2.5 2.5 0 0 1-2.5-2.5V14c0-5 4-9 9-9z"/>
  <Letters x={right ? 14 : 14.1} y={11.5}>{right ? "RB" : "LB"}</Letters>
</Icon>;

const Stick = ({ upDown }: { upDown?: boolean }) => <Icon name="stick">
  <circle {...outline} cx="12" cy="12" r="10.5"/>
  <circle cx="12" cy="12" r="3.8" fill="currentColor" opacity=".6"/>
  <path d="M2.8 12l3.7-3.2v6.4zM21.2 12l-3.7-3.2v6.4z" fill="currentColor" transform={upDown ? "rotate(90 12 12)" : undefined}/>
</Icon>;

/** A stick that is pressed down like a button. */
const StickPress = ({ children }: { children: string }) => <Icon name="press">
  <circle {...outline} cx="12" cy="12" r="10.5"/><circle {...outline} strokeWidth="1.2" cx="12" cy="12" r="7.8"/>
  <Letters x={11.9} size={8.5}>{children}</Letters>
</Icon>;

const Letter = ({ children }: { children: string }) => <Icon name={children.toLowerCase()}>
  <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.7"/><Letters x={12} size={11.5}>{children}</Letters>
</Icon>;

/** The D-pad with one side marked. A plain arrow looks like an arrow key. */
const Dpad = ({ turn }: { turn: number }) => <Icon name="dpad">
  <path {...outline} d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z"/><path d="M9 2h6v7H9z" fill="currentColor" transform={`rotate(${turn} 12 12)`}/>
</Icon>;

const ICONS: Partial<Record<GamepadAxis | GamepadButton, ReactNode>> = {
  left_trigger: <Trigger/>, right_trigger: <Trigger right/>,
  left_stick_x: <Stick/>, right_stick_x: <Stick/>, left_stick_y: <Stick upDown/>, right_stick_y: <Stick upDown/>,
  a: <Letter>A</Letter>, b: <Letter>B</Letter>, x: <Letter>X</Letter>, y: <Letter>Y</Letter>,
  lb: <Bumper/>, rb: <Bumper right/>, ls: <StickPress>LS</StickPress>, rs: <StickPress>RS</StickPress>,
  dpad_up: <Dpad turn={0}/>, dpad_right: <Dpad turn={90}/>, dpad_down: <Dpad turn={180}/>, dpad_left: <Dpad turn={270}/>,
};

/** The part of a controller as it looks in the hand. Back and Start have only their name. */
export const ControllerIcon = ({ part }: { part: GamepadAxis | GamepadButton }) => ICONS[part];
export const hasIcon = (part: GamepadAxis | GamepadButton) => part in ICONS;
