import type { ReactNode } from "react";

/** The buttons for the menus on the steering wheel. A front or rear wheel of the car is not one. */
export const ARROW_PAD = /^(?!.*(speed|pressure|ty?re|tire|temp|front|rear)).*(arrow|cursor|d_?pad|nav|navigation|menu|wheel|mfd|display|cluster)_(\w+_)?(up|down|left|right|ok|enter)(_button)?$|(^|_)(arrow_(pad|keys|buttons)|d_?pad)(_|$)|(^|_)(up|down|left|right)_arrow|(^|_)(ok|enter)(_button)?$/;
export const SCROLL_WHEEL = /scroll|knurl|roller(?!_?(blind|shade))|thumb_?wheel/;
/** The return button of the display between the gauges. */
export const DISPLAY_RETURN = /^((steering_)?wheel_|menu_)?return(_button)?$|(display|cluster|mfd|maxi_?dot|instruments?)_(back|return)/;
export const DIFFERENTIAL_LOCK = /(^|_)(e_?)?diff(erential)?_?(\w+_)?lock|lock\w*_diff(erential)?(_|$)/;

export const BRIGHTNESS = /brightness|dimmer|(instrument|panel|dash\w*|cluster|gauges?)_(back)?(light|illumination)/;
export const BLIND_SPOT = /blind_?spot|(^|_)(bsm|bsd|bcw|bca)(_|$)|side_assist/;
export const CRUISE_RESUME = /(^|_)(res|resume)(_|$)/;
export const CRUISE_SET = /(^|_)(cruise|acc|limiter)_set(_(button|plus|minus|accel|decel))?$|^set(_(button|plus|minus|accel|decel))?$/;

interface Props { name: string; className?: string }

const G = "var(--green)", A = "var(--amber)";
const icon = (viewBox: string, color: string, width: number, shape: ReactNode, className?: string) =>
  <svg viewBox={viewBox} className={className} stroke={color} strokeWidth={width}>{shape}</svg>;
const words = (name: string) => name.replace(/_/g, " ");

const HOUSING = "M6.5 3.3Q15 1.7 23.5 3.3A3 3 0 0 1 26 6.3V15.5A2.5 2.5 0 0 1 23.5 18H7.5A3.5 3.5 0 0 1 4 14.5V6.3A3 3 0 0 1 6.5 3.3Z";
const FOOT = "M21.5 18.3L28 21.5L27.6 16.5L26 15Z";

/** Both outside mirrors with the chosen one lit, the heating of the mirrors, or the mirror inside the car. */
export function MirrorIcon({ name, className }: Props) {
  const text = words(name);
  if (/heat|defrost|demist/.test(text)) return icon("2.5 1 27 25", G, 2.2, <>
    <path d={HOUSING}/><path d={FOOT} fill={G} strokeWidth="1"/>
    {[9.5, 15, 20.5].map(x => <g key={x}>
      <path d={`M${x - .3} 24.5c1.6-1.7 1.6-3.5 .3-5.3s-1.3-3.5 .1-5.2 1-2.6 0-4`} strokeWidth="1.7"/>
      <path d={`M${x - 1.9} 10.2L${x} 6.3L${x + 1.9} 10.2Z`} fill={G} stroke="none"/>
    </g>)}
  </>, className);
  if (/inside|interior|inner|rear ?view/.test(text)) return icon("0 0 38 24", G, 2.3, <>
    <path d="M6.5 8.5Q19 6 31.5 8.5A4 4 0 0 1 35 12.5L34 18.5A3 3 0 0 1 31 21.2Q19 23 7 21.2A3 3 0 0 1 4 18.5L3 12.5A4 4 0 0 1 6.5 8.5Z" fill={G} fillOpacity=".22"/>
    <path d="M19 7V2.5M14.5 2H23.5" strokeWidth="3"/><path d="M17 11.5L11.5 17M22 12L17.5 16.5" strokeWidth="1.9"/>
  </>, className);
  const none = /\b(off|0|none|neither|neutral|cent(er|re)|middle)\b/.test(text);
  const left = /left|driver/.test(text), right = /right|passenger/.test(text);
  const mirror = (on: boolean, shine: string) => <g opacity={on ? 1 : .3}>
    <path d={HOUSING} fill={G} fillOpacity={on ? .22 : 0}/><path d={FOOT} fill={G} strokeWidth="1"/><path d={shine} strokeWidth="2"/>
  </g>;
  // The light falls on both mirrors from the same side.
  return icon("2.5 1 59 21.5", G, 3, <>
    {mirror(!none && (left || !right), "M19.5 7.5L13.5 13.7M13.5 7.5L9.5 11.7")}
    <g transform="matrix(-1 0 0 1 64 0)">{mirror(!none && (right || !left), "M10.5 7.5L16.5 13.7M16.5 7.5L20.5 11.7")}</g>
  </>, className);
}

