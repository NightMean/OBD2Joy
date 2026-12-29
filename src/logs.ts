import type { AppLogEntry } from "./types";

/** The newest entries. Verbose entries have their own limit, so they cannot push out the others. */
export function newest(logs: AppLogEntry[], limit: number, verboseLimit = limit) {
  const from = (verbose: boolean, count: number) => logs.filter(l => (l.level === "verbose") === verbose).at(-count)?.id ?? 0;
  const verbose = from(true, verboseLimit), others = from(false, limit);
  return logs.filter(l => l.id >= (l.level === "verbose" ? verbose : others));
}
