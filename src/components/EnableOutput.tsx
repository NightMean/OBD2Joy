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
      <h2 id="output-title">Enable game output?</h2>
      <p>Your vehicle’s controls will send input to this computer. Only use them while the vehicle is stationary and parked.</p>
      <label className="row">
        <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)}/>
        Don’t show again
      </label>
      <div className="row">
        <button className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="btn btn-primary" disabled={disabled} onClick={() => {
          if (remember) localStorage.setItem(hideNotice, "1");
          dialog.current?.close();
          onEnable();
        }}>Accept & enable</button>
      </div>
    </dialog>
  </>;
}
