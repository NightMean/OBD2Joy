import { useEffect, useRef, type ReactNode } from "react";
import {
  Armchair, ChevronLeft, ChevronRight, CircleParking, Droplets, Gauge, Heater, Mic, PackageOpen, Phone, RefreshCw, Route, SkipBack, SkipForward,
  Snowflake, Volume1, Volume2, type LucideIcon,
} from "lucide-react";
import type { SelectorPosition } from "../types";

/** The state of a control. Without one, the icon shows only what the control is. */
export interface IconState {
  on: boolean;
  position?: SelectorPosition;
  positions?: SelectorPosition[];
  left?: boolean;
  right?: boolean;
}

const text = (p: SelectorPosition | undefined) => p ? `${p.id} ${p.label}`.toLowerCase() : "";
const isOff = (p: SelectorPosition | undefined) => !p || /^(off|0|none)$/.test(p.id) || /^(off|0)$/i.test(p.label);

/** Seconds for one sweep and the pause after it. */
function wiperSpeed({ on, position, positions = [] }: IconState) {
  if (!position) return on ? { sweep: 1.1, pause: 0 } : undefined;
  if (isOff(position)) return undefined;
  const name = text(position);
  if (/\bint|auto|\bi$/.test(name)) return { sweep: 1.3, pause: 1.6 };
  if (/fast|high/.test(name)) return { sweep: 0.55, pause: 0 };
  if (/slow|low/.test(name)) return { sweep: 1.4, pause: 0 };
  // Without a known name, each further position is faster.
  const step = positions.filter(p => !isOff(p) && !/\bint|auto|\bi$/.test(text(p))).findIndex(p => p.id === position.id);
  return { sweep: Math.max(0.5, 1.4 - 0.65 * step), pause: 0 };
}

function Wipers({ state }: { state?: IconState }) {
  const arm = useRef<SVGPathElement>(null);
  const speed = state && wiperSpeed(state);
  const { sweep = 0, pause = 0 } = speed ?? {};
  const now = useRef({ sweep, pause });
  const start = useRef(() => {});
  now.current = { sweep, pause };

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    const motion = arm.current!.animate(
      [{ transform: "rotate(-58deg)" }, { transform: "rotate(58deg)" }, { transform: "rotate(-58deg)" }],
      { duration: 1000, easing: "ease-in-out" });
    motion.cancel();
    start.current = () => {
      window.clearTimeout(timer);
      if (!now.current.sweep) return; // A sweep that runs now ends at its resting place.
      motion.updatePlaybackRate(1 / now.current.sweep);
      if (motion.playState !== "running") motion.play();
    };
    motion.onfinish = () => {
      motion.cancel();
      if (now.current.sweep) timer = window.setTimeout(start.current, now.current.pause * 1000);
    };
    return () => { window.clearTimeout(timer); motion.onfinish = null; motion.cancel(); };
  }, []);
  useEffect(() => start.current(), [sweep, pause]);

  return <svg viewBox="0 0 60 44" className={lit(!state || !!speed)} stroke="var(--green)" strokeWidth="3">
    <path d="M4 13Q30 -3 56 13L48 35Q30 25 12 35Z"/>
    <path ref={arm} className="wiper-arm" d="M30 36V11"/>
  </svg>;
}

const lit = (on: boolean) => on ? "telltale lit" : "telltale";

/** The bell points to the left, so the sound leaves there. */
/** Without `on`, the horn has no sound waves. */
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

function Lamp({ x, color, on, beams = on, flip, fog }: { x: number; color: string; on: boolean; beams?: boolean; flip?: boolean; fog?: boolean }) {
  return <g transform={`translate(${x} 22)${flip ? " scale(-1 1)" : ""}`} stroke={color} strokeWidth="3">
    <path className={lit(on)} d="M0 -14C-14 -14 -20 -8 -20 0S-14 14 0 14Z" fill={color} fillOpacity=".2"/>
    <path className={lit(beams)} d={fog || color !== "#4d9bff" ? "M8 -11L28 -6M8 0L28 5M8 11L28 16" : "M8 -11H28M8 0H28M8 11H28"}/>
    {fog && <path className={lit(on)} d="M18 -17Q13 -9 18 0T18 19"/>}
  </g>;
}

