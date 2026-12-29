import type { LogLevel } from "../../types";

export const logs = {
  level: "Level",
  all: "All",
  levels: { info: "Info", warn: "Warning", error: "Error" } satisfies Record<LogLevel, string>,
  copy: "Copy",
  copied: "Copied",
  clear: "Clear",
  empty: "No entries.",
};
