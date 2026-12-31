/* oxlint-disable react/jsx-key -- These arrays are tables of drawings, not lists on the page. */
import { useId, type ReactNode } from "react";
import { Gauge } from "lucide-react";
import { lit, symbol, text, type Draw } from "./draw";

const WHITE = "var(--text)";

/** A car from the front. The wheels stand on y = 0. `bottom` runs from the right wheel to the left one. */
const car = (transform: string, bottom = "V0H5.6V-1.9H-5.6V0H-8.5") => <g transform={transform} fill={WHITE} stroke="none">
  <path fillRule="evenodd" d={"M-4.9 -12.5H4.9A1.7 1.7 0 0 1 6.5 -11.3L7.5 -7.7A2.6 2.6 0 0 1 8.5 -5.6" + bottom
    + "V-5.6A2.6 2.6 0 0 1 -7.5 -7.7L-6.5 -11.3A1.7 1.7 0 0 1 -4.9 -12.5ZM-4.5 -10.7L-5.5 -7.2H5.5L4.5 -10.7Z"}/>
  <path d="M-9.9 -8.3H-7L-7.6 -6.8H-9.9ZM9.9 -8.3H7L7.6 -6.8H9.9Z"/>
</g>;

/** A solid shape with a line cut out of it, so that the background stays visible in the line. */
function Cut({ line, children }: { line: string; children: (mask: string) => ReactNode }) {
  const id = useId();
  return <>
    <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
      <rect width="24" height="24" fill="#fff" stroke="none"/><path d={line} stroke="#000" strokeWidth="1.9"/>
    </mask>
    {children(`url(#${id})`)}
  </>;
}

/** The words of a mode, the size of its picture, the width of its lines and the picture. The first match wins. */
const MODES: [RegExp, string, number, ReactNode][] = [
  [/snow|\bice|slippery|winter/, "0 2 31 18", 1.25, <>
    <g transform="translate(5.4 8.5)">
      {[0, 60, 120, 180, 240, 300].map(angle => <path key={angle} transform={`rotate(${angle})`} d="M0 0V-5.4M-1.7 -4.8L0 -3.1L1.7 -4.8"/>)}
    </g>
    {car("translate(20.8 17.3)")}<path d="M10 18.3H30" strokeWidth="2.2"/>
  </>],
  [/sand|desert/, "0 2 31.5 18", 2.2, <>
    <path d="M5.5 17.5V5.5M2.3 8.5V10.3A1.5 1.5 0 0 0 3.8 11.8H5.5M8.7 7V9.3A1.5 1.5 0 0 1 7.2 10.8H5.5" strokeWidth="2"/>
    {car("translate(20.5 17.3)")}<path d="M1.5 18.3H30"/>
  </>],
  [/\bsport|dynamic|\brace|\btrack/, "0 0 25 22", 2, <g transform="translate(8 1.5) skewX(-18)">
    <path d="M0 0V19"/>
    <path d="M2.2 0L7 1.5V5.4L2.2 3.9ZM11.8 .2L16.6 1.5V5.4L11.8 4.1ZM7 5.4L11.8 4.1V8L7 9.3ZM2.2 7.8L7 9.3V13.2L2.2 11.7ZM11.8 8L16.6 9.3V13.2L11.8 11.9Z" fill={WHITE} stroke="none"/>
  </g>],
  [/\beco|efficien/, "1 1 22 22", 2, <g stroke="var(--green)">
    <Cut line="M4 21C5.5 15.5 9 11.5 14.5 9.5">{mask =>
      <path mask={mask} d="M21.7 2.3C10.5 2.8 4 6.3 4 12.8C4 16.6 7 18.7 10.6 18.2C17.6 17.2 20.9 11 21.7 2.3Z" fill="var(--green)" stroke="none"/>}</Cut>
    <path d="M3.3 21.8C3.7 20 4.3 18.5 5.1 17"/>
  </g>],
  [/comfort/, "0 1.5 25 16.5", 2.2, <>{car("translate(12.5 15.3)")}<path d="M1.5 16.3H23.5"/></>],
  [/smart/, "0 2 24 20", 2, <>
    <Cut line="M14.3 12.3C13.8 11.3 12.9 11 12 11C10.7 11 9.7 11.7 9.7 12.7C9.7 15 14.5 14 14.5 16.4C14.5 17.5 13.3 18.2 12 18.2C10.9 18.2 9.9 17.7 9.5 16.7">{mask =>
      <circle mask={mask} cx="12" cy="14.5" r="7.2" fill={WHITE} stroke="none"/>}</Cut>
    <path d="M3.9 9.8L2.1 8.8M7.3 6.4L6.3 4.6M12 5.1V3.1M16.7 6.4L17.7 4.6M20.1 9.8L21.9 8.8"/>
  </>],
  [/individual|custom|personal/, "2 2 20 20", 2.2, <>
    <path d="M3 5.5H21M3 12H21M3 18.5H21"/>
    <g fill={WHITE} stroke="none"><circle cx="15.5" cy="5.5" r="2.9"/><circle cx="8" cy="12" r="2.9"/><circle cx="14" cy="18.5" r="2.9"/></g>
  </>],
  [/normal|standard/, "2 2 20 20", 2.4, <path d="M3.7 20.5L8.5 3.5M20.3 20.5L15.5 3.5M12 4V6.5M12 10.5V13.5M12 17.5V20.5"/>],
  [/mud|off.?road|terrain|gravel|\brock/, "0 0 25 17.5", 2.4, <>
    {car("translate(12.1 12.3) rotate(-8) scale(.86)", "V-.5H5.2V-2.3H-5.2V.3H-8.5")}
    <path d="M1.7 14.9C3.2 13.8 4.7 13.3 5.9 13.5C7.4 13.8 7.7 15.9 9.5 15.9C11.7 15.9 13.5 11.9 15.9 11.7C17.7 11.6 18.5 13.2 20.1 13.5C21.3 13.7 22.3 13.4 23.3 13.1"/>
  </>],
];

/** The picture of the mode with this name. A name that is not known shows `children`. */
function DriveModeIcon({ name, className, children }: { name: string; className: string; children: ReactNode }) {
  const words = name.replace(/_/g, " ");
  const mode = MODES.find(([known]) => known.test(words));
  if (!mode) return children;
  const [, viewBox, width, picture] = mode;
  return <svg viewBox={viewBox} className={className} stroke={WHITE} strokeWidth={width}>{picture}</svg>;
}

export const driveMode: Draw = (state, id) => <DriveModeIcon name={state?.position ? text(state.position) : id} className={lit(!state || state.on)}>
  {symbol(Gauge)(state, id)}
</DriveModeIcon>;