export function Arrow({ on, flip }: { on: boolean; flip?: boolean }) {
  return <path className={`${lit(on)} blink`} transform={flip ? "matrix(-1 0 0 1 64 0)" : undefined}
    d="M2 15L16 2V9H28V21H16V28Z" fill="var(--green)"/>;
}

type Draw = (state?: IconState) => ReactNode;

const simple = (color: string, shape: ReactNode, viewBox = "0 0 24 24", width = 1.9): Draw => state =>
  <svg viewBox={viewBox} className={lit(!state || state.on)} stroke={color} strokeWidth={width}>{shape}</svg>;
const symbol = (Icon: LucideIcon): Draw => state => <Icon className={lit(!state || state.on)} color="var(--green)" strokeWidth={1.9}/>;

const door = (mirrored: boolean) => simple("var(--red)", <g transform={mirrored ? "matrix(-1 0 0 1 24 0)" : undefined}>
  <path d="M9 7.5V5.5A3.5 3.5 0 0 1 12.500 2h3A3.500 3.500 0 0 1 19 5.500v13a3.500 3.500 0 0 1-3.500 3.500h-3A3.500 3.500 0 0 1 9 18.500V15"/>
  <path d="M11.500 8.500q2.500-1.500 5 0M11.500 17q2.500 1.300 5 0"/>
  <path d="M9 7.500L3.500 13" strokeWidth="2.800"/>
</g>);

