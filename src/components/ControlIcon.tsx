import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft, ChevronRight, CircleParking, Gauge, ListMusic, Menu, Phone, SkipBack, SkipForward,
  Snowflake, Thermometer, Undo2, type LucideIcon,
} from "lucide-react";
import { BOOT_BUTTON } from "../controls";
import type { SelectorPosition } from "../types";
import {
  ARROW_PAD, ArrowPadIcon, BLIND_SPOT, BRIGHTNESS, BrightnessIcon, CRUISE_RESUME, CRUISE_SET, CRUISE_WORDS, DIFFERENTIAL_LOCK, DISPLAY_RETURN,
  DifferentialLockIcon, FanIcon, MirrorIcon, SCROLL_WHEEL, ScrollWheelIcon, SIGNS,
} from "./ButtonIcons";
import { AIR_DIRECTION, AirDirectionIcon, CLIMATE_WORDS } from "./ClimateIcons";
import { DRIVE_MODE, DriveModeIcon } from "./DriveModeIcon";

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
      [{ transform: "rotate(-33deg)" }, { transform: "rotate(33deg)" }, { transform: "rotate(-33deg)" }],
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

  return <svg viewBox="0 0 60 40" className={lit(!state || !!speed)} stroke="var(--green)" strokeWidth="3">
    <path d="M2.5 14Q30 -9 57.5 14L41 31Q30 22.5 19 31Z"/>
    <path ref={arm} className="wiper-arm" d="M30 35V11"/><circle cx="30" cy="35" r="2.2" fill="var(--green)"/>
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

/** The beams point to the left, as on the buttons of a car. `flip` is for a rear lamp. */
function Lamp({ x, color, on, flip, fog, short }: { x: number; color: string; on: boolean; flip?: boolean; fog?: boolean; short?: boolean }) {
  return <g transform={`translate(${x} 22)${flip ? "" : " scale(-1 1)"}`} stroke={color} strokeWidth="3">
    <path className={lit(on)} d="M0 -14C-14 -14 -20 -8 -20 0S-14 14 0 14Z" fill={color} fillOpacity=".2"/>
    <path className={lit(on)} d={short ? "M7 -9L17 -13M7 0H18M7 9L17 13"
      : fog || color !== "#4d9bff" ? "M8 -11L28 -6M8 0L28 5M8 11L28 16" : "M8 -11H28M8 0H28M8 11H28"}/>
    {fog && <path className={lit(on)} d="M18 -17Q13 -9 18 0T18 19"/>}
  </g>;
}

/** The letter in a lamp that the car switches itself. */
const AutoLetter = ({ color, on }: { color: string; on: boolean }) =>
  <path className={lit(on)} d="M40 28L45 15.5L50 28M41.8 24H48.2" stroke={color} strokeWidth="2.6"/>;

export function Arrow({ on, flip }: { on: boolean; flip?: boolean }) {
  return <path className={`${lit(on)} blink`} transform={flip ? "matrix(-1 0 0 1 64 0)" : undefined}
    d="M2 15L16 2V9H28V21H16V28Z" fill="var(--green)"/>;
}

/** One wave for each third of the heat. Without a known level, all waves are lit. The left seats are mirrored, as on the buttons of a car. */
function SeatHeating({ id, state }: { id: string; state?: IconState }) {
  const { position, positions = [] } = state ?? {};
  const on = !state || (position ? !isOff(position) : state.on);
  const levels = positions.filter(p => !isOff(p) && !/auto/.test(text(p)));
  const level = levels.findIndex(p => p.id === position?.id) + 1;
  const waves = !on ? 0 : level ? Math.ceil(3 * level / levels.length) : 3;
  const mirrored = /driver/.test(id) || (/left/.test(id) && !/passenger/.test(id));
  return <svg viewBox="0 0 24 24" stroke="var(--amber)" strokeWidth="1.8"><g transform={mirrored ? "matrix(-1 0 0 1 24 0)" : undefined}>
    <path className={lit(on)} d="M2.7 2.7a1.2 1.2 0 0 1 .9-1.4l1.5-.3a1.2 1.2 0 0 1 1.4.9l.3 1.3a1.2 1.2 0 0 1-.9 1.4l-1.5.3a1.2 1.2 0 0 1-1.4-.9ZM2.9 9.3a1.9 1.9 0 0 1 3.7-.8L8.6 16H18a2.6 2.6 0 0 1 0 5.2H7.6a2.5 2.5 0 0 1-2.4-1.9Z"/>
    {[12, 16.3, 20.6].map((x, i) => <path key={x} className={lit(i < waves)} d={`M${x} 12.5c-2-1.8-2-3.2 0-5s2-3.2 0-5`}/>)}
  </g></svg>;
}

