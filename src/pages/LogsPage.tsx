import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, Download, Trash2 } from "lucide-react";
import { api } from "../api";
import { Dialog } from "../components/Dialog";
import { Toggle } from "../components/Toggle";
import { logs as t } from "../locales/en/logs";
import type { AppLogEntry, LogLevel } from "../types";
import "./logs.css";

const LEVELS = ["all", "info", "warn", "error"] as const;
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const two = (n: number, width = 2) => String(n).padStart(width, "0");
const isoDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** The date and time for a file, with milliseconds, because an adapter can answer in a few of them. */
const stamp = (ms: number) => {
  const d = new Date(ms);
  return `${isoDay(d)} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`;
};
const levelName = (level: LogLevel | "all") => level === "all" ? t.all : t.levels[level];

interface Props {
  logs: AppLogEntry[];
  verbose: boolean;
  onVerbose: (on: boolean) => void;
  onClear: () => Promise<void>;
}

/** The app draws itself again for each reading of the car. This page changes only with its logs. */
export const LogsPage = memo(function LogsPage({ logs, verbose, onVerbose, onClear }: Props) {
  const [level, setLevel] = useState<LogLevel | "all">("all");
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const ofLevel = (entries: AppLogEntry[]) => level === "all" ? entries : entries.filter(l => l.level === level);
  const visible = ofLevel(logs);

  // New entries stay in view until the user scrolls back.
  useLayoutEffect(() => {
    if (atEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [visible.length, visible[visible.length - 1]?.id]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const run = async (action: () => Promise<void>) => {
    setMessage(undefined);
    try {
      await action();
    } catch (e) {
      setMessage({ text: String(e), error: true });
    }
  };
  // The app keeps more entries than the page shows.
  const lines = async () => ofLevel(await api.getLogs()).map(l => `[${stamp(l.timestamp_ms)}] [${l.level.toUpperCase()}] [${l.component}] ${l.message}`);
  const copy = () => run(async () => {
    await navigator.clipboard.writeText((await lines()).join("\n"));
    setCopied(true);
  });
  const save = () => run(async () => {
    setSaving(true);
    try {
      const day = isoDay(new Date());
      const { version, git_commit, os, arch } = await api.getBuildInfo();
      const head = `OBD2Joy ${version} (${git_commit}), ${os} ${arch}, ${day}`;
      const path = await api.exportLogs(t.fileName(day), [head, "", ...await lines(), ""].join("\n"));
      if (path) setMessage({ text: t.saved(path) });
    } finally {
      setSaving(false);
    }
  });

  return <>
  {message && <div role={message.error ? "alert" : "status"} className={`alert${message.error ? " err" : ""}`}><span>{message.text}</span></div>}
  <section className="card logs">
    <header>
      <div className="log-levels" role="group" aria-label={t.level}>
        {LEVELS.map(l => <button key={l} type="button" aria-pressed={level === l} onClick={() => { atEnd.current = true; setLevel(l); }}>{levelName(l)}</button>)}
      </div>
      <label className="log-verbose">{t.verboseLogging}<Toggle label={t.verboseLogging} on={verbose} onChange={onVerbose}/></label>
      <button type="button" className="btn" disabled={!visible.length} onClick={copy}>{copied ? <Check size={17}/> : <Copy size={17}/>}{copied ? t.copied : t.copy}</button>
      <button type="button" className="btn" disabled={!visible.length || saving} onClick={save}><Download size={17}/>{t.export}</button>
      <button type="button" className="btn" disabled={!logs.length} onClick={() => setAsking(true)}><Trash2 size={17}/>{t.clear}</button>
    </header>
    <div ref={list} className="log-list" tabIndex={0} onScroll={e => {
      const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
      atEnd.current = scrollHeight - scrollTop - clientHeight < 24;
    }}>
      {visible.map((l, i) => {
        const date = day(l.timestamp_ms), before = day(visible[i - 1]?.timestamp_ms ?? Date.now());
        return <Fragment key={l.id}>
          {date !== before && <h3>{date}</h3>}
          <div className={l.level}><time>{time(l.timestamp_ms)}</time><b>{levelName(l.level)}</b><span>{l.component}</span><p>{l.message}</p></div>
        </Fragment>;
      })}
      {!visible.length && <p className="muted">{t.empty}</p>}
    </div>
  </section>
  {asking && <Dialog label={t.clearTitle} onClose={() => setAsking(false)}><form onSubmit={e => { e.preventDefault(); setAsking(false); void run(onClear); }}>
    <h2>{t.clearTitle}</h2><p>{t.clearText}</p>
    <div className="dialog-actions">
      <button type="button" className="btn" onClick={() => setAsking(false)}>{t.cancel}</button>
      <button type="submit" className="btn btn-stop">{t.clear}</button>
    </div>
  </form></Dialog>}
  </>;
});
