/* oxlint-disable react/jsx-key -- These arrays are tables of drawings, not lists on the page. */
import type { ReactNode } from "react";
import { Snowflake, Thermometer } from "lucide-react";
import { AMBER, GREEN, change, icon, isOff, lit, simple, symbol, text, word, type Draw, type IconState, type NamedProps } from "./draw";

/** One wave for each third of the heat. Without a known level, all waves are lit. The left seats are mirrored, as on the buttons of a car. */
function SeatHeating({ id, state }: { id: string; state?: IconState }) {
  const { position, positions = [] } = state ?? {};
  const on = !state || (position ? !isOff(position) : state.on);
  const levels = positions.filter(p => !isOff(p) && !/auto/.test(text(p)));
  const level = levels.findIndex(p => p.id === position?.id) + 1;
  const waves = !on ? 0 : level ? Math.ceil(3 * level / levels.length) : 3;
  const mirrored = /driver/.test(id) || (/left/.test(id) && !/passenger/.test(id));
  return <svg viewBox="0 0 24 24" stroke={AMBER} strokeWidth="1.8"><g transform={mirrored ? "matrix(-1 0 0 1 24 0)" : undefined}>
    <path className={lit(on)} d="M2.7 2.7a1.2 1.2 0 0 1 .9-1.4l1.5-.3a1.2 1.2 0 0 1 1.4.9l.3 1.3a1.2 1.2 0 0 1-.9 1.4l-1.5.3a1.2 1.2 0 0 1-1.4-.9ZM2.9 9.3a1.9 1.9 0 0 1 3.7-.8L8.6 16H18a2.6 2.6 0 0 1 0 5.2H7.6a2.5 2.5 0 0 1-2.4-1.9Z"/>
    {[12, 16.3, 20.6].map((x, i) => <path key={x} className={lit(i < waves)} d={`M${x} 12.5c-2-1.8-2-3.2 0-5s2-3.2 0-5`}/>)}
  </g></svg>;
}

const PLACES: [RegExp, ReactNode][] = [
  [/windscreen|windshield|defrost|defog|\b(up|top)\b/, <>
    <path d="M6.3 10.4L5.4 10.7L2.8 4.8Q10 -1 17.2 4.8L14.6 10.7L13.7 10.4" fill="none" strokeWidth="1.4"/>
    {[7.4, 10, 12.6].map(x => <g key={x}>
      <path d={`M${x} 12.9c.8-1 .8-1.9 0-2.8s-.8-1.9 0-3`} fill="none" strokeWidth="1.05"/>
      <path d={`M${x - 1.15} 7.3L${x} 4.9L${x + 1.15} 7.3Z`} stroke="none"/>
    </g>)}
  </>],
  [/face|chest|body|middle|cent(er|re)/, <path d="M10.4 6.5H14V4.5L18.4 8.4L14 12.3V10.3H10.4Z"/>],
  [/feet|foot|floor|\blegs?\b|\bdown\b/, <path d="M7.1 5V8.6H5.1L9 13L12.9 8.6H10.9V5Z"/>],
];

