import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import { Check, Copy, Download, Trash2 } from "lucide-react";
import { api } from "../api";
import { Dialog } from "../components/Dialog";
import { Highlight } from "../components/Highlight";
import { Toast, type Notice } from "../components/Toast";
import { Toggle } from "../components/Toggle";
import { logs as t } from "../locales/en/logs";
import { newest } from "../logs";
import { fold } from "../search";
import type { AppLogEntry, LogLevel } from "../types";
import "./logs.css";

/** The page shows this many entries. A search and an export use all entries that the app keeps. */
export const SHOWN_LOGS = 300;
const LEVELS = ["all", "info", "warn", "error", "verbose"] as const;
const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const two = (n: number, width = 2) => String(n).padStart(width, "0");
const isoDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const time = (ms: number) => {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};
/** The date and time for a file, with milliseconds, because an adapter can answer in a few of them. */
const stamp = (ms: number) => `${isoDay(new Date(ms))} ${time(ms)}.${two(new Date(ms).getMilliseconds(), 3)}`;
const levelName = (level: LogLevel | "all") => level === "all" ? t.all : t.levels[level];

/** The selected text in the list, if there is any. */
function selectionIn(list: HTMLElement) {
  const selection = window.getSelection();
  return selection && !selection.isCollapsed && selection.rangeCount && list.contains(selection.anchorNode) ? selection.getRangeAt(0) : undefined;
}

/** Each entry becomes one line. The browser would put each column on its own line. */
function copySelection(e: ClipboardEvent<HTMLDivElement>) {
  const range = selectionIn(e.currentTarget);
  if (!range) return;
  const lines = [...range.cloneContents().children].filter(row => row.matches("div, h3"));
  // Without whole rows, the selection is in one entry. Its columns or its text are the parts.
  const text = lines.length
    ? lines.map(row => row.matches("h3") ? row.textContent : [...row.children].map(cell => cell.textContent).filter(Boolean).join(" ")).filter(Boolean).join("\n")
    : [...range.cloneContents().childNodes].map(part => part.textContent).join(range.commonAncestorContainer instanceof HTMLDivElement ? " " : "");
  e.preventDefault();
  e.clipboardData.setData("text/plain", text.trim());
}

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
  const [message, setMessage] = useState<Notice>();
  const [query, setQuery] = useState("");
  const [kept, setKept] = useState<AppLogEntry[]>();
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const words = useMemo(() => fold(query).split(/\s+/).filter(Boolean), [query]);
  const searching = words.length > 0;
  /** Each word must be in the entry, in any column that the page shows. */
  const filtered = useCallback((entries: AppLogEntry[]) => entries.filter(l => {
    if (level !== "all" && l.level !== level) return false;
    if (!words.length) return true;
    const text = fold(`${time(l.timestamp_ms)} ${levelName(l.level)} ${l.component} ${l.message}`);
    return words.every(word => text.includes(word));
  }), [level, words]);
  const found = useMemo(() => filtered(searching && kept ? kept : logs), [filtered, searching, logs, kept]);
  const visible = searching ? found.slice(-SHOWN_LOGS) : found;
  const newestId = visible[visible.length - 1]?.id, loaded = kept !== undefined;

  // A search needs the older entries too. New entries follow while it is open.
  useEffect(() => {
    if (!searching) return setKept(undefined);
    let current = true;
    api.getLogs().then(all => { if (current) setKept(all); }, e => { if (current) setMessage({ text: String(e), error: true }); });
    return () => { current = false; };
  }, [searching]);
  useEffect(() => setKept(all => {
    if (!all || !logs.length) return all && [];
    const last = all[all.length - 1]?.id ?? 0, added = logs.filter(l => l.id > last);
    return added.length ? newest([...all, ...added], 500, 5000) : all;
  }), [logs, loaded]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      search.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // New entries stay in view until the user scrolls back or selects text.
  useLayoutEffect(() => {
    if (atEnd.current && list.current && !selectionIn(list.current)) list.current.scrollTop = list.current.scrollHeight;
  }, [visible.length, newestId]);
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
  const lines = async () => filtered(await api.getLogs()).map(l => `[${stamp(l.timestamp_ms)}] [${l.level.toUpperCase()}] [${l.component}] ${l.message}`);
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
      const filter = [level !== "all" && levelName(level), searching && `"${query.trim()}"`].filter(Boolean).join(", ");
      const path = await api.exportLogs(t.fileName(day), [head, ...(filter ? [t.onlyFiltered(filter)] : []), "", ...await lines(), ""].join("\n"));
      if (path) setMessage({ text: t.saved(path), file: true });
    } finally {
      setSaving(false);
    }
  });

  return <>
  <Toast notice={message} onChange={setMessage}/>
  <section className="card logs">
    <header>
      <div className="log-levels" role="group" aria-label={t.level}>
        {LEVELS.map(l => <button key={l} type="button" aria-pressed={level === l} onClick={() => { atEnd.current = true; setLevel(l); }}>{levelName(l)}</button>)}
      </div>
      <input ref={search} type="search" placeholder={t.search} aria-label={t.search} value={query} onChange={e => { atEnd.current = true; setQuery(e.target.value); }}/>
      <span role="status" className="log-count">{searching && t.found(visible.length, found.length)}</span>
      <label className="log-verbose">{t.verboseLogging}<Toggle label={t.verboseLogging} on={verbose} onChange={onVerbose}/></label>
      <div className="log-actions">
        <button type="button" className="btn" disabled={!visible.length} onClick={copy}>{copied ? <Check size={17}/> : <Copy size={17}/>}{copied ? t.copied : t.copy}</button>
        <button type="button" className="btn" disabled={!visible.length || saving} onClick={save}><Download size={17}/>{t.export}</button>
        <button type="button" className="btn" disabled={!logs.length} onClick={() => setAsking(true)}><Trash2 size={17}/>{t.clear}</button>
      </div>
    </header>
    <div ref={list} className="log-list" tabIndex={0} onCopy={copySelection} onScroll={e => {
      const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
      atEnd.current = scrollHeight - scrollTop - clientHeight < 24;
    }}>
      {visible.map((l, i) => {
        const date = day(l.timestamp_ms), before = day(visible[i - 1]?.timestamp_ms ?? Date.now());
        return <Fragment key={l.id}>
          {date !== before && <h3>{date}</h3>}
          <div className={l.level}><time><Highlight text={time(l.timestamp_ms)} words={words}/></time><b><Highlight text={levelName(l.level)} words={words}/></b>
            <span><Highlight text={l.component} words={words}/></span><p><Highlight text={l.message} words={words}/></p></div>
        </Fragment>;
      })}
      {!visible.length && <p className="muted">{searching ? t.noMatch : level === "all" ? t.empty : t.emptyLevel[level]}</p>}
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
