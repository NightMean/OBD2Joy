import { useRef } from "react";
import { useGlide } from "../glide";
import { HornShape } from "./ControlIcon";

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
        <circle r="64" stroke="#2b2e37" strokeWidth="14"/><circle r="71" stroke="#555967" strokeWidth="1.2"/><circle r="57" stroke="#555967" strokeWidth="1.2"/>
        <path d="M-57 0H57M0 0V57" stroke="#343843" strokeWidth="12"/>
        <path d="M0 -56V-72" stroke="var(--accent)" strokeWidth="6"/>
        {horn === undefined
          ? <><circle r="19" fill="#18191e" stroke="#555967" strokeWidth="2"/><circle r="4.5" fill="var(--accent)"/></>
          : <><circle r="27" fill="#343843" stroke="#555967" strokeWidth="1.2"/>
            <svg className={`telltale${horn ? " lit" : ""}`} x="-16" y="-11" width="36" height="24" viewBox="0 0 60 40" overflow="visible" style={{ color: "var(--amber)" }}>
              <HornShape on={horn}/>
            </svg></>}
      </g>
    </g>
    <g transform="translate(50 46)">
      <rect x="10" y="172" width="200" height="9" rx="4.5" fill="#101114" stroke="var(--border-strong)"/>
      <rect ref={bar} y="172" height="9" rx="4.5" fill="var(--accent)"/>
      <path d="M110 168V185" stroke="var(--muted)" strokeWidth="1.5"/>
    </g>
  </svg>;
}
