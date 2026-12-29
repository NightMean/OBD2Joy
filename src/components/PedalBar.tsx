import { useRef } from "react";
import { useGlide } from "../glide";

/** `pressed` is 0 for a released pedal and 1 for a fully pressed one. */
export function PedalBar({ id, pressed, hz }: { id: string; pressed: number; hz: number }) {
  const bar = useRef<HTMLElement>(null);
  useGlide(pressed, hz, shown => { bar.current!.style.height = `${shown * 100}%`; });
  return <span className="pedal-bar"><i ref={bar} className={`pedal-${id}`}/></span>;
}