/** A seated person and the place that gets air, as on the buttons of a car. A name with no place or several places shows both arrows. */
function AirDirectionIcon({ name, className }: { name: string; className: string }) {
  const words = name.toLowerCase().replace(/_/g, " ");
  const places = PLACES.filter(([known]) => known.test(words));
  return <svg viewBox="2 0 26 24" className={className} stroke={GREEN} strokeWidth="1">
    <circle cx="24" cy="3.7" r="2.5" fill={GREEN} stroke="none"/>
    <path d="M23.7 9.3L22 17.2L15.6 17L9 21.6" strokeWidth="3.4"/>
    <g fill={GREEN}>{places.length === 1 ? places[0][1]
      : <path d="M12.8 6.6H15.2V4.7L19.2 8.4L15.2 12.1V10.2H12.8ZM4.4 5V8.6H2.6L6.2 12.8L9.8 8.6H8V5Z"/>}</g>
  </svg>;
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
function FanIcon({ name, className, speed, speeds }: NamedProps & { speed?: number; speeds?: number }) {
  const blades = speeds && Number.isInteger(speeds) && speeds >= 3 && speeds <= 8 ? speeds : 4;
  const lit = speed === undefined ? blades : Math.ceil(blades * Math.min(1, speed / (speeds || blades)));
  const sign = change(name), shape = blade(blades);
  return icon(sign ? "0 0 35 24" : "0 0 24 24", GREEN, .8, <>
    <g transform="translate(12 12)" fill={GREEN}>
      {Array.from({ length: blades }, (_, i) => <path key={i} transform={`rotate(${i * 360 / blades})`} opacity={i < lit ? 1 : .3} d={shape} stroke="none"/>)}
      <circle r="1.7" stroke="none"/>
    </g>
    {sign && <path d={sign === "+" ? "M27 12H34M30.5 8.5V15.5" : "M27 12H34"} strokeWidth="2.2"/>}
  </>, className);
}

function Fan({ id, state }: { id: string; state?: IconState }) {
  const { position, positions = [], amount } = state ?? {};
  const speeds = positions.filter(p => !isOff(p) && !/auto/.test(text(p)));
  const speed = position && speeds.length ? speeds.findIndex(p => p.id === position.id) + 1 : undefined;
  // In automatic mode, the speed is not known, so all blades are lit.
  if (position) return <FanIcon name={id} className={lit(!isOff(position))} speed={speed || undefined} speeds={speeds.length}/>;
  return <FanIcon name={id} className={lit(!state || state.on || !!amount?.value)} speed={amount?.value} speeds={amount?.max}/>;
}

export const seatHeating: Draw = (state, id) => <SeatHeating id={id} state={state}/>;

export const steeringWheelHeating = simple(AMBER, <>
  <circle cx="10" cy="13.5" r="8.7"/><circle cx="10" cy="13.5" r="2.3"/><path d="M1.5 13.5H7.5M12.5 13.5H18.5M10 16V22"/>
  <path d="M20 9.5c-1.8-1.6-1.8-2.8 0-4.3s1.8-2.7 0-4.2M24.6 9.5c-1.8-1.6-1.8-2.8 0-4.3s1.8-2.7 0-4.2" strokeWidth="1.8"/>
</>, "0 0 27 24", 2);

export const airDirection: Draw = (state, id) => <AirDirectionIcon name={state?.position ? text(state.position) : id} className={lit(!state || state.on)}/>;

export const fan: Draw = (state, id) => <Fan id={id} state={state}/>;

export const recirculation = simple(GREEN, <>
  <path d="M11.5 19H24.5A3.6 3.6 0 0 0 31.5 19H32A2.5 2.5 0 0 0 34.5 16.5V13.5A3.5 3.5 0 0 0 32.3 10.2L28.5 8.7L25.2 4.8A7 7 0 0 0 19.8 2.3H17.2A7 7 0 0 0 11.8 4.8L8.2 9.2L4 10.3A3.3 3.3 0 0 0 1.5 13.5V16.5A2.5 2.5 0 0 0 4 19H4.5A3.6 3.6 0 0 0 11.5 19Z"/>
  <path d="M12.5 15H21.2A3.3 3.3 0 0 0 21.2 8.4H15.5M18.2 5.9L15.5 8.4L18.2 10.9"/>
</>, "0 0 36 23", 2);

export const temperature = symbol(Thermometer);
export const cooling = symbol(Snowflake);

/** The words on the buttons of the climate control. */
export const airConditioning = word("0 -3 36 27", "M2 17.8L7.2 2.8L12.4 17.8M4 12.8H10.4M15.8 19L21.2 1.6M33.8 2.8H29.5A4.8 4.8 0 0 0 24.7 7.6V13A4.8 4.8 0 0 0 29.5 17.8H33.8");
export const climateAuto = word("0 0 50 18", "M2 15.8L6.6 2.2L11.2 15.8M3.7 11.3H9.5M15 2.2V11A4.6 4.6 0 0 0 24.2 11V2.2M27.5 2.2H36M31.8 2.2V15.8M43.5 2.2A4.5 4.5 0 0 1 48 6.7V11.3A4.5 4.5 0 0 1 39 11.3V6.7A4.5 4.5 0 0 1 43.5 2.2Z");
export const climateDual = word("0 0 48 18", "M2 2.2H5.5A5 5 0 0 1 10.5 7.2V10.8A5 5 0 0 1 5.5 15.8H2ZM15 2.2V11A4.6 4.6 0 0 0 24.2 11V2.2M28 15.8L32.6 2.2L37.2 15.8M29.7 11.3H35.5M41 2.2V15.8H46.5");
