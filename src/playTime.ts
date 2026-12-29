import { useEffect, useRef, useState } from "react";

/** Hours with game output on. The app asks for support once after each of them. */
const ASK_AFTER = [5, 20];
const KEY = "obd2joy.playtime";
/** A longer gap between two updates means that the computer was asleep. */
const LONGEST_STEP = 120;

interface PlayTime {
  seconds: number;
  /** How many of the limits in ASK_AFTER were handled. */
  asked: number;
  never: boolean;
}

function load(): PlayTime {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && saved.seconds >= 0 && Number.isInteger(saved.asked) && typeof saved.never === "boolean") return saved;
  } catch { /* A damaged entry starts again at zero. */ }
  return { seconds: 0, asked: 0, never: false };
}
const save = (patch: Partial<PlayTime>) => localStorage.setItem(KEY, JSON.stringify({ ...load(), ...patch }));

/** Counts the time with game output on. It stays on this computer. */
export function usePlayTime(live: boolean) {
  const [hours, setHours] = useState<number>();
  const stoppedByUser = useRef(false);

  useEffect(() => {
    if (!live) return;
    stoppedByUser.current = false;
    let last = Date.now();
    const count = () => {
      const now = Date.now();
      save({ seconds: load().seconds + Math.max(0, Math.min(LONGEST_STEP, (now - last) / 1000)) });
      last = now;
    };
    const timer = window.setInterval(count, 30_000);
    return () => {
      window.clearInterval(timer);
      count();
      // After a lost connection the user wants to get back to the game, so do not ask then.
      if (!stoppedByUser.current) return;
      const { seconds, asked, never } = load();
      const reached = ASK_AFTER.filter(limit => seconds >= limit * 3600).length;
      if (never || reached <= asked) return;
      save({ asked: reached });
      setHours(Math.floor(seconds / 3600));
    };
  }, [live]);

  return {
    /** The hours to show in the support window, or nothing when it is closed. */
    hours,
    userStops: () => { stoppedByUser.current = true; },
    close: () => setHours(undefined),
    never: () => { save({ never: true }); setHours(undefined); },
  };
}
