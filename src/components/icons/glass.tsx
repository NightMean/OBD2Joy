import { useEffect, useRef } from "react";
import { GREEN, icon, isOff, lit, sign, simple, text, words, type Draw, type IconState, type NamedProps } from "./draw";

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

  return <svg viewBox="0 0 60 40" className={lit(!state || !!speed)} stroke={GREEN} strokeWidth="3">
    <path d="M2.5 14Q30 -9 57.5 14L41 31Q30 22.5 19 31Z"/>
    <path ref={arm} className="wiper-arm" d="M30 35V11"/><circle cx="30" cy="35" r="2.2" fill={GREEN}/>
  </svg>;
}

/** The front window is a fan and the rear window a rectangle, as on the wiper lever. */
const spray = (rear: boolean) => simple(GREEN, <>
  <path d={rear ? "M4 11.5H20A2 2 0 0 1 22 13.5V21A2 2 0 0 1 20 23H4A2 2 0 0 1 2 21V13.5A2 2 0 0 1 4 11.5Z" : "M1.2 14.2Q12 7.8 22.8 14.2L18 23.2Q12 20 6 23.2Z"}/>
  <path d="M12 14.5V19M12 8V5A3.9 3.9 0 0 0 4.2 5V8M12 8V5A3.9 3.9 0 0 1 19.8 5V8" strokeDasharray="1.2 2.9"/>
</>);

const HOUSING = "M6.5 3.3Q15 1.7 23.5 3.3A3 3 0 0 1 26 6.3V15.5A2.5 2.5 0 0 1 23.5 18H7.5A3.5 3.5 0 0 1 4 14.5V6.3A3 3 0 0 1 6.5 3.3Z";
const FOOT = "M21.5 18.3L28 21.5L27.6 16.5L26 15Z";

/** Both outside mirrors with the chosen one lit, the heating of the mirrors, or the mirror inside the car. */
function MirrorIcon({ name, className }: NamedProps) {
  const text = words(name);
  if (/heat|defrost|demist/.test(text)) return icon("2.5 1 27 25", GREEN, 2.2, <>
    <path d={HOUSING}/><path d={FOOT} fill={GREEN} strokeWidth="1"/>
    {[9.5, 15, 20.5].map(x => <g key={x}>
      <path d={`M${x - .3} 24.5c1.6-1.7 1.6-3.5 .3-5.3s-1.3-3.5 .1-5.2 1-2.6 0-4`} strokeWidth="1.7"/>
      <path d={`M${x - 1.9} 10.2L${x} 6.3L${x + 1.9} 10.2Z`} fill={GREEN} stroke="none"/>
    </g>)}
  </>, className);
  if (/inside|interior|inner|rear ?view/.test(text)) return icon("0 0 38 24", GREEN, 2.3, <>
    <path d="M6.5 8.5Q19 6 31.5 8.5A4 4 0 0 1 35 12.5L34 18.5A3 3 0 0 1 31 21.2Q19 23 7 21.2A3 3 0 0 1 4 18.5L3 12.5A4 4 0 0 1 6.5 8.5Z" fill={GREEN} fillOpacity=".22"/>
    <path d="M19 7V2.5M14.5 2H23.5" strokeWidth="3"/><path d="M17 11.5L11.5 17M22 12L17.5 16.5" strokeWidth="1.9"/>
  </>, className);
  const none = /\b(off|0|none|neither|neutral|cent(er|re)|middle)\b/.test(text);
  const left = /left|driver/.test(text), right = /right|passenger/.test(text);
  const mirror = (on: boolean, shine: string) => <g opacity={on ? 1 : .3}>
    <path d={HOUSING} fill={GREEN} fillOpacity={on ? .22 : 0}/><path d={FOOT} fill={GREEN} strokeWidth="1"/><path d={shine} strokeWidth="2"/>
  </g>;
  // The light falls on both mirrors from the same side.
  return icon("2.5 1 59 21.5", GREEN, 3, <>
    {mirror(!none && (left || !right), "M19.5 7.5L13.5 13.7M13.5 7.5L9.5 11.7")}
    <g transform="matrix(-1 0 0 1 64 0)">{mirror(!none && (right || !left), "M10.5 7.5L16.5 13.7M16.5 7.5L20.5 11.7")}</g>
  </>, className);
}

export const wipers: Draw = state => <Wipers state={state}/>;

export const rearSpray = spray(true);

export const washer: Draw = (state, id) => spray(/rear/.test(text(state?.position)))(state, id);

export const headlampWasher = simple(GREEN, <>
  <path d="M3 9H13M3 17.7H13M3 26.3H13M3 35H13"/><path d="M22 6C43 3 57 11 57 22S43 41 22 38C19 28 19 16 22 6Z"/>
  <path d="M38 32V17.5A6 6 0 0 0 26 17.5V20M38 17.5A6 6 0 0 1 50 17.5V20" strokeDasharray="1.5 6"/>
</>, "0 0 60 44", 3);

/** The heat rises through the glass. The lines cross its lower edge exactly in their center. */
export const heatedGlass: Draw = (state, id) => simple(GREEN, <>
  <path d={/front|windscreen|windshield/.test(id) ? "M6 17.6L5.2 17.9L1.3 6.8Q12 .2 22.7 6.8L18.8 17.9L18 17.6"
    : "M5.7 18H4A2.2 2.2 0 0 1 1.8 15.8V4.7A2.2 2.2 0 0 1 4 2.5H20A2.2 2.2 0 0 1 22.2 4.7V15.8A2.2 2.2 0 0 1 20 18H18.3"}/>
  {[8.2, 12, 15.8].map(x => <g key={x}>
    <path d={`M${x} 22.6c1.3-1.4 1.3-3.2 0-4.6s-1.5-3 0-4.5 1.3-3 0-4.3`} strokeWidth="1.6"/>
    <path d={`M${x - 1.5} 9.6L${x} 6.7L${x + 1.5} 9.6Z`} fill={GREEN} stroke="none"/>
  </g>)}
</>)(state, id);

export const sideWindow = sign("0 0 34 28", 2.2, <><path d="M4 25V14.5L13 3.5H29V25ZM4.5 14.5H29"/><path d="M8.3 13.5L13.3 9H28V14Z" fill={GREEN} stroke="none"/></>);

export const mirrors: Draw = (state, id) =>
  <MirrorIcon name={`${id} ${text(state?.position)}`} className={lit(!state || !!state.position || state.on)}/>;
