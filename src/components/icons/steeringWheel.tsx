import { useEffect, useRef, useState } from "react";
import { ListMusic, Menu, Phone, SkipBack, SkipForward, Undo2 } from "lucide-react";
import { AMBER, GREEN, icon, isPressed, lit, sign, simple, symbol, text, words, type Draw, type IconState, type NamedProps } from "./draw";

/** The bell points to the left, so the sound leaves there. Without `on`, the horn has no sound waves. */
export function HornShape({ on }: { on?: boolean }) {
  return <>
    <path d="M4 2C8 11 17 15.5 28 15.5H54V20.5H28C17 20.5 8 25 4 34Z" fill="currentColor" stroke="currentColor" strokeWidth="2"/>
    <path d="M57 12.5V23.5" stroke="currentColor" strokeWidth="4"/>
    <path d="M24 19V26a8 8 0 0 0 8 8H40a8 8 0 0 0 8-8V19" stroke="currentColor" strokeWidth="4"/>
    {on !== undefined && <g className={on ? "sound on" : "sound"} stroke="currentColor" strokeWidth="3.4">
      <path d="M-4 11Q-8 18 -4 25"/><path d="M-11 6Q-18 18 -11 30"/><path d="M-18 1Q-28 18 -18 35"/>
    </g>}
  </>;
}

/** The pressed direction is lit. A name without a direction shows the whole pad. */
function ArrowPadIcon({ name, className }: NamedProps) {
  const text = words(name);
  const pressed = [["up", 0], ["right", 90], ["down", 180], ["left", 270]].filter(([word]) => new RegExp(`\\b${word}\\b`).test(text)).map(([, turn]) => turn);
  const ok = /\b(ok|enter|confirm|select|press(ed)?|cent(er|re)|middle)\b/.test(text), all = !ok && !pressed.length;
  return icon("0 0 28 28", GREEN, 2, <>
    <circle cx="14" cy="14" r="12.5"/>
    <g fill={GREEN} stroke="none">
      {[0, 90, 180, 270].map(turn => <path key={turn} transform={`rotate(${turn} 14 14)`} opacity={all || pressed.includes(turn) ? 1 : .35}
        d={pressed.includes(turn) ? "M14 3.2L18.8 8.8H9.2Z" : "M14 4L17.5 8H10.5Z"}/>)}
      <circle cx="14" cy="14" r={ok ? 4.4 : 3} opacity={all || ok ? 1 : .35}/>
    </g>
  </>, className);
}

/** Raised diamonds. The rows are flatter and closer at the edges, where the round surface turns away. */
const KNURLS = [[9.1, .9], [11.4, 1.3], [14, 1.45], [16.6, 1.3], [18.9, .9]].map(([y, half], row) =>
  (row % 2 ? [10.6, 14.2, 17.8, 21.4] : [8.8, 12.4, 16, 19.6, 23.2]).map(x => `M${x - 1.5} ${y}l1.5 ${-half}l1.5 ${half}l-1.5 ${half}Z`).join("")).join("");

/** A slim wheel, one that also tilts to the sides, or a wide roller with grooves or a knurled surface. The arrows are empty until the wheel turns, and a press fills the wheel. */
function ScrollWheelIcon({ name, className, shape }: NamedProps & { shape: "slim" | "sideways" | "wide" | "knurled" }) {
  const text = words(name), ends = shape === "sideways" ? ["left", "right"] : ["up", "down"];
  const pressed = /\b(ok|enter|confirm|press(ed)?|push(ed)?|click)\b/.test(text);
  const known = ends.filter(end => new RegExp(`\\b${end}\\b`).test(text));
  // A small empty arrow is hard to see as empty, so it is also less bright beside a filled one.
  const arrow = (end: string, d: string) => known.includes(end) ? <path d={d} fill={GREEN}/> : <path d={d} opacity={known.length || pressed ? .6 : 1}/>;
  const fill = { fill: GREEN, fillOpacity: pressed ? .45 : 0 };
  const arrows = (first: string, second: string) => <g strokeWidth="1.5">{arrow(ends[0], first)}{arrow(ends[1], second)}</g>;
  const lines = (step: number, half: number) => [-2, -1, 0, 1, 2].map(n => `M${12 - half} ${13 + n * step}q${half} ${n * .75} ${2 * half} 0`).join("");
  if (shape === "wide" || shape === "knurled") return icon("3 -3.8 26 35.6", GREEN, 2, <>
    <rect x="5" y="6" width="22" height="16" rx="2.5" {...fill}/>
    {shape === "knurled" ? <path d={KNURLS} fill={GREEN} stroke="none"/>
      : <path d="M8.7 9.7q7.3 -1.4 14.6 0M8.7 12.6q7.3 -.5 14.6 0M8.7 15.4q7.3 .5 14.6 0M8.7 18.3q7.3 1.4 14.6 0" strokeWidth="1.6"/>}
    {arrows("M10.6 2.9H21.4L16 -3Z", "M10.6 25.1H21.4L16 31Z")}
  </>, className);
  return shape === "sideways" ? icon("-5 0 34 26", GREEN, 2, <>
    <path d="M6 7C6 3 8.5 1 12 1S18 3 18 7V19C18 23 15.5 25 12 25S6 23 6 19Z" {...fill}/><path d={lines(3.7, 3.2)} strokeWidth="1.6"/>
    {arrows("M2.3 8V18L-3.8 13Z", "M21.7 8V18L27.8 13Z")}
  </>, className) : icon("3 -5.8 18 37.6", GREEN, 1.9, <>
    <path d="M7 8C7 4.5 9 2.5 12 2.5S17 4.5 17 8V18C17 21.5 15 23.5 12 23.5S7 21.5 7 18Z" {...fill}/><path d={lines(3.3, 2.1)} strokeWidth="1.4"/>
    {arrows("M7 -.3H17L12 -5Z", "M7 26.3H17L12 31Z")}
  </>, className);
}