/** The front window is a fan and the rear window a rectangle, as on the wiper lever. */
const spray = (rear: boolean) => simple("var(--green)", <>
  <path d={rear ? "M4 11.5H20A2 2 0 0 1 22 13.5V21A2 2 0 0 1 20 23H4A2 2 0 0 1 2 21V13.5A2 2 0 0 1 4 11.5Z" : "M1.2 14.2Q12 7.8 22.8 14.2L18 23.2Q12 20 6 23.2Z"}/>
  <path d="M12 14.5V19M12 8V5A3.9 3.9 0 0 0 4.2 5V8M12 8V5A3.9 3.9 0 0 1 19.8 5V8" strokeDasharray="1.2 2.9"/>
</>);

/** The ID tells which door, window or direction a shared drawing shows. */
type Draw = (state: IconState | undefined, id: string) => ReactNode;

const simple = (color: string, shape: ReactNode, viewBox = "0 0 24 24", width = 1.9): Draw => state =>
  <svg viewBox={viewBox} className={lit(!state || state.on)} stroke={color} strokeWidth={width}>{shape}</svg>;
const symbol = (Icon: LucideIcon): Draw => state => <Icon className={lit(!state || state.on)} color="var(--green)" strokeWidth={1.9}/>;

const CAR = {
  windscreen: "M16.6 16.2Q24 12 31.4 16.2L29.6 21.6Q24 19.4 18.4 21.6Z",
  rearWindow: "M18.6 34.6Q24 36.2 29.4 34.6L31 40Q24 42.6 17 40Z",
  sideWindow: { left: "M16 20.5L17.7 24V32.5L16 36Z", right: "M32 20.5L30.3 24V32.5L32 36Z" },
  bonnet: "M14.2 14.8L14.3 9.5C14.7 4 17.5 2 24 2S33.3 4 33.7 9.5L33.8 14.8Q24 8.8 14.2 14.8Z",
  boot: "M14 33.5H18.2Q24 35 29.8 33.5H34V37C34 43.5 31 46 24 46S14 43.5 14 37ZM18.6 35.2Q24 36.8 29.4 35.2L31 40Q24 42.6 17 40Z",
  door: "M13 16.4L1.8 18.3Q1 18.5 1.2 19.4L2.6 25.3Q2.8 26 3.6 25.9L13 24.2ZM4.4 20.3L11.4 19.1V20.7L4.8 21.9Z",
  mirror: "M14.5 17L10.8 18.2V20.2L14.5 19.6Z",
};

type Opening = "front left" | "front right" | "rear left" | "rear right" | "boot" | "bonnet";
const DOORS: Opening[] = ["front left", "front right", "rear left", "rear right"];
const BOOT = /boot|trunk|tailgate|liftgate/, BONNET = /bonnet|hood/, EVERYTHING = /(^|[_ ])(all|everything)([_ ]|$)/;
const DOOR = /door|front|rear|back|left|right|driver|passenger/;

/** The parts that one name means, such as "rear_left_door" or "Boot". A door without a side means all doors. */
function openingsIn(name: string): Opening[] {
  if (BOOT.test(name)) return ["boot"];
  if (BONNET.test(name)) return ["bonnet"];
  if (!DOOR.test(name)) return EVERYTHING.test(name) ? [...DOORS, "boot", "bonnet"] : [];
  const rear = /rear|back/.test(name), front = /front/.test(name) || (!rear && /driver|passenger/.test(name));
  // In a car with the wheel on the left.
  const left = /left/.test(name) || (!/right/.test(name) && /driver/.test(name)), right = /right/.test(name) || (!/left/.test(name) && /passenger/.test(name));
  return DOORS.filter(door => (door.startsWith("rear") ? rear || !front : front || !rear) && (door.endsWith("left") ? left || !right : right || !left));
}

