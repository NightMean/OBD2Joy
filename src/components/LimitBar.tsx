import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Range } from "../calibration";

export interface Mark {
  label: string;
  at: number;
  text: string;
  limits: Range;
  onMove: (value: number) => void;
}

interface Props {
  scale: Range;
  /** The reading fills the bar from this point. */
  origin: number;
  reading: number | undefined;
  className: string;
  /** The points of 100%. The user can drag them. */
  marks: Mark[];
}

export function LimitBar({ scale, origin, reading, className, marks }: Props) {
  const bar = useRef<HTMLDivElement>(null), grabbed = useRef(0);
  // The scale follows the values. During a drag it must stay, or the mark moves away from the mouse.
  const [held, setHeld] = useState<Range>();
  const { min, max } = held ?? scale;
  const place = (value: number) => Math.max(0, Math.min(1, (value - min) / (max - min))) * 100;
  const from = place(origin), to = place(reading ?? origin);

  const valueAt = (e: PointerEvent) => {
    const box = bar.current!.getBoundingClientRect();
    return min + (e.clientX - box.left) / box.width * (max - min);
  };
  const move = (mark: Mark, value: number) => mark.onMove(Math.max(mark.limits.min, Math.min(mark.limits.max, value)));
  const release = () => setHeld(undefined);
  const onKey = (e: KeyboardEvent, mark: Mark) => {
    const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!direction) return;
    e.preventDefault();
    move(mark, mark.at + direction * (Math.abs(mark.at) < 10 ? 0.1 : 1));
  };

  return <div ref={bar} className="limit-bar">
    <i className={className} style={{ left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%` }}/>
    {marks.map(mark => <span key={mark.label} role="slider" tabIndex={0} aria-label={mark.label} aria-valuetext={mark.text}
      aria-valuenow={mark.at} aria-valuemin={mark.limits.min} aria-valuemax={mark.limits.max} style={{ left: `${place(mark.at)}%` }}
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        grabbed.current = mark.at - valueAt(e);
        setHeld(scale);
      }}
      onPointerMove={e => { if (held) move(mark, valueAt(e) + grabbed.current); }}
      onLostPointerCapture={release} onKeyDown={e => onKey(e, mark)}/>)}
  </div>;
}
