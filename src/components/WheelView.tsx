import { useRef } from "react";
import { useGlide } from "../glide";
import { HornShape } from "./icons/steeringWheel";
import { RacingWheel } from "./RacingWheel";

interface Props {
  angle: number | undefined;
  /** -1 for full left, 1 for full right. */
  steering: number;
  /** Readings per second. */
  hz: number;
  horn?: boolean;
  blinkers?: { left: boolean; right: boolean };
}

const arrow = (x: number, side: 1 | -1, on: boolean) =>
  <path className={`telltale blink${on ? " lit" : ""}`} fill="var(--green)" d={`M${x} 62l${22 * side} -19v10h${18 * side}v18h${-18 * side}v10Z`}/>;

/** The wheel turns with the car. A car with a horn or turn signals also shows them here. */
export function WheelView({ angle, steering, hz, horn, blinkers }: Props) {
  const wheel = useRef<SVGGElement>(null), bar = useRef<SVGRectElement>(null);
  useGlide(angle ?? 0, hz, shown => wheel.current!.setAttribute("transform", `rotate(${shown})`));
  useGlide(Math.max(-1, Math.min(1, steering)) * 100, hz, shown => {
    bar.current!.setAttribute("x", String(110 + Math.min(0, shown)));
    bar.current!.setAttribute("width", String(Math.abs(shown)));
  });
  return <svg className={`wheel-view${angle === undefined ? " missing" : ""}`} viewBox={blinkers ? "8 0 304 232" : "46 0 228 232"} aria-hidden="true">
    {blinkers && <>{arrow(12, 1, blinkers.left)}{arrow(308, -1, blinkers.right)}</>}
    <g transform="translate(160 108) scale(1.3)">
      <g ref={wheel}>
        <RacingWheel hub={horn === undefined ? 23 : 29}/>
        {horn !== undefined &&
          <svg className={`telltale${horn ? " lit" : ""}`} x="-14" y="-8.5" width="28" height="17" viewBox="2 0 58 36" style={{ color: "var(--amber)" }}>
            <HornShape/>
          </svg>}
      </g>
    </g>
    <g transform="translate(50 46)">
      <rect x="10" y="172" width="200" height="9" rx="4.5" fill="#101114" stroke="var(--border-strong)"/>
      <rect ref={bar} y="172" height="9" rx="4.5" fill="var(--accent)"/>
      <path d="M110 168V185" stroke="var(--muted)" strokeWidth="1.5"/>
    </g>
  </svg>;
}
