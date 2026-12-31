import type { SelectorPosition } from "../../types";
import { AMBER, GREEN, isOff, lit, sign, simple, text, type Draw, type IconState } from "./draw";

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

export const openParts: Draw = (state, id) => <Openings id={id} state={state}/>;

export const bootButton = sign("0 0 38 19.5", 2, <>
  <path d="M26 5H14Q10 6.5 7.2 8.7Q1.2 9.4 1.2 12.5V13.5Q1.3 15 3.6 15A3 3 0 0 0 9.6 15H21.4A3 3 0 0 0 27.4 15H28.4Q30.6 11 27.9 7M26 5L30 2L33.3 2.7"/>
  <path d="M35.9 7.8Q36 12 33.8 15.3" strokeWidth="1.6"/><path d="M36 5L38 8.6H33.9ZM32.3 17.5L32.5 13.5L36 15.7Z" fill={GREEN} stroke="none"/>
</>);

export const fuelDoor = sign("0 0 27 26", 2.2, <>
  <g style={{ strokeLinejoin: "miter", strokeLinecap: "butt" }}><path d="M4 24V2.5H15.5V24M1 24H18.5"/><path d="M7 5.5H12.5V10.5H7Z" fill={GREEN} stroke="none"/></g>
  <path d="M15.5 14H18.5V19.5A2.2 2.2 0 0 0 23 19.5V8.5L18.8 4.2"/>
</>);

export const lock = simple(AMBER,
  <><rect x="8" y="19" width="28" height="20" rx="4" fill={AMBER} fillOpacity=".2"/><path d="M14 19V13a8 8 0 0 1 16 0V19"/></>, "0 0 44 44", 3);

export const childLock = simple(AMBER, <>
  <path d="M39 22V8a5 5 0 0 0-5-5H20a9 9 0 0 0-7.4 3.9L3 21V36a4 4 0 0 0 4 4H20"/>
  <path d="M12 10.5H39V21.5H4.5Z" fill={AMBER} stroke="none"/>
  <rect x="26" y="32" width="16" height="10" rx="2" fill={AMBER}/><path d="M29.7 32V29.5a4.3 4.3 0 0 1 8.6 0V32"/>
</>, "0 0 44 44", 3);
