import { AMBER, GREEN, change, icon, isOff, lit, simple, text, type Draw, type NamedProps } from "./draw";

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

function Arrow({ on, flip }: { on: boolean; flip?: boolean }) {
  return <path className={`${lit(on)} blink`} transform={flip ? "matrix(-1 0 0 1 64 0)" : undefined}
    d="M2 15L16 2V9H28V21H16V28Z" fill={GREEN}/>;
}

/** The brightness of the instruments: a bulb under the scale of a gauge. */
function BrightnessIcon({ name, className }: NamedProps) {
  const sign = change(name);
  return icon(sign ? "0 0 40 25" : "0 0 30 25", GREEN, 2.1, <>
    <path d="M5 11.5L1.8 8Q15 -4 28.2 8L25 11.5M10 3V6M20 3V6"/>
    <path d="M12.5 17.5A5 5 0 1 1 17.5 17.5V23.5H12.5ZM12.5 20.5H17.5" strokeWidth="1.9"/>
    {sign && <path d={sign === "+" ? "M31 15H39M35 11V19" : "M31 15H39"} strokeWidth="2.4"/>}
  </>, className);
}

export const fogLights: Draw = state => {
  const name = text(state?.position);
  const known = !!state?.position && !isOff(state.position);
  const on = state?.position ? known : !!state?.on;
  return <svg viewBox="0 0 124 44">
    <Lamp x={33} color={GREEN} fog on={!state || (on && (/front/.test(name) || !/rear/.test(name)))}/>
    <Lamp x={91} color={AMBER} fog flip on={!state || (on && /rear/.test(name))}/>
  </svg>;
};

export const highBeam: Draw = (state, id) => <svg viewBox="0 0 60 44">
  <Lamp x={36} color="#4d9bff" on={!state || state.on}/>
  {/auto|assist/.test(`${id} ${text(state?.position)}`) && <AutoLetter color="#4d9bff" on={!state || state.on}/>}
</svg>;

export const headlights: Draw = (state, id) => {
  const name = state?.position ? text(state.position) : id;
  const on = !state || (state.position ? !isOff(state.position) : state.on);
  if (/parking|(position|side)[ _]?(light|lamp)/.test(name)) return <svg viewBox="0 0 84 44">
    <Lamp x={20} color={GREEN} short on={on}/><Lamp x={64} color={GREEN} short flip on={on}/>
  </svg>;
  return <svg viewBox="0 0 60 44">
    <Lamp x={36} color={GREEN} on={on}/>
    {/auto/.test(name) && <AutoLetter color={GREEN} on={on}/>}
  </svg>;
};

export const blinkers: Draw = state => {
  const name = text(state?.position);
  return <svg viewBox="0 0 64 30">
    <Arrow on={!state || (state.left ?? /left|hazard/.test(name))}/><Arrow flip on={!state || (state.right ?? /right|hazard/.test(name))}/>
  </svg>;
};

export const hazardLights = simple("var(--red)", <><path d="M22 5L41 38H3Z"/><path d="M22 18L31 33H13Z"/></>, "0 0 44 44", 3);

export const interiorLight = simple(AMBER, <>
  <path d="M3 4.500h18l-2.800 5.500H5.800Z" fill={AMBER} fillOpacity=".25"/>
  <path d="M12 14v6.500M7.200 13.500l-3 5.500M16.800 13.500l3 5.500"/>
</>);

export const brightness: Draw = (state, id) => <BrightnessIcon name={id} className={lit(!state || state.on || !!state.amount)}/>;
