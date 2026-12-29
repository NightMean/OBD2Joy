import type { LogLevel } from "../../types";

export const logs = {
  level: "Level",
  all: "All",
  levels: { verbose: "Verbose", info: "Info", warn: "Warning", error: "Error" } satisfies Record<LogLevel, string>,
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
};
