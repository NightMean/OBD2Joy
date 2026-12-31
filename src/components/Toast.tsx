import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "../api";
import { toast as t } from "../locales/en/toast";
import "./toast.css";

export interface Notice {
  text: string;
  /** An error stays until the user closes it. */
  error?: boolean;
  /** The app has just saved a file. The user can open it. */
  file?: boolean;
}

interface Props {
  notice?: Notice;
  onChange: (notice?: Notice) => void;
}

/** A message over the page. It closes itself, but not while the user points at it. */
export function Toast({ notice, onChange }: Props) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!notice) setHeld(false);
    if (!notice || notice.error || held) return;
    // A long message needs more time to read.
    const timer = window.setTimeout(() => onChange(undefined), 5000 + 50 * notice.text.length);
    return () => window.clearTimeout(timer);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- Only a new message or the pointer starts the time again.
  }, [notice, held]);
  if (!notice) return null;

  const open = (folder: boolean) => api.openSavedFile(folder)
    .then(() => onChange(undefined), e => onChange({ text: String(e), error: true }));
  return <div className="toast-area">
    <div className={`toast${notice.error ? " err" : ""}`} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <span role={notice.error ? "alert" : "status"}>{notice.text}</span>
      {notice.file && <>
        <button type="button" className="btn btn-sm" onClick={() => open(false)}>{t.open}</button>
        <button type="button" className="btn btn-sm" onClick={() => open(true)}>{t.showInFolder}</button>
      </>}
      <button type="button" className="toast-close" aria-label={t.close} title={t.close} onClick={() => onChange(undefined)}><X size={17}/></button>
    </div>
  </div>;
}