const RULES: [RegExp, Draw][] = [
  [/horn/, state => <svg viewBox="-30 -1 92 38" className={lit(!state || state.on)} style={{ color: "var(--amber)" }}><HornShape on={!!state?.on}/></svg>],
  [/seat_heat/, symbol(Armchair)],
  [/washer/, symbol(Droplets)],
  [/wiper/, state => <Wipers state={state}/>],
  [/fog/, state => {
    const name = text(state?.position);
    const known = !!state?.position && !isOff(state.position);
    const on = state?.position ? known : !!state?.on;
    return <svg viewBox="0 0 124 44">
      <Lamp x={24} color="var(--green)" fog on={!state || (on && (/front/.test(name) || !/rear/.test(name)))}/>
      <Lamp x={100} color="var(--amber)" fog flip on={!state || (on && /rear/.test(name))}/>
    </svg>;
  }],
  [/high_?beam|main_?beam/, state => <svg viewBox="0 0 60 44"><Lamp x={24} color="#4d9bff" on={!state || state.on}/></svg>],
  [/hazard/, simple("var(--red)", <><path d="M22 5L41 38H3Z"/><path d="M22 18L31 33H13Z"/></>, "0 0 44 44", 3)],
  [/interior|dome|cabin_light|reading_light/, simple("var(--amber)", <>
    <path d="M3 4.500h18l-2.800 5.500H5.800Z" fill="var(--amber)" fillOpacity=".25"/>
    <path d="M12 14v6.500M7.200 13.500l-3 5.500M16.800 13.500l3 5.500"/>
  </>)],
  [/light|headlamp|beam/, state => {
    const name = text(state?.position);
    const on = !state || (state.position ? !isOff(state.position) && !/auto/.test(name) : state.on);
    return <svg viewBox="0 0 60 44"><Lamp x={24} color="var(--green)" on={on} beams={on && !/parking|position/.test(name)}/></svg>;
  }],
  [/blinker|turn_signal|indicator/, state => {
    const name = text(state?.position);
    return <svg viewBox="0 0 64 30">
      <Arrow on={!state || (state.left ?? /left|hazard/.test(name))}/><Arrow flip on={!state || (state.right ?? /right|hazard/.test(name))}/>
    </svg>;
  }],
  [/belt/, simple("var(--red)", <>
    <circle cx="12" cy="4.500" r="2.700"/>
    <path d="M5.500 21.500V15a6.500 6.500 0 0 1 13 0v6.500"/>
    <path d="M16.300 10L6 20.300" strokeWidth="2.800"/>
    <path d="M6 18h12.500"/>
  </>)],
  [/handbrake|parking_brake/, simple("var(--red)",
    <><circle cx="30" cy="22" r="14"/><path d="M26 30V14H31a4.500 4.500 0 0 1 0 9H26M10 8A22 22 0 0 0 10 36M50 8A22 22 0 0 1 50 36"/></>, "0 0 60 44", 3)],
  [/traction|stability|(^|_)(esc|esp|asr|tcs)(_|$)/, simple("var(--amber)", <>
    <path d="M5.500 9.500L7 5.200A2.200 2.200 0 0 1 9.100 3.700h5.800A2.200 2.200 0 0 1 17 5.200l1.500 4.300M4.500 9.500h15v4.700h-15ZM6.500 14.200v1.600M17.500 14.200v1.600"/>
    <path d="M8.500 17.200c-3.200 1.500 1.800 2.800-1.500 5M16.500 17.200c-3.200 1.500 1.800 2.800-1.500 5"/>
  </>)],
  [/auto_stop|start_stop/, simple("var(--green)",
    <><path d="M36 10A18 18 0 1 0 40 22M40 4V12H32"/><path d="M15 30L22 13L29 30M17.5 24.5H26.5"/></>, "0 0 44 44", 3)],
  [/boot|trunk|tailgate/, symbol(PackageOpen)],
  [/lock/, simple("var(--amber)",
    <><rect x="8" y="19" width="28" height="20" rx="4" fill="var(--amber)" fillOpacity=".2"/><path d="M14 19V13a8 8 0 0 1 16 0V19"/></>, "0 0 44 44", 3)],
  [/door/, state => state && "position" in state && state.position ? door(/right/.test(text(state.position)))(state) : door(false)(state)],
  [/paddle_(left|down)|shift_down/, symbol(ChevronLeft)],
  [/paddle_(right|up)|shift_up/, symbol(ChevronRight)],
  [/volume_down/, symbol(Volume1)],
  [/volume|mute/, symbol(Volume2)],
  [/phone|call/, symbol(Phone)],
  [/voice/, symbol(Mic)],
  [/rear_window|defrost|demist|window_heat/, symbol(Heater)],
  [/lane/, symbol(Route)],
  [/recirc/, symbol(RefreshCw)],
  [/hvac|climate|air_con|_ac\b/, symbol(Snowflake)],
  [/next/, symbol(SkipForward)],
  [/previous|prev_/, symbol(SkipBack)],
  [/sport|drive_mode/, symbol(Gauge)],
  [/park/, symbol(CircleParking)],
  [/^clutch|^brake|^accelerator/, simple("var(--text)", <><rect x="7" y="3" width="10" height="13" rx="2.5"/><path d="M10 7h4M10 10h4M12 16v5"/></>, undefined, 1.8)],
  [/steering/, simple("var(--text)",
    <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M3.500 10.500 9.700 11.500M20.500 10.500 14.300 11.500M12 14.500V21"/></>, undefined, 1.8)],
  [/gear/, simple("var(--text)", <>
    <path d="M5 6v12M12 6v12M19 6v6H5"/>
    {[[5, 4], [12, 4], [19, 4], [5, 20], [12, 20]].map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.5"/>)}
  </>, undefined, 1.8)],
];

const toggle: Draw = state => <svg viewBox="0 0 46 28" className={`toggle-icon${state?.on ? " on" : ""}`} strokeWidth="2.5">
  <rect x="2" y="3" width="42" height="22" rx="11"/><circle cx="13" cy="14" r="6.5" stroke="none"/>
</svg>;

/** Profiles come from many people, so the icon follows the words in the ID. */
export function ControlIcon({ id, state }: { id: string; state?: IconState }) {
  const draw = RULES.find(([words]) => words.test(id))?.[1] ?? toggle;
  return <span className="control-icon" aria-hidden="true">{draw(state)}</span>;
}
