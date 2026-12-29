import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, Trash2 } from "lucide-react";
import { logs as t } from "../locales/en/logs";
import type { AppLogEntry, LogLevel } from "../types";
import "./logs.css";

const LEVELS = ["all", "info", "warn", "error"] as const;
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
const levelName = (level: LogLevel | "all") => level === "all" ? t.all : t.levels[level];

export function LogsPage({ logs, onClear }: { logs: AppLogEntry[]; onClear: () => void }) {
  const [level, setLevel] = useState<LogLevel | "all">("all");
  const [copied, setCopied] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const visible = level === "all" ? logs : logs.filter(l => l.level === level);

  // New entries stay in view until the user scrolls back.
  useLayoutEffect(() => {
    if (atEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [visible.length, visible[visible.length - 1]?.id]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    await navigator.clipboard.writeText(visible.map(l => `[${time(l.timestamp_ms)}] [${l.level.toUpperCase()}] [${l.component}] ${l.message}`).join("\n"));
    setCopied(true);
  };

  return <section className="card logs">
    <header>
      <div className="log-levels" role="group" aria-label={t.level}>
        {LEVELS.map(l => <button key={l} type="button" aria-pressed={level === l} onClick={() => { atEnd.current = true; setLevel(l); }}>{levelName(l)}</button>)}
      </div>
      <button type="button" className="btn" disabled={!visible.length} onClick={copy}>{copied ? <Check size={17}/> : <Copy size={17}/>}{copied ? t.copied : t.copy}</button>
      <button type="button" className="btn" disabled={!logs.length} onClick={onClear}><Trash2 size={17}/>{t.clear}</button>
    </header>
    <div ref={list} className="log-list" tabIndex={0} onScroll={e => {
      const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
      atEnd.current = scrollHeight - scrollTop - clientHeight < 24;
    }}>
      {visible.map(l => <div key={l.id} className={l.level}>
        <time>{time(l.timestamp_ms)}</time><b>{levelName(l.level)}</b><span>{l.component}</span><p>{l.message}</p>
      </div>)}
      {!visible.length && <p className="muted">{t.empty}</p>}
    </div>
  </section>;
}
