import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { frame as t } from "../locales/en/frame";

const hideNotice = "obd2joy.hideOutputNotice";

export function EnableOutput({ disabled, onEnable }: { disabled: boolean; onEnable: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    if (disabled) dialog.current?.close();
  }, [disabled]);

  return <>
    <button className="btn btn-primary" disabled={disabled} onClick={() => {
      if (localStorage.getItem(hideNotice) === "1") onEnable();
      else dialog.current?.showModal();
    }}>
      <Play size={17}/>
      <span className="wide-only">{t.enable}</span><span className="narrow-only">{t.enableShort}</span>
    </button>
    <dialog ref={dialog} className="output-notice" aria-labelledby="output-title" onClose={() => setRemember(false)}>
      <h2 id="output-title">{t.noticeTitle}</h2>
      <p>{t.notice}</p>
      <label className="row">
        <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)}/>
        {t.hideNotice}
      </label>
      <div className="row">
        <button className="btn" onClick={() => dialog.current?.close()}>{t.cancel}</button>
        <button className="btn btn-primary" disabled={disabled} onClick={() => {
          if (remember) localStorage.setItem(hideNotice, "1");
          dialog.current?.close();
          onEnable();
        }}>{t.accept}</button>
      </div>
    </dialog>
  </>;
}