/** The pressed direction is lit. A name without a direction shows the whole pad. */
export function ArrowPadIcon({ name, className }: Props) {
  const text = words(name);
  const pressed = [["up", 0], ["right", 90], ["down", 180], ["left", 270]].filter(([word]) => new RegExp(`\\b${word}\\b`).test(text)).map(([, turn]) => turn);
  const ok = /\b(ok|enter|confirm|select|press(ed)?|cent(er|re)|middle)\b/.test(text), all = !ok && !pressed.length;
  return icon("0 0 28 28", G, 2, <>
    <circle cx="14" cy="14" r="12.5"/>
    <g fill={G} stroke="none">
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
export function ScrollWheelIcon({ name, className, shape }: Props & { shape: "slim" | "sideways" | "wide" | "knurled" }) {
  const text = words(name), ends = shape === "sideways" ? ["left", "right"] : ["up", "down"];
  const pressed = /\b(ok|enter|confirm|press(ed)?|push(ed)?|click)\b/.test(text);
  const known = ends.filter(end => new RegExp(`\\b${end}\\b`).test(text));
  // A small empty arrow is hard to see as empty, so it is also less bright beside a filled one.
  const arrow = (end: string, d: string) => known.includes(end) ? <path d={d} fill={G}/> : <path d={d} opacity={known.length || pressed ? .6 : 1}/>;
  const fill = { fill: G, fillOpacity: pressed ? .45 : 0 };
  const arrows = (first: string, second: string) => <g strokeWidth="1.5">{arrow(ends[0], first)}{arrow(ends[1], second)}</g>;
  const lines = (step: number, half: number) => [-2, -1, 0, 1, 2].map(n => `M${12 - half} ${13 + n * step}q${half} ${n * .75} ${2 * half} 0`).join("");
  if (shape === "wide" || shape === "knurled") return icon("3 -3.8 26 35.6", G, 2, <>
    <rect x="5" y="6" width="22" height="16" rx="2.5" {...fill}/>
    {shape === "knurled" ? <path d={KNURLS} fill={G} stroke="none"/>
      : <path d="M8.7 9.7q7.3 -1.4 14.6 0M8.7 12.6q7.3 -.5 14.6 0M8.7 15.4q7.3 .5 14.6 0M8.7 18.3q7.3 1.4 14.6 0" strokeWidth="1.6"/>}
    {arrows("M10.6 2.9H21.4L16 -3Z", "M10.6 25.1H21.4L16 31Z")}
  </>, className);
  return shape === "sideways" ? icon("-5 0 34 26", G, 2, <>
    <path d="M6 7C6 3 8.5 1 12 1S18 3 18 7V19C18 23 15.5 25 12 25S6 23 6 19Z" {...fill}/><path d={lines(3.7, 3.2)} strokeWidth="1.6"/>
    {arrows("M2.3 8V18L-3.8 13Z", "M21.7 8V18L27.8 13Z")}
  </>, className) : icon("3 -5.8 18 37.6", G, 1.9, <>
    <path d="M7 8C7 4.5 9 2.5 12 2.5S17 4.5 17 8V18C17 21.5 15 23.5 12 23.5S7 21.5 7 18Z" {...fill}/><path d={lines(3.3, 2.1)} strokeWidth="1.4"/>
    {arrows("M7 -.3H17L12 -5Z", "M7 26.3H17L12 31Z")}
  </>, className);
}

/** A lock on the axle, or on the shaft between both axles. */
export function DifferentialLockIcon({ name, className }: Props) {
  const axle = /rear|front/.test(name);
  return icon("0 0 26 28", A, 2.2, <>
    <path d="M4 2.5V8.5M22 2.5V8.5M4 19.5V25.5M22 19.5V25.5" strokeWidth="4"/>
    <g transform={/front/.test(name) ? "matrix(1 0 0 -1 0 28)" : undefined}>
      <path d={axle ? "M4 5.5H22M4 22.5H7M19 22.5H22M13 5.5V15" : "M4 5.5H22M4 22.5H22M13 5.5V7.5M13 19V22.5"}/>
    </g>
    <g transform={`translate(13 ${axle ? /front/.test(name) ? 6 : 21 : 14})`}>
      <rect x="-4.5" y="-1.5" width="9" height="6.5" rx="1.2" fill={A} strokeWidth="1"/>
      <path d="M-2.6 -1.5V-3.3A2.6 2.6 0 0 1 2.6 -3.3V-1.5" strokeWidth="1.8"/>
    </g>
  </>, className);
}

/** A curved blade with a flat outer edge. Rounded ends would look like a flower. */
function blade(blades: number) {
  const at = (radius: number, degrees: number) => {
    const angle = degrees * Math.PI / 180;
    return `${(radius * Math.sin(angle)).toFixed(2)} ${(-radius * Math.cos(angle)).toFixed(2)}`;
  };
  const step = 360 / blades, width = .66 * step;
  return `M${at(2.9, -.3 * step)}Q${at(7.5, -.35 * step)} ${at(11.5, 0)}A11.5 11.5 0 0 1 ${at(11.5, width)}Q${at(6.5, .45 * step)} ${at(2.9, .3 * step)}Z`;
}

/** One blade for each speed, and the blades up to the current speed are lit. Without known speeds, four blades share the range. */
export function FanIcon({ name, className, speed, speeds }: Props & { speed?: number; speeds?: number }) {
  const blades = speeds && Number.isInteger(speeds) && speeds >= 3 && speeds <= 8 ? speeds : 4;
  const lit = speed === undefined ? blades : Math.ceil(blades * Math.min(1, speed / (speeds || blades)));
  const sign = change(name), shape = blade(blades);
  return icon(sign ? "0 0 35 24" : "0 0 24 24", G, .8, <>
    <g transform="translate(12 12)" fill={G}>
      {Array.from({ length: blades }, (_, i) => <path key={i} transform={`rotate(${i * 360 / blades})`} opacity={i < lit ? 1 : .3} d={shape} stroke="none"/>)}
      <circle r="1.7" stroke="none"/>
    </g>
    {sign && <path d={sign === "+" ? "M27 12H34M30.5 8.5V15.5" : "M27 12H34"} strokeWidth="2.2"/>}
  </>, className);
}

/** A button for more or less of something. */
const change = (name: string) => /\b(up|plus|increase|raise|brighter)\b/.test(words(name)) ? "+" : /\b(down|minus|decrease|lower|darker)\b/.test(words(name)) ? "−" : "";

/** The brightness of the instruments: a bulb under the scale of a gauge. */
export function BrightnessIcon({ name, className }: Props) {
  const sign = change(name);
  return icon(sign ? "0 0 40 25" : "0 0 30 25", G, 2.1, <>
    <path d="M5 11.5L1.8 8Q15 -4 28.2 8L25 11.5M10 3V6M20 3V6"/>
    <path d="M12.5 17.5A5 5 0 1 1 17.5 17.5V23.5H12.5ZM12.5 20.5H17.5" strokeWidth="1.9"/>
    {sign && <path d={sign === "+" ? "M31 15H39M35 11V19" : "M31 15H39"} strokeWidth="2.4"/>}
  </>, className);
}

/** Simple signs with the size of each drawing. */
export const SIGNS = {
  window: ["0 0 34 28", 2.2, <><path d="M4 25V14.5L13 3.5H29V25ZM4.5 14.5H29"/><path d="M8.3 13.5L13.3 9H28V14Z" fill={G} stroke="none"/></>],
  fuelDoor: ["0 0 27 26", 2.2, <>
    <g style={{ strokeLinejoin: "miter", strokeLinecap: "butt" }}><path d="M4 24V2.5H15.5V24M1 24H18.5"/><path d="M7 5.5H12.5V10.5H7Z" fill={G} stroke="none"/></g>
    <path d="M15.5 14H18.5V19.5A2.2 2.2 0 0 0 23 19.5V8.5L18.8 4.2"/>
  </>],
  start: ["0 0 28 28", 2.2, <><circle cx="14" cy="14" r="12.5"/><path d="M14 6.5V13M9.7 9A6.7 6.7 0 1 0 18.3 9" strokeWidth="2.6"/></>],
  camera: ["0 0 30 24", 2.2, <><path d="M2 8A2.5 2.5 0 0 1 4.5 5.5H15A2.5 2.5 0 0 1 17.5 8V16A2.5 2.5 0 0 1 15 18.5H4.5A2.5 2.5 0 0 1 2 16ZM17.5 10L22 7V17L17.5 14"/><path d="M26 4.5Q29.5 12 26 19.5"/></>],
  // The other car drives beside the rear of the own car.
  blindSpot: ["0 0 29 26", 1.8, <>
    <g fill="var(--text)" fillRule="evenodd" stroke="none">
      <path transform="translate(2 0)" d="M20.5 .8C23.4 .8 24.6 1.7 24.8 4.2L25 6.6V16.3C25 19.2 23.6 20.3 20.5 20.3S16 19.2 16 16.3V6.6L16.2 4.2C16.4 1.7 17.6 .8 20.5 .8ZM17.2 7.4Q20.5 5.5 23.8 7.4L23 9.8Q20.5 8.9 18 9.8ZM18 15.4Q20.5 16.1 23 15.4L23.7 17.7Q20.5 18.8 17.3 17.7Z"/>
      <path d="M6.5 11.8C9.4 11.8 10.6 12.7 10.8 15.2L11 17.6V25.5H9.6V20.5L9 20.8Q6.5 19.9 4 20.8L3.4 20.5V25.5H2V17.6L2.2 15.2C2.4 12.7 3.6 11.8 6.5 11.8ZM3.2 18.4Q6.5 16.5 9.8 18.4L9 20.8Q6.5 19.9 4 20.8ZM4.6 22.5H8.4V25.5H4.6Z"/>
    </g>
    <path d="M16.4 16.8Q15.5 20 17.8 22.2M13.6 15Q12.2 20.6 16 24.4" strokeWidth="1.8"/>
  </>],
  tailgate: ["0 0 38 19.5", 2, <>
    <path d="M26 5H14Q10 6.5 7.2 8.7Q1.2 9.4 1.2 12.5V13.5Q1.3 15 3.6 15A3 3 0 0 0 9.6 15H21.4A3 3 0 0 0 27.4 15H28.4Q30.6 11 27.9 7M26 5L30 2L33.3 2.7"/>
    <path d="M35.9 7.8Q36 12 33.8 15.3" strokeWidth="1.6"/><path d="M36 5L38 8.6H33.9ZM32.3 17.5L32.5 13.5L36 15.7Z" fill={G} stroke="none"/>
  </>],
  sourceSwitch: ["0 0 24 24", 2.2, <g transform="translate(12 12)" fill={G}>
    {[0, 120, 240].map(turn => <g key={turn} transform={`rotate(${turn})`}>
      <circle cx="4.5" cy="-7.8" r="1.8" stroke="none"/><path d="M.7 -9A9 9 0 0 0 -6.1 -6.6" fill="none"/>
      <path d="M-8.6 -8.2L-3.9 -4.8L-8.8 -2.2Z" stroke="none"/>
    </g>)}
  </g>],
  displayReturn: ["0 0 31 22", 2.1, <>
    <path d="M1.5 12V1.5H20M22 8.5V6H6V17H22V15.5"/><path d="M15 11.5H25.5A4.6 4.6 0 0 1 25.5 20.7H12"/>
    <path d="M10 11.5L15.5 8.3V14.7Z" fill={G} stroke="none"/>
  </>],
  voice: ["0 0 27 22.5", 1.9, <>
    <path d="M2.2 17Q3.9 15.2 2.7 12.6Q1.2 10 1.2 7.6A7.1 7.1 0 0 1 15.3 5.6Q15 7.5 15.6 8.7L17.4 11.8L15.8 12.8L15.2 16.6Q15 17.9 13.5 17.9H11.2Q10.6 17.9 10.2 18.6L8.4 21.4"/>
    <path d="M19.6 13.2Q20.4 14.8 19.6 16.4M22 11.9Q23.6 14.8 22 17.7M24.4 10.6Q26.8 14.8 24.4 19" strokeWidth="1.7"/>
  </>],
  playPause: ["0 0 28 22", 2.2, <><path d="M3 3.5L14 11L3 18.5Z" fill={G}/><path d="M19 3.5V18.5M25 3.5V18.5" strokeWidth="3"/></>],
} as const satisfies Record<string, [string, number, ReactNode]>;

/** The words on the buttons of the cruise control, with the size of each drawing. */
export const CRUISE_WORDS = {
  resume: ["0 0 36.6 18", "M2 15.8V2.2H6.5A3.9 3.9 0 0 1 6.5 10H2M6.5 10L10.5 15.8M21.5 2.2H15.5V15.8H21.5M15.5 9H20.7M34 4.6C33.3 3 32 2.2 30.2 2.2C27.8 2.2 26.2 3.5 26.2 5.5C26.2 9.9 34.6 7.9 34.6 12.3C34.6 14.5 32.8 15.8 30.4 15.8C28.2 15.8 26.6 14.9 25.8 13.1"],
  set: ["0 0 36.5 18", "M10.2 4.6C9.5 3 8.2 2.2 6.4 2.2C4 2.2 2.4 3.5 2.4 5.5C2.4 9.9 10.8 7.9 10.8 12.3C10.8 14.5 9 15.8 6.6 15.8C4.4 15.8 2.8 14.9 2 13.1M21.8 2.2H15.8V15.8H21.8M15.8 9H21M25.5 2.2H34.5M30 2.2V15.8"],
} as const;
