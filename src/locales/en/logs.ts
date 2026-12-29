import type { LogLevel } from "../../types";

export const logs = {
  level: "Level",
  all: "All",
  levels: { verbose: "Verbose", info: "Info", warn: "Warning", error: "Error" } satisfies Record<LogLevel, string>,
  search: "Search logs",
  /** The page shows only the newest ones of many entries. */
  found: (shown: number, all: number) => shown < all ? `Newest ${shown} of ${all}` : `${all} found`,
  noMatch: "No entries match your search.",
  onlyFiltered: (filter: string) => `Only these entries: ${filter}`,
  verboseLogging: "Verbose logging",
  copy: "Copy",
  copied: "Copied",
  export: "Export",
  fileName: (date: string) => `obd2joy-logs-${date}.txt`,
  saved: (path: string) => `Saved to ${path}`,
  clear: "Clear",
  clearTitle: "Clear all logs?",
  clearText: "You cannot get them back. Export them first if you want to report a problem.",
  cancel: "Cancel",
  empty: "No entries.",
  emptyLevel: {
    verbose: "No verbose entries. Turn on Verbose logging to record them.", info: "No info entries.", warn: "No warnings.", error: "No errors.",
  } satisfies Record<LogLevel, string>,
};
