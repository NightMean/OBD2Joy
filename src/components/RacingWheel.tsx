/** Angles are in degrees from the top, clockwise. */
const point = (angle: number, radius: number) => {
  const a = angle * Math.PI / 180;
  return `${(radius * Math.sin(a)).toFixed(2)} ${(-radius * Math.cos(a)).toFixed(2)}`;
};

/** A circle with a soft flat bottom. A thumb rest above each side spoke makes the rim thicker. */
function edge(angle: number, radius: number, bottom: number, thumb: number) {
  const down = -Math.cos(angle * Math.PI / 180);
  const round = down > 0 ? (radius ** -16 + (bottom / down) ** -16) ** (-1 / 16) : radius;
  const fromThumb = Math.abs(angle > 180 ? angle - 360 : angle) - 62;
  return round + thumb * Math.exp(-((fromThumb / 13) ** 2));
}
const outer = (angle: number) => edge(angle, 71.5, 63, 1.8);
const inner = (angle: number) => edge(angle, 57.5, 49, -4);

/** The part of the rim between two angles. */
function rim(from: number, to: number) {
  const angles = Array.from({ length: Math.round((to - from) / 3) + 1 }, (_, i) => from + i * 3);
  return `M${angles.map(a => point(a, outer(a))).join("L")}L${angles.reverse().map(a => point(a, inner(a))).join("L")}Z`;
}
const contour = (radius: (angle: number) => number) =>
  `M${Array.from({ length: 120 }, (_, i) => point(i * 3, radius(i * 3))).join("L")}Z`;

const RIM = contour(outer) + contour(inner), GRIPS = [rim(39, 84), rim(276, 321)], MARK = rim(-6, 6);
const SPOKE = "M-10 12C-6 26 -5.5 42 -9.5 61H9.5C5.5 42 6 26 10 12Z" +
  "M0 31a3.2 3.2 0 1 0 .01 0ZM0 39.5a2.7 2.7 0 1 0 .01 0ZM0 47a2.2 2.2 0 1 0 .01 0Z";
const LOWER_SPOKE = "M-10 12C-6 24 -6 38 -11 53H11C6 38 6 24 10 12ZM0 30a2.9 2.9 0 1 0 .01 0ZM0 38a2.4 2.4 0 1 0 .01 0Z";

/** A racing wheel around 0,0 with a radius of 73. `hub` is the radius of its center. */
export function RacingWheel({ hub }: { hub: number }) {
  return <>
    <g fill="#8a90a0" stroke="#a9aebb" strokeWidth=".8" fillRule="evenodd">
      <path d={SPOKE} transform="rotate(-90)"/><path d={SPOKE} transform="rotate(90)"/><path d={LOWER_SPOKE}/>
    </g>
    <path d={RIM} fillRule="evenodd" fill="#2d3039"/>
    {GRIPS.map(d => <path key={d} d={d} fill="#1b1d23" stroke="#666b7a" strokeWidth="1.2"/>)}
    <path d={MARK} fill="var(--accent)"/>
    <path className="wheel-rim" d={RIM} stroke="#666b7a" strokeWidth="1.2"/>
    <circle r={hub} fill="#3b3f4a" stroke="#666b7a" strokeWidth="1.2"/>
    {[30, 90, 150, 210, 270, 330].map(bolt => <circle key={bolt} r="1.9" cx={hub - 4.4} transform={`rotate(${bolt})`} fill="#8a90a0"/>)}
    <circle r={hub - 9} fill="#1b1d23" stroke="#666b7a" strokeWidth="1.2"/>
  </>;
}
