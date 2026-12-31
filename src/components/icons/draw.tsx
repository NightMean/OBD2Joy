import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { SelectorPosition } from "../../types";

/** The state of a control. Without one, the icon shows only what the control is. */
export interface IconState {
  on: boolean;
  position?: SelectorPosition;
  positions?: SelectorPosition[];
  left?: boolean;
  right?: boolean;
  /** The reading of a control that has no fixed positions, such as a fan speed in percent. */
  amount?: { value: number; max: number };
  /** The step counter of a wheel, from 0 to 255. */
  count?: number;
}

/** The ID tells which door, window or direction a shared drawing shows. */
export type Draw = (state: IconState | undefined, id: string) => ReactNode;

export const GREEN = "var(--green)", AMBER = "var(--amber)";

export const text = (p: SelectorPosition | undefined) => p ? `${p.id} ${p.label}`.toLowerCase() : "";
export const isOff = (p: SelectorPosition | undefined) => !p || /^(off|0|none)$/.test(p.id) || /^(off|0)$/i.test(p.label);

export const lit = (on: boolean) => on ? "telltale lit" : "telltale";

/** A button with several positions also has one for its rest. */
export const isPressed = ({ on, position }: IconState) =>
  position ? !isOff(position) && !/\b(rest|released|idle|neutral|not[_ ]pressed)\b/.test(text(position)) : on;

export const simple = (color: string, shape: ReactNode, viewBox = "0 0 24 24", width = 1.9): Draw => state =>
  <svg viewBox={viewBox} className={lit(!state || state.on)} stroke={color} strokeWidth={width}>{shape}</svg>;
export const symbol = (Icon: LucideIcon): Draw => state => <Icon className={lit(!state || state.on)} color={GREEN} strokeWidth={1.9}/>;

/** A drawing that is lit while its button is pressed. */
export const sign = (viewBox: string, width: number, shape: ReactNode): Draw => (state, id) =>
  simple(GREEN, shape, viewBox, width)(state && { ...state, on: isPressed(state) }, id);

/** The word on a button, drawn with lines. */
export const word = (viewBox: string, letters: string) => simple(GREEN, <path d={letters}/>, viewBox, 2.8);

/** What a component gets that finds its details in a name. */
export interface NamedProps { name: string; className?: string }

export const icon = (viewBox: string, color: string, width: number, shape: ReactNode, className?: string) =>
  <svg viewBox={viewBox} className={className} stroke={color} strokeWidth={width}>{shape}</svg>;

export const words = (name: string) => name.replace(/_/g, " ");

/** A button for more or less of something. */
export const change = (name: string) => /\b(up|plus|increase|raise|brighter)\b/.test(words(name)) ? "+" : /\b(down|minus|decrease|lower|darker)\b/.test(words(name)) ? "−" : "";