/** A position can name several parts, such as "Front left, boot". If it names none, the ID tells which parts open. */
function openings(id: string, position?: SelectorPosition) {
  for (const names of [position?.label, position?.id, id]) {
    const found = (names ?? "").toLowerCase().split(/[,+&]|[_ ]and[_ ]/).flatMap(openingsIn);
    if (found.length) return new Set(found);
  }
  return new Set<Opening>();
}

/** A car from above, as on its own display. Each open part adds to the drawing, so every combination works. */
function Openings({ id, state }: { id: string; state?: IconState }) {
  const position = state?.position;
  const on = !state || (position ? !isOff(position) && !/closed|shut/.test(text(position)) : state.on);
  const open = openings(id, position);
  const sides = (["left", "right"] as const).map(side => ({ side, front: open.has(`front ${side}`), rear: open.has(`rear ${side}`) }));
  const [left, right] = sides;
  const body = "M24 2C30.5 2 33.3 4 33.7 9.5L34 15" + (right.front ? "V17h-3.6v9h3.6" : "") + (right.rear ? "V27h-3.6v9h3.6" : "")
    + "V37C34 43.5 31 46 24 46S14 43.5 14 37" + (left.rear ? "V36h3.6v-9h-3.6" : "") + (left.front ? "V26h3.6v-9h-3.6" : "") + "V15L14.3 9.5C14.7 4 17.5 2 24 2Z";
  const windows = CAR.windscreen + CAR.rearWindow + sides.map(s => s.front || s.rear ? "" : CAR.sideWindow[s.side]).join("");
  return <svg viewBox="0 0 48 48" className={lit(on)} fillRule="evenodd">
    <path d={body + windows} fill="var(--text)"/>
    {open.has("bonnet") && <path d={CAR.bonnet} fill="var(--red)"/>}
    {open.has("boot") && <path d={CAR.boot} fill="var(--red)"/>}
    {sides.map(({ side, front, rear }) => <g key={side} transform={side === "right" ? "matrix(-1 0 0 1 48 0)" : undefined} fill="var(--red)">
      {front ? <path d={CAR.door}/> : <path d={CAR.mirror} fill="var(--text)"/>}
      {rear && <path d={CAR.door} transform="translate(0 10)"/>}
    </g>)}
  </svg>;
}

/** The heat rises through the glass. The lines cross its lower edge exactly in their center. */
const heatedGlass: Draw = (state, id) => simple("var(--green)", <>
  <path d={/front|windscreen|windshield/.test(id) ? "M6 17.6L5.2 17.9L1.3 6.8Q12 .2 22.7 6.8L18.8 17.9L18 17.6"
    : "M5.7 18H4A2.2 2.2 0 0 1 1.8 15.8V4.7A2.2 2.2 0 0 1 4 2.5H20A2.2 2.2 0 0 1 22.2 4.7V15.8A2.2 2.2 0 0 1 20 18H18.3"}/>
  {[8.2, 12, 15.8].map(x => <g key={x}>
    <path d={`M${x} 22.6c1.3-1.4 1.3-3.2 0-4.6s-1.5-3 0-4.5 1.3-3 0-4.3`} strokeWidth="1.6"/>
    <path d={`M${x - 1.5} 9.6L${x} 6.7L${x + 1.5} 9.6Z`} fill="var(--green)" stroke="none"/>
  </g>)}
</>)(state, id);

const volume: Draw = (state, id) => {
  const name = `${id} ${text(state?.position)}`;
  return simple("var(--green)", <>
    <path d="M12 4.7a.7.7 0 0 0-1.2-.5L7.4 7.6A1.4 1.4 0 0 1 6.4 8H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5Z" transform="translate(-1.5 0)"/>
    <path d={/mute/.test(name) ? "M14.3 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M15.5 14.8L21.1 9.2" : /(^|[_ ])(up|plus)/.test(name) ? "M14.8 12h7M18.3 8.5v7" : /(^|[_ ])(down|minus)/.test(name) ? "M14.8 12h7" : "M14.5 9a5 5 0 0 1 0 6M17.9 5.6a9 9 0 0 1 0 12.8"}/>
  </>)(state, id);
};

