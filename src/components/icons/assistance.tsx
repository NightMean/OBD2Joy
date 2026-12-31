import { CircleParking } from "lucide-react";
import { AMBER, GREEN, sign, simple, symbol, word } from "./draw";

export const cruiseControl = simple(GREEN, <path d="M14 34.5A14 14 0 1 1 34 34.5M24 25L31 17.5M3 4L11 11.5M11.3 5V11.8H4.5"/>, "0 0 44 40", 3);

export const cruiseResume = word("0 0 36.6 18", "M2 15.8V2.2H6.5A3.9 3.9 0 0 1 6.5 10H2M6.5 10L10.5 15.8M21.5 2.2H15.5V15.8H21.5M15.5 9H20.7M34 4.6C33.3 3 32 2.2 30.2 2.2C27.8 2.2 26.2 3.5 26.2 5.5C26.2 9.9 34.6 7.9 34.6 12.3C34.6 14.5 32.8 15.8 30.4 15.8C28.2 15.8 26.6 14.9 25.8 13.1");
export const cruiseSet = word("0 0 36.5 18", "M10.2 4.6C9.5 3 8.2 2.2 6.4 2.2C4 2.2 2.4 3.5 2.4 5.5C2.4 9.9 10.8 7.9 10.8 12.3C10.8 14.5 9 15.8 6.6 15.8C4.4 15.8 2.8 14.9 2 13.1M21.8 2.2H15.8V15.8H21.8M15.8 9H21M25.5 2.2H34.5M30 2.2V15.8");

export const speedLimiter = simple(GREEN, <>
  <path d="M9.5 26.5A14 14 0 1 1 34.5 26.5M22 20L28 13"/><path d="M10.5 32V41.5H15.5M21 32V41.5M27 41.5V32L31 38L35 32V41.5" strokeWidth="2.6"/>
</>, "0 0 44 44", 3);

export const distanceControl = simple(GREEN, <>
  <path d="M7.5 6.3L9.2 2.7A2 2 0 0 1 11 1.5H17A2 2 0 0 1 18.8 2.7L20.5 6.3M3.5 6.3H24.5M5.5 6.5V13.3M22.5 6.5V13.3M5.5 11.5H22.5"/>
  <path d="M8.5 9H9.5M18.5 9H19.5" strokeWidth="2.2"/><path d="M10 17.2Q14 15.2 18 17.2M7 21Q14 17.3 21 21M4 24.8Q14 19.4 24 24.8"/>
</>, "0 0 28 26", 2);

export const laneAssist = simple(GREEN, <>
  <path d="M7.5 2V5.5M7.5 10.2V13.8M7.5 18.5V22M20.5 2V5.5M20.5 10.2V13.8M20.5 18.5V22"/>
  <path d="M11 8.5A2.5 2.5 0 0 1 13.5 6h1A2.5 2.5 0 0 1 17 8.5v7a2.5 2.5 0 0 1-2.5 2.5h-1A2.5 2.5 0 0 1 11 15.5ZM13 10h2M13 14.5h2" strokeWidth="1.7"/>
  <path d="M1 9.5L4 12L1 14.5ZM27 9.5L24 12L27 14.5Z" fill={GREEN} strokeWidth="1"/>
</>, "0 0 28 24");

/** The other car drives beside the rear of the own car. */
export const blindSpot = sign("0 0 29 26", 1.8, <>
  <g fill="var(--text)" fillRule="evenodd" stroke="none">
    <path transform="translate(2 0)" d="M20.5 .8C23.4 .8 24.6 1.7 24.8 4.2L25 6.6V16.3C25 19.2 23.6 20.3 20.5 20.3S16 19.2 16 16.3V6.6L16.2 4.2C16.4 1.7 17.6 .8 20.5 .8ZM17.2 7.4Q20.5 5.5 23.8 7.4L23 9.8Q20.5 8.9 18 9.8ZM18 15.4Q20.5 16.1 23 15.4L23.7 17.7Q20.5 18.8 17.3 17.7Z"/>
    <path d="M6.5 11.8C9.4 11.8 10.6 12.7 10.8 15.2L11 17.6V25.5H9.6V20.5L9 20.8Q6.5 19.9 4 20.8L3.4 20.5V25.5H2V17.6L2.2 15.2C2.4 12.7 3.6 11.8 6.5 11.8ZM3.2 18.4Q6.5 16.5 9.8 18.4L9 20.8Q6.5 19.9 4 20.8ZM4.6 22.5H8.4V25.5H4.6Z"/>
  </g>
  <path d="M16.4 16.8Q15.5 20 17.8 22.2M13.6 15Q12.2 20.6 16 24.4" strokeWidth="1.8"/>
</>);

export const stabilityControl = simple(AMBER, <>
  <path d="M7.5 6.3L9.2 2.7A2 2 0 0 1 11 1.5H17A2 2 0 0 1 18.8 2.7L20.5 6.3M3.5 6.3H24.5M5.5 6.5V13.8M22.5 6.5V13.8M5.5 12H22.5"/>
  <path d="M8.5 9.2H9.5M18.5 9.2H19.5" strokeWidth="2.2"/>
  <path d="M6.5 16.3H9.5C13 17.6 13.5 18.9 10.8 20.1C8.5 21.1 7.2 21.7 7.5 22.4C7.8 23.2 9 24 10.2 24.7H6.5C3.8 23.5 2 22.3 2.4 21.3C3 20 9 19.5 9.2 18.4C9.3 17.7 8 17 6.5 16.3ZM18 16.3H21C24.5 17.6 25 18.9 22.3 20.1C20 21.1 18.7 21.7 19 22.4C19.3 23.2 20.5 24 21.7 24.7H18C15.3 23.5 13.5 22.3 13.9 21.3C14.5 20 20.5 19.5 20.7 18.4C20.8 17.7 19.5 17 18 16.3Z" fill={AMBER} stroke="none"/>
</>, "0 0 28 25", 2);

export const camera = sign("0 0 30 24", 2.2, <><path d="M2 8A2.5 2.5 0 0 1 4.5 5.5H15A2.5 2.5 0 0 1 17.5 8V16A2.5 2.5 0 0 1 15 18.5H4.5A2.5 2.5 0 0 1 2 16ZM17.5 10L22 7V17L17.5 14"/><path d="M26 4.5Q29.5 12 26 19.5"/></>);

export const parking = symbol(CircleParking);
