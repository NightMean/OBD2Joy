import { useCallback, useState } from "react";

export const PRESS_A_DELAYS = [3, 5, 10, 15];

export interface Preferences {
  /** Look for a new version when the app opens. */
  checkForUpdates: boolean;
  /** Use the last adapter and car when the app opens. */
  connect: boolean;
  /** Seconds to switch to the game before the controller presses A. */
  pressADelay: number;
  /** Record the commands to the adapter and the replies. */
  verboseLogging: boolean;
}

const KEY = "obd2joy.preferences";
const DEFAULTS: Preferences = { checkForUpdates: true, connect: false, pressADelay: 3, verboseLogging: false };

function load(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null") ?? {};
    return {
      checkForUpdates: typeof saved.checkForUpdates === "boolean" ? saved.checkForUpdates : DEFAULTS.checkForUpdates,
      connect: typeof saved.connect === "boolean" ? saved.connect : DEFAULTS.connect,
      pressADelay: PRESS_A_DELAYS.includes(saved.pressADelay) ? saved.pressADelay : DEFAULTS.pressADelay,
      verboseLogging: saved.verboseLogging === true,
    };
  } catch {
    return DEFAULTS;
  }
}

export function usePreferences() {
  const [preferences, setPreferences] = useState(load);
  const change = useCallback((patch: Partial<Preferences>) => setPreferences(previous => {
    const next = { ...previous, ...patch };
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  }), []);
  return [preferences, change] as const;
}