/** The pedals and the wheel have the shapes of the Dashboard. */
const pedal = (top: number, pad: string, grip: string) => simple("var(--text)", <><path d={`M12 1.5V${top}`} strokeWidth="2.6"/><path d={pad}/><path d={grip} strokeWidth="1.7"/></>);

const PARKING_BRAKE = <><circle cx="30" cy="22" r="14"/><path d="M26 30V14H31a4.500 4.500 0 0 1 0 9H26M10 8A22 22 0 0 0 10 36M50 8A22 22 0 0 1 50 36"/></>;

const word = ([viewBox, letters]: readonly [string, string]) => simple("var(--green)", <path d={letters}/>, viewBox, 2.8);

const sign = ([viewBox, width, shape]: (typeof SIGNS)[keyof typeof SIGNS]): Draw => (state, id) =>
  simple("var(--green)", shape, viewBox, width)(state && { ...state, on: isPressed(state) }, id);

/** A button with several positions also has one for its rest. */
const isPressed = ({ on, position }: IconState) =>
  position ? !isOff(position) && !/\b(rest|released|idle|neutral|not[_ ]pressed)\b/.test(text(position)) : on;

function Fan({ id, state }: { id: string; state?: IconState }) {
  const { position, positions = [], amount } = state ?? {};
  const speeds = positions.filter(p => !isOff(p) && !/auto/.test(text(p)));
  const speed = position && speeds.length ? speeds.findIndex(p => p.id === position.id) + 1 : undefined;
  // In automatic mode, the speed is not known, so all blades are lit.
  if (position) return <FanIcon name={id} className={lit(!isOff(position))} speed={speed || undefined} speeds={speeds.length}/>;
  return <FanIcon name={id} className={lit(!state || state.on || !!amount?.value)} speed={amount?.value} speeds={amount?.max}/>;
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

const RULES: [RegExp, Draw][] = [
  [/horn/, state => <svg viewBox="-30 -1 92 38" className={lit(!state || state.on)} style={{ color: "var(--amber)" }}><HornShape on={!!state?.on}/></svg>],
  [/^(?!.*(light|lamp|blinker|turn_signal|indicator|camera)).*mirror/, (state, id) =>
    <MirrorIcon name={`${id} ${text(state?.position)}`} className={lit(!state || !!state.position || state.on)}/>],
  [/^(?!.*(washer|light|lamp|lane)).*camera/, sign(SIGNS.camera)],
  [/seat_heat|heated_seat/, (state, id) => <SeatHeating id={id} state={state}/>],
  [/(light|lamp)_?washer/, simple("var(--green)", <>
    <path d="M3 9H13M3 17.7H13M3 26.3H13M3 35H13"/><path d="M22 6C43 3 57 11 57 22S43 41 22 38C19 28 19 16 22 6Z"/>
    <path d="M38 32V17.5A6 6 0 0 0 26 17.5V20M38 17.5A6 6 0 0 1 50 17.5V20" strokeDasharray="1.5 6"/>
  </>, "0 0 60 44", 3)],
  [/rear\w*washer|washer\w*rear/, spray(true)],
  [/washer/, (state, id) => spray(/rear/.test(text(state?.position)))(state, id)],
  [/wiper/, state => <Wipers state={state}/>],
  [/fog/, state => {
    const name = text(state?.position);
    const known = !!state?.position && !isOff(state.position);
    const on = state?.position ? known : !!state?.on;
    return <svg viewBox="0 0 124 44">
      <Lamp x={33} color="var(--green)" fog on={!state || (on && (/front/.test(name) || !/rear/.test(name)))}/>
      <Lamp x={91} color="var(--amber)" fog flip on={!state || (on && /rear/.test(name))}/>
    </svg>;
  }],
  [BRIGHTNESS, (state, id) => <BrightnessIcon name={id} className={lit(!state || state.on || !!state.amount)}/>],
  [BLIND_SPOT, sign(SIGNS.blindSpot)],
  [/high_?beam|main_?beam/, (state, id) => <svg viewBox="0 0 60 44">
    <Lamp x={36} color="#4d9bff" on={!state || state.on}/>
    {/auto|assist/.test(`${id} ${text(state?.position)}`) && <AutoLetter color="#4d9bff" on={!state || state.on}/>}
  </svg>],
  [/hazard/, simple("var(--red)", <><path d="M22 5L41 38H3Z"/><path d="M22 18L31 33H13Z"/></>, "0 0 44 44", 3)],
  [/interior|dome|cabin_light|reading_light/, simple("var(--amber)", <>
    <path d="M3 4.500h18l-2.800 5.500H5.800Z" fill="var(--amber)" fillOpacity=".25"/>
    <path d="M12 14v6.500M7.200 13.500l-3 5.500M16.800 13.500l3 5.500"/>
  </>)],
  [/light|headlamp|beam/, (state, id) => {
    const name = state?.position ? text(state.position) : id;
    const on = !state || (state.position ? !isOff(state.position) : state.on);
    if (/parking|(position|side)[ _]?(light|lamp)/.test(name)) return <svg viewBox="0 0 84 44">
      <Lamp x={20} color="var(--green)" short on={on}/><Lamp x={64} color="var(--green)" short flip on={on}/>
    </svg>;
    return <svg viewBox="0 0 60 44">
      <Lamp x={36} color="var(--green)" on={on}/>
      {/auto/.test(name) && <AutoLetter color="var(--green)" on={on}/>}
    </svg>;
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
  [/(auto|brake)_?hold/, simple("var(--green)", PARKING_BRAKE, "0 0 60 44", 3)],
  [/handbrake|parking_brake/, simple("var(--red)", PARKING_BRAKE, "0 0 60 44", 3)],
  [/traction|stability|(^|_)(esc|esp|asr|tcs)(_|$)/, simple("var(--amber)", <>
    <path d="M7.5 6.3L9.2 2.7A2 2 0 0 1 11 1.5H17A2 2 0 0 1 18.8 2.7L20.5 6.3M3.5 6.3H24.5M5.5 6.5V13.8M22.5 6.5V13.8M5.5 12H22.5"/>
    <path d="M8.5 9.2H9.5M18.5 9.2H19.5" strokeWidth="2.2"/>
    <path d="M6.5 16.3H9.5C13 17.6 13.5 18.9 10.8 20.1C8.5 21.1 7.2 21.7 7.5 22.4C7.8 23.2 9 24 10.2 24.7H6.5C3.8 23.5 2 22.3 2.4 21.3C3 20 9 19.5 9.2 18.4C9.3 17.7 8 17 6.5 16.3ZM18 16.3H21C24.5 17.6 25 18.9 22.3 20.1C20 21.1 18.7 21.7 19 22.4C19.3 23.2 20.5 24 21.7 24.7H18C15.3 23.5 13.5 22.3 13.9 21.3C14.5 20 20.5 19.5 20.7 18.4C20.8 17.7 19.5 17 18 16.3Z" fill="var(--amber)" stroke="none"/>
  </>, "0 0 28 25", 2)],
  [/^(?!.*_(off|disabled?)$).*((engine|motor|power|ignition)_(start|stop|button|switch)|start_(engine|button)|^(start|ignition)$)/, sign(SIGNS.start)],
  [/auto_stop|start_stop/, simple("var(--green)",
    <><path d="M36 10A18 18 0 1 0 40 22M40 4V12H32"/><path d="M15 30L22 13L29 30M17.5 24.5H26.5"/></>, "0 0 44 44", 3)],
  [/(fuel|petrol|diesel|gas|tank)_(filler_|tank_)?(door|flap|lid|cap|filler)|filler_(door|flap|cap)/, sign(SIGNS.fuelDoor)],
  [DIFFERENTIAL_LOCK, (state, id) => <DifferentialLockIcon name={id} className={lit(!state || state.on)}/>],
  [BOOT_BUTTON, sign(SIGNS.tailgate)],
  [/boot|trunk|tailgate|liftgate|bonnet|(^|_)hood/, (state, id) => <Openings id={id} state={state}/>],
  [/child_?(lock|safety)|window_lock/, simple("var(--amber)", <>
    <path d="M39 22V8a5 5 0 0 0-5-5H20a9 9 0 0 0-7.4 3.9L3 21V36a4 4 0 0 0 4 4H20"/>
    <path d="M12 10.5H39V21.5H4.5Z" fill="var(--amber)" stroke="none"/>
    <rect x="26" y="32" width="16" height="10" rx="2" fill="var(--amber)"/><path d="M29.7 32V29.5a4.3 4.3 0 0 1 8.6 0V32"/>
  </>, "0 0 44 44", 3)],
  // The name "rear_window" alone usually means its heating.
  [/^(?!.*(heat|defrost|demist|defog))(?!rear_window$).*window/, sign(SIGNS.window)],
  [/lock/, simple("var(--amber)",
    <><rect x="8" y="19" width="28" height="20" rx="4" fill="var(--amber)" fillOpacity=".2"/><path d="M14 19V13a8 8 0 0 1 16 0V19"/></>, "0 0 44 44", 3)],
  [/^(?!.*charg).*door/, (state, id) => <Openings id={id} state={state}/>],
  [/paddle_(left|down)|shift_down/, symbol(ChevronLeft)],
  [/paddle_(right|up)|shift_up/, symbol(ChevronRight)],
  [/volume|mute/, volume],
  [/phone|call/, symbol(Phone)],
  [/voice/, sign(SIGNS.voice)],
  [AIR_DIRECTION, (state, id) => <AirDirectionIcon name={state?.position ? text(state.position) : id} className={lit(!state || state.on)}/>],
  [/(^|_)(fan|blower)(_|$)/, (state, id) => <Fan id={id} state={state}/>],
  [/rear_window|defrost|demist|(window|windscreen|windshield)_heat|heated_(window|windscreen|windshield)/, heatedGlass],
  [/lane/, simple("var(--green)", <>
    <path d="M7.5 2V5.5M7.5 10.2V13.8M7.5 18.5V22M20.5 2V5.5M20.5 10.2V13.8M20.5 18.5V22"/>
    <path d="M11 8.5A2.5 2.5 0 0 1 13.5 6h1A2.5 2.5 0 0 1 17 8.5v7a2.5 2.5 0 0 1-2.5 2.5h-1A2.5 2.5 0 0 1 11 15.5ZM13 10h2M13 14.5h2" strokeWidth="1.7"/>
    <path d="M1 9.5L4 12L1 14.5ZM27 9.5L24 12L27 14.5Z" fill="var(--green)" strokeWidth="1"/>
  </>, "0 0 28 24")],
  [/recirc/, simple("var(--green)", <>
    <path d="M11.5 19H24.5A3.6 3.6 0 0 0 31.5 19H32A2.5 2.5 0 0 0 34.5 16.5V13.5A3.5 3.5 0 0 0 32.3 10.2L28.5 8.7L25.2 4.8A7 7 0 0 0 19.8 2.3H17.2A7 7 0 0 0 11.8 4.8L8.2 9.2L4 10.3A3.3 3.3 0 0 0 1.5 13.5V16.5A2.5 2.5 0 0 0 4 19H4.5A3.6 3.6 0 0 0 11.5 19Z"/>
    <path d="M12.5 15H21.2A3.3 3.3 0 0 0 21.2 8.4H15.5M18.2 5.9L15.5 8.4L18.2 10.9"/>
  </>, "0 0 36 23", 2)],
  [/(climate|hvac|cabin|target|set)\w*_temp/, symbol(Thermometer)],
  [/(climate|hvac|air_con\w*)_auto(_|$)/, word(CLIMATE_WORDS.auto)],
  [/(climate|hvac|air_con\w*)_(dual|sync)(_|$)/, word(CLIMATE_WORDS.dual)],
  [/(^|_)(max_)?cooling(_|$)|frost/, symbol(Snowflake)],
  [/^(?!.*(fan|blower)).*(hvac|climate|air_con|(^|_)ac(_|$))/, word(CLIMATE_WORDS.ac)],
  [SCROLL_WHEEL, (state, id) => <ScrollWheel id={id} state={state}/>],
  [ARROW_PAD, (state, id) => <ArrowPadIcon name={text(state?.position) || id} className={lit(!state || isPressed(state))}/>],
  [DISPLAY_RETURN, sign(SIGNS.displayReturn)],
  [/^((steering_)?wheel_|menu_|media_|radio_)?back(_button)?$/, symbol(Undo2)],
  [/(^|_)menu(_|$)/, symbol(Menu)],
  [/(switch|change|next|cycle)_(\w+_)?source|source_(switch|change|cycle)/, sign(SIGNS.sourceSwitch)],
  [/^source|(audio|media|radio|music)_source|(^|_)source_(button|select)/, symbol(ListMusic)],
  [/(^|_)(?<!car_)(play|pause)(_|$)/, sign(SIGNS.playPause)],
  [/next/, symbol(SkipForward)],
  [/previous|prev_/, symbol(SkipBack)],
  [CRUISE_RESUME, word(CRUISE_WORDS.resume)],
  [CRUISE_SET, word(CRUISE_WORDS.set)],
  [/adaptive_?cruise|^acc(_|$)|distance_?(control|setting|level)|following_distance/, simple("var(--green)", <>
    <path d="M7.5 6.3L9.2 2.7A2 2 0 0 1 11 1.5H17A2 2 0 0 1 18.8 2.7L20.5 6.3M3.5 6.3H24.5M5.5 6.5V13.3M22.5 6.5V13.3M5.5 11.5H22.5"/>
    <path d="M8.5 9H9.5M18.5 9H19.5" strokeWidth="2.2"/><path d="M10 17.2Q14 15.2 18 17.2M7 21Q14 17.3 21 21M4 24.8Q14 19.4 24 24.8"/>
  </>, "0 0 28 26", 2)],
  [/limiter|speed_?limit/, simple("var(--green)", <>
    <path d="M9.5 26.5A14 14 0 1 1 34.5 26.5M22 20L28 13"/><path d="M10.5 32V41.5H15.5M21 32V41.5M27 41.5V32L31 38L35 32V41.5" strokeWidth="2.6"/>
  </>, "0 0 44 44", 3)],
  [/cruise/, simple("var(--green)", <path d="M14 34.5A14 14 0 1 1 34 34.5M24 25L31 17.5M3 4L11 11.5M11.3 5V11.8H4.5"/>, "0 0 44 40", 3)],
  [DRIVE_MODE, (state, id) => <DriveModeIcon name={state?.position ? text(state.position) : id} className={lit(!state || state.on)}>
    {symbol(Gauge)(state, id)}
  </DriveModeIcon>],
  [/park/, symbol(CircleParking)],
  [/^brake/, pedal(9.5, "M3.2 9.5H20.8L19.2 20.5H4.8Z", "M7.2 13H10.3M13.7 13H16.8M7.6 17H10.3M13.7 17H16.4")],
  [/^clutch/, pedal(9.5, "M5.5 9.5H18.5L17.2 20.5H6.8Z", "M9 13H15M9.4 17H14.6")],
  [/^accelerator/, pedal(6.5, "M7.6 6.5H16.4L15.7 21.5H8.3Z", "M12 10.5V17.5")],
  [/steering\w*heat|heated_steering/, simple("var(--amber)", <>
    <circle cx="10" cy="13.5" r="8.7"/><circle cx="10" cy="13.5" r="2.3"/><path d="M1.5 13.5H7.5M12.5 13.5H18.5M10 16V22"/>
    <path d="M20 9.5c-1.8-1.6-1.8-2.8 0-4.3s1.8-2.7 0-4.2M24.6 9.5c-1.8-1.6-1.8-2.8 0-4.3s1.8-2.7 0-4.2" strokeWidth="1.8"/>
  </>, "0 0 27 24", 2)],
  [/steering/, simple("var(--text)", <>
    <path d="M7.4 20.3A9.4 9.4 0 1 1 16.6 20.3Z" strokeWidth="2.7"/>
    <path d="M9.6 2.9A9.4 9.4 0 0 1 14.4 2.9" stroke="var(--accent)" strokeWidth="2.7" strokeLinecap="butt"/>
    <path d="M3 12.2H8.5M15.5 12.2H21M12 15.7V20" strokeWidth="2.4"/><circle cx="12" cy="12.2" r="3.2"/>
  </>)],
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
  return <span className="control-icon" aria-hidden="true">{draw(state, id)}</span>;
}
