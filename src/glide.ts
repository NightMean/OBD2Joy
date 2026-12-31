import { useLayoutEffect, useRef } from "react";

/**
 * Moves a drawing evenly from one reading to the next. A car can send only three or four readings
 * per second, so each movement takes about as long as the wait for the next reading.
 *
 * `draw` runs for every frame. A CSS transition is not an option, because the browser then turns a
 * finished picture of the wheel, which looks blurred.
 */
export function useGlide(value: number, hz: number, draw: (value: number) => void) {
  const shown = useRef(value), lastFrame = useRef(0), latest = useRef(draw);
  latest.current = draw;

  useLayoutEffect(() => {
    const from = shown.current, now = performance.now();
    // Continue from the last frame, so that a new reading does not slow the movement down.
    const start = now - lastFrame.current < 50 ? lastFrame.current : now;
    // A little longer than the wait, because the readings do not arrive at exact times.
    const length = Math.min(400, Math.max(100, 1150 / (hz || 10)));
    let frame = 0;
    const step = (time: number) => {
      const part = Math.min(1, Math.max(0, (time - start) / length));
      shown.current = from + (value - from) * part;
      latest.current(shown.current);
      if (part === 1 || from === value) return;
      lastFrame.current = time;
      frame = requestAnimationFrame(step);
    };
    step(start);
    return () => cancelAnimationFrame(frame);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- Only a new reading starts a movement.
  }, [value]);
}
