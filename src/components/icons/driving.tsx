import { ChevronLeft, ChevronRight } from "lucide-react";
import { AMBER, GREEN, icon, lit, sign, simple, symbol, type Draw, type NamedProps } from "./draw";

/** The pedals and the wheel have the shapes of the Dashboard. */
const pedal = (top: number, pad: string, grip: string) => simple("var(--text)", <><path d={`M12 1.5V${top}`} strokeWidth="2.6"/><path d={pad}/><path d={grip} strokeWidth="1.7"/></>);

export const brake = pedal(9.5, "M3.2 9.5H20.8L19.2 20.5H4.8Z", "M7.2 13H10.3M13.7 13H16.8M7.6 17H10.3M13.7 17H16.4");
export const clutch = pedal(9.5, "M5.5 9.5H18.5L17.2 20.5H6.8Z", "M9 13H15M9.4 17H14.6");
export const accelerator = pedal(6.5, "M7.6 6.5H16.4L15.7 21.5H8.3Z", "M12 10.5V17.5");

export const steering = simple("var(--text)", <>
  <path d="M7.4 20.3A9.4 9.4 0 1 1 16.6 20.3Z" strokeWidth="2.7"/>
  <path d="M9.6 2.9A9.4 9.4 0 0 1 14.4 2.9" stroke="var(--accent)" strokeWidth="2.7" strokeLinecap="butt"/>
  <path d="M3 12.2H8.5M15.5 12.2H21M12 15.7V20" strokeWidth="2.4"/><circle cx="12" cy="12.2" r="3.2"/>
</>);

export const gear = simple("var(--text)", <>
  <path d="M5 6v12M12 6v12M19 6v6H5"/>
  {[[5, 4], [12, 4], [19, 4], [5, 20], [12, 20]].map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.5"/>)}
</>, undefined, 1.8);

export const shiftDown = symbol(ChevronLeft);
export const shiftUp = symbol(ChevronRight);

const PARKING_BRAKE = <><circle cx="30" cy="22" r="14"/><path d="M26 30V14H31a4.500 4.500 0 0 1 0 9H26M10 8A22 22 0 0 0 10 36M50 8A22 22 0 0 1 50 36"/></>;

export const autoHold = simple(GREEN, PARKING_BRAKE, "0 0 60 44", 3);
export const parkingBrake = simple("var(--red)", PARKING_BRAKE, "0 0 60 44", 3);

export const engineStart = sign("0 0 28 28", 2.2, <><circle cx="14" cy="14" r="12.5"/><path d="M14 6.5V13M9.7 9A6.7 6.7 0 1 0 18.3 9" strokeWidth="2.6"/></>);

export const autoStop = simple(GREEN,
  <><path d="M36 10A18 18 0 1 0 40 22M40 4V12H32"/><path d="M15 30L22 13L29 30M17.5 24.5H26.5"/></>, "0 0 44 44", 3);

/** A lock on the axle, or on the shaft between both axles. */
function DifferentialLockIcon({ name, className }: NamedProps) {
  const axle = /rear|front/.test(name);
  return icon("0 0 26 28", AMBER, 2.2, <>
    <path d="M4 2.5V8.5M22 2.5V8.5M4 19.5V25.5M22 19.5V25.5" strokeWidth="4"/>
    <g transform={/front/.test(name) ? "matrix(1 0 0 -1 0 28)" : undefined}>
      <path d={axle ? "M4 5.5H22M4 22.5H7M19 22.5H22M13 5.5V15" : "M4 5.5H22M4 22.5H22M13 5.5V7.5M13 19V22.5"}/>
    </g>
    <g transform={`translate(13 ${axle ? /front/.test(name) ? 6 : 21 : 14})`}>
      <rect x="-4.5" y="-1.5" width="9" height="6.5" rx="1.2" fill={AMBER} strokeWidth="1"/>
      <path d="M-2.6 -1.5V-3.3A2.6 2.6 0 0 1 2.6 -3.3V-1.5" strokeWidth="1.8"/>
    </g>
  </>, className);
}

export const differentialLock: Draw = (state, id) => <DifferentialLockIcon name={id} className={lit(!state || state.on)}/>;

export const seatBelt = simple("var(--red)", <>
  <circle cx="12" cy="4.500" r="2.700"/>
  <path d="M5.500 21.500V15a6.500 6.500 0 0 1 13 0v6.500"/>
  <path d="M16.300 10L6 20.300" strokeWidth="2.800"/>
  <path d="M6 18h12.500"/>
</>);