/** One step of a wheel is too short to see, so its direction stays for a moment. */
const TURN_SHOWN_MS = 400;

function useTurn(count: number | undefined) {
  const last = useRef(count);
  const [turn, setTurn] = useState<"up" | "down">();
  useEffect(() => {
    const before = last.current;
    last.current = count;
    if (before === undefined || count === undefined || before === count) return;
    // The counter starts again at 0 after 255.
    setTurn(((count - before) & 255) < 128 ? "up" : "down");
  }, [count]);
  useEffect(() => {
    if (!turn) return;
    const timer = window.setTimeout(() => setTurn(undefined), TURN_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [turn, count]);
  return turn;
}

function ScrollWheel({ id, state }: { id: string; state?: IconState }) {
  const turn = useTurn(state?.count);
  const names = (state?.positions ?? []).map(text), now = turn ?? text(state?.position);
  const sideways = /tilt|sideways|scroll_(left|right)/.test(id) || /left|right/.test(now)
    || (names.some(n => /left|right/.test(n)) && !names.some(n => /up|down/.test(n)));
  const shape = sideways ? "sideways" : /knurl/.test(id) ? "knurled" : /roller/.test(id) ? "wide" : "slim";
  return <ScrollWheelIcon name={now || id} shape={shape} className={lit(!state || !!turn || isPressed(state))}/>;
}

export const horn: Draw = state => <svg viewBox="-30 -1 92 38" className={lit(!state || state.on)} style={{ color: AMBER }}><HornShape on={!!state?.on}/></svg>;

export const volume: Draw = (state, id) => {
  const name = `${id} ${text(state?.position)}`;
  return simple(GREEN, <>
    <path d="M12 4.7a.7.7 0 0 0-1.2-.5L7.4 7.6A1.4 1.4 0 0 1 6.4 8H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5Z" transform="translate(-1.5 0)"/>
    <path d={/mute/.test(name) ? "M14.3 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M15.5 14.8L21.1 9.2" : /(^|[_ ])(up|plus)/.test(name) ? "M14.8 12h7M18.3 8.5v7" : /(^|[_ ])(down|minus)/.test(name) ? "M14.8 12h7" : "M14.5 9a5 5 0 0 1 0 6M17.9 5.6a9 9 0 0 1 0 12.8"}/>
  </>)(state, id);
};

export const scrollWheel: Draw = (state, id) => <ScrollWheel id={id} state={state}/>;

export const arrowPad: Draw = (state, id) => <ArrowPadIcon name={text(state?.position) || id} className={lit(!state || isPressed(state))}/>;

export const displayReturn = sign("0 0 31 22", 2.1, <>
  <path d="M1.5 12V1.5H20M22 8.5V6H6V17H22V15.5"/><path d="M15 11.5H25.5A4.6 4.6 0 0 1 25.5 20.7H12"/>
  <path d="M10 11.5L15.5 8.3V14.7Z" fill={GREEN} stroke="none"/>
</>);

export const sourceSwitch = sign("0 0 24 24", 2.2, <g transform="translate(12 12)" fill={GREEN}>
  {[0, 120, 240].map(turn => <g key={turn} transform={`rotate(${turn})`}>
    <circle cx="4.5" cy="-7.8" r="1.8" stroke="none"/><path d="M.7 -9A9 9 0 0 0 -6.1 -6.6" fill="none"/>
    <path d="M-8.6 -8.2L-3.9 -4.8L-8.8 -2.2Z" stroke="none"/>
  </g>)}
</g>);

export const voice = sign("0 0 27 22.5", 1.9, <>
  <path d="M2.2 17Q3.9 15.2 2.7 12.6Q1.2 10 1.2 7.6A7.1 7.1 0 0 1 15.3 5.6Q15 7.5 15.6 8.7L17.4 11.8L15.8 12.8L15.2 16.6Q15 17.9 13.5 17.9H11.2Q10.6 17.9 10.2 18.6L8.4 21.4"/>
  <path d="M19.6 13.2Q20.4 14.8 19.6 16.4M22 11.9Q23.6 14.8 22 17.7M24.4 10.6Q26.8 14.8 24.4 19" strokeWidth="1.7"/>
</>);

export const playPause = sign("0 0 28 22", 2.2, <><path d="M3 3.5L14 11L3 18.5Z" fill={GREEN}/><path d="M19 3.5V18.5M25 3.5V18.5" strokeWidth="3"/></>);

export const phone = symbol(Phone);
export const back = symbol(Undo2);
export const menu = symbol(Menu);
export const source = symbol(ListMusic);
export const next = symbol(SkipForward);
export const previous = symbol(SkipBack);
