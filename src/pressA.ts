import { useEffect, useRef, useState } from "react";
import { dashboard as t } from "./locales/en/dashboard";

/** Counts down, so that the user can switch to the game before the controller sends A. */
export function usePressA(active: boolean, seconds: number, send: () => void) {
  const [left, setLeft] = useState<number>();
  const latest = useRef(send);
  latest.current = send;

  useEffect(() => { if (!active) setLeft(undefined); }, [active]);
  useEffect(() => {
    if (left === undefined) return;
    if (left === 0) latest.current();
    const timer = window.setTimeout(() => setLeft(left > 0 ? left - 1 : undefined), left > 0 ? 1000 : 1500);
    return () => window.clearTimeout(timer);
  }, [left]);

  return {
    start: () => setLeft(seconds),
    waiting: left !== undefined,
    notice: left === undefined ? undefined : left > 0 ? t.goToGame(left) : t.pressedA,
  };
}
