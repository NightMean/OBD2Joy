import { useRef } from "react";
import { useGlide } from "../glide";

/**
 * A hanging pedal, seen from the eyes of the driver. The driver looks down at the pedals, so a
 * pressed pedal moves up in the picture, turns away and looks shorter.
 *
 * All sizes are in millimeters, all angles in degrees. The pedal turns around a horizontal axis at
 * 0,0,0: x is right, y is up and z is forward. The accelerator turns less than the other pedals.
 */
const PEDALS = {
  brake: { top: 88, bottom: 70, height: 60, turn: 20 },
  clutch: { top: 74, bottom: 60, height: 60, turn: 24 },
  accelerator: { top: 44, bottom: 40, height: 92, turn: 13 },
};
const ARM = 260, RELEASED = 22, PAD_LEAN = 8, EYE_ANGLE = 39, EYE_DISTANCE = 1160;

type Point = [x: number, y: number];
const sin = (angle: number) => Math.sin(angle * Math.PI / 180);
const cos = (angle: number) => Math.cos(angle * Math.PI / 180);
const text = ([x, y]: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`;
const polygon = (points: Point[]) => `M${points.map(text).join("L")}Z`;

/** The outlines of the arm, the edge, the metal pad, its rubber and the metal strips on the rubber. */
function outlines(id: string, pressed: number) {
  const size = PEDALS[id as keyof typeof PEDALS] ?? PEDALS.brake;
  const angle = RELEASED - size.turn * pressed;

  /** `along` goes down the arm, `toward` goes to the driver. */
  const see = (x: number, along: number, toward: number): Point => {
    const y = -along * cos(angle) + toward * sin(angle), z = -along * sin(angle) - toward * cos(angle);
    const fromPadY = y + ARM * cos(RELEASED), fromPadZ = z + ARM * sin(RELEASED);
    const scale = EYE_DISTANCE / (EYE_DISTANCE + fromPadZ * cos(EYE_ANGLE) - fromPadY * sin(EYE_ANGLE));
    return [x * scale, -(y * cos(EYE_ANGLE) + z * sin(EYE_ANGLE)) * scale];
  };
  /** A point on the pad. `down` starts at the center of the pad. */
  const onPad = (x: number, down: number, toward: number) =>
    see(x, ARM + down * cos(PAD_LEAN) - toward * sin(PAD_LEAN), toward * cos(PAD_LEAN) + down * sin(PAD_LEAN));
  const halfWidth = (down: number) => (size.top + (size.bottom - size.top) * (down / size.height + .5)) / 2;

  const plate = (inset: number, toward: number) => {
    const low = size.height / 2 - inset, radius = 9 - inset * .6;
    const at = (side: 1 | -1, down: number, fromEdge = 0) => text(onPad(side * (halfWidth(down) - inset - fromEdge), down, toward));
    return `M${at(-1, -low, radius)}L${at(1, -low, radius)}Q${at(1, -low)} ${at(1, -low + radius)}L${at(1, low - radius)}Q${at(1, low)} ${at(1, low, radius)}`
      + `L${at(-1, low, radius)}Q${at(-1, low)} ${at(-1, low - radius)}L${at(-1, -low + radius)}Q${at(-1, -low)} ${at(-1, -low, radius)}Z`;
  };
  const strip = (left: number, right: number, top: number, bottom: number) =>
    polygon([onPad(left, top, 2), onPad(right, top, 2), onPad(right, bottom, 2), onPad(left, bottom, 2)]);

  const left: Point[] = [], right: Point[] = [];
  for (let along = 80; along <= ARM; along += 18) {
    const half = 6.5 + 3 * along / ARM, behind = -14 - 16 * sin(180 * along / ARM);
    left.push(see(-half, along, behind));
    right.unshift(see(half, along, behind));
  }
  return [
    polygon([...left, ...right]),
    [-12, -8, -4].map(toward => plate(0, toward)).join(""),
    plate(0, 0),
    plate(6, 1),
    id === "accelerator" ? strip(-4, 4, -28, 28)
      : id === "clutch" ? [-10, 10].map(down => strip(15 - halfWidth(down), halfWidth(down) - 15, down - 2.6, down + 2.6)).join("")
      : [-15, 0, 15].map(down => {
      const end = halfWidth(down) - 15;
      return strip(-end, -5, down - 2.2, down + 2.2) + strip(5, end, down - 2.2, down + 2.2);
    }).join(""),
  ];
}

export function Pedal({ id, pressed, hz }: { id: string; pressed: number; hz: number }) {
  const drawing = useRef<SVGSVGElement>(null);
  useGlide(pressed, hz, shown => outlines(id, shown).forEach((d, i) => drawing.current!.children[i].setAttribute("d", d)));
  return <svg ref={drawing} className="pedal" viewBox="-50 144 100 151" preserveAspectRatio="xMidYMin" aria-hidden="true">
    <path fill="#2d3039" stroke="#666b7a" strokeWidth="1.2"/>
    <path fill="#4a4e5a" stroke="#4a4e5a"/>
    <path className="pedal-plate" fill="#a3a9b7" stroke="#c3c8d3"/>
    <path fill="#1b1d23"/>
    <path fill="#a3a9b7" stroke="#a3a9b7" strokeWidth="1.6"/>
  </svg>;
}
