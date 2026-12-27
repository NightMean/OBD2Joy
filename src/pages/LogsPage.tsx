import { useState } from "react";
import { Copy, Check, Trash2 } from "lucide-react";
import type { AppLogEntry, LogLevel } from "../types";

interface Props {
  logs: AppLogEntry[];
  onClear: () => void;
}

function formatTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function LogsPage({ logs, onClear }: Props) {
  const [filter, setFilter] = useState<"all" | LogLevel>("all");
  const [copied, setCopied] = useState(false);

  const visible = filter === "all" ? logs : logs.filter((l) => l.level === filter);

  const handleCopy = async () => {
    const text = visible
      .map((l) => `[${formatTime(l.timestamp_ms)}] [${l.level.toUpperCase()}] [${l.component}] ${l.message}`)
      .join("\n");
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 420 }}>
      <div className="card-header">
        <div className="row" style={{ gap: 8 }}>
          <div className="card-title">Activity Logs ({visible.length})</div>
          {(["all", "info", "warn", "error"] as const).map((lvl) => (
            <button
              key={lvl}
              className={`btn btn-sm ${filter === lvl ? "btn-primary" : ""}`}
              onClick={() => setFilter(lvl)}
            >
              {lvl.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={handleCopy} disabled={visible.length === 0}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? "Copied" : "Copy Logs"}
          </button>
          <button className="btn btn-sm btn-danger" onClick={onClear} disabled={logs.length === 0}>
            <Trash2 size={13} />
            Clear
          </button>
        </div>
      </div>

      <div className="log-console">
        {visible.length === 0 ? (
          <div className="muted" style={{ padding: 14 }}>
            {logs.length ? "No entries at this level." : "No log entries recorded yet."}
          </div>
        ) : (
          visible.map((entry) => (
            <div key={entry.id} className="log-line">
              <span className="muted mono" style={{ flexShrink: 0 }}>
                {formatTime(entry.timestamp_ms)}
              </span>
              <span
                className={`badge ${
                  entry.level === "error"
                    ? "missing"
                    : entry.level === "warn"
                    ? "compatible"
                    : "generic"
                }`}
                style={{ minWidth: 52, justifyContent: "center" }}
              >
                {entry.level.toUpperCase()}
              </span>
              <span className="mono muted" style={{ minWidth: 74, flexShrink: 0 }}>
                {entry.component}
              </span>
              <span className="mono" style={{ fontSize: 12.5, wordBreak: "break-word" }}>
                {entry.message}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
