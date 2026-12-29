import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, Download, Trash2 } from "lucide-react";
import { api } from "../api";
import { Dialog } from "../components/Dialog";
import { logs as t } from "../locales/en/logs";
import type { AppLogEntry, LogLevel } from "../types";
import "./logs.css";

const LEVELS = ["all", "info", "warn", "error"] as const;
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
const levelName = (level: LogLevel | "all") => level === "all" ? t.all : t.levels[level];

export function LogsPage({ logs, onClear }: { logs: AppLogEntry[]; onClear: () => void }) {
  const [level, setLevel] = useState<LogLevel | "all">("all");
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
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

  const lines = () => visible.map(l => `[${time(l.timestamp_ms)}] [${l.level.toUpperCase()}] [${l.component}] ${l.message}`);
  const copy = async () => {
    await navigator.clipboard.writeText(lines().join("\n"));
    setCopied(true);
  };

  const save = async () => {
    setMessage(undefined);
    setSaving(true);
    try {
      const now = new Date(), two = (n: number) => String(n).padStart(2, "0");
      const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
      const { version, git_commit, os, arch } = await api.getBuildInfo();
      const head = `OBD2Joy ${version} (${git_commit}), ${os} ${arch}, ${day}`;
      const path = await api.exportLogs(t.fileName(day), [head, "", ...lines(), ""].join("\n"));
      if (path) setMessage({ text: t.saved(path) });
    } catch (e) {
      setMessage({ text: String(e), error: true });
    } finally {
      setSaving(false);
    }
  };

  return <>
  {message && <div role={message.error ? "alert" : "status"} className={`alert${message.error ? " err" : ""}`}><span>{message.text}</span></div>}
  <section className="card logs">
    <header>
      <div className="log-levels" role="group" aria-label={t.level}>
        {LEVELS.map(l => <button key={l} type="button" aria-pressed={level === l} onClick={() => { atEnd.current = true; setLevel(l); }}>{levelName(l)}</button>)}
      </div>
      <button type="button" className="btn" disabled={!visible.length} onClick={copy}>{copied ? <Check size={17}/> : <Copy size={17}/>}{copied ? t.copied : t.copy}</button>
      <button type="button" className="btn" disabled={!visible.length || saving} onClick={save}><Download size={17}/>{t.export}</button>
      <button type="button" className="btn" disabled={!logs.length} onClick={() => setAsking(true)}><Trash2 size={17}/>{t.clear}</button>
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
  </section>
  {asking && <Dialog label={t.clearTitle} onClose={() => setAsking(false)}><form onSubmit={e => { e.preventDefault(); setAsking(false); setMessage(undefined); onClear(); }}>
    <h2>{t.clearTitle}</h2><p>{t.clearText}</p>
    <div className="dialog-actions">
      <button type="button" className="btn" onClick={() => setAsking(false)}>{t.cancel}</button>
      <button type="submit" className="btn btn-stop">{t.clear}</button>
    </div>
  </form></Dialog>}
  </>;
}
