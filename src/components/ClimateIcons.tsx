import type { ReactNode } from "react";

const TARGET = "(windscreen|windshield|face|chest|body|feet|foot|floor|legs?)";

/** The IDs of a control for the air direction, and of a button for one direction. The air mass of the engine is not one. */
export const AIR_DIRECTION = new RegExp(`(?<!mass_)air_?(flow(?!_(rate|sensor|mass))|direction|distribution)|(air|fan|vent|blower|climate|hvac)_(to_)?(the_)?${TARGET}|${TARGET}_(air|vents?|blower|fan)(_|$)`);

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
export function AirDirectionIcon({ name, className }: { name: string; className: string }) {
  const words = name.toLowerCase().replace(/_/g, " ");
  const places = PLACES.filter(([known]) => known.test(words));
  return <svg viewBox="2 0 26 24" className={className} stroke="var(--green)" strokeWidth="1">
    <circle cx="24" cy="3.7" r="2.5" fill="var(--green)" stroke="none"/>
    <path d="M23.7 9.3L22 17.2L15.6 17L9 21.6" strokeWidth="3.4"/>
    <g fill="var(--green)">{places.length === 1 ? places[0][1]
      : <path d="M12.8 6.6H15.2V4.7L19.2 8.4L15.2 12.1V10.2H12.8ZM4.4 5V8.6H2.6L6.2 12.8L9.8 8.6H8V5Z"/>}</g>
  </svg>;
}

/** The words on the buttons of the climate control, with the size of each drawing. */
export const CLIMATE_WORDS = {
  ac: ["0 -3 36 27", "M2 17.8L7.2 2.8L12.4 17.8M4 12.8H10.4M15.8 19L21.2 1.6M33.8 2.8H29.5A4.8 4.8 0 0 0 24.7 7.6V13A4.8 4.8 0 0 0 29.5 17.8H33.8"],
  auto: ["0 0 50 18", "M2 15.8L6.6 2.2L11.2 15.8M3.7 11.3H9.5M15 2.2V11A4.6 4.6 0 0 0 24.2 11V2.2M27.5 2.2H36M31.8 2.2V15.8M43.5 2.2A4.5 4.5 0 0 1 48 6.7V11.3A4.5 4.5 0 0 1 39 11.3V6.7A4.5 4.5 0 0 1 43.5 2.2Z"],
  dual: ["0 0 48 18", "M2 2.2H5.5A5 5 0 0 1 10.5 7.2V10.8A5 5 0 0 1 5.5 15.8H2ZM15 2.2V11A4.6 4.6 0 0 0 24.2 11V2.2M28 15.8L32.6 2.2L37.2 15.8M29.7 11.3H35.5M41 2.2V15.8H46.5"],
} as const;
