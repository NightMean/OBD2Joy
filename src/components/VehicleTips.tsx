import { useState } from "react";
import { vehicles } from "../locales/en/vehicles";
import type { VehicleTip } from "../types";

function Tip({ tip }: { tip: VehicleTip }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{tip.question}</summary>
    <p>{tip.answer}</p>
    {open && tip.jpeg && (failed ? <span className="muted">{vehicles.imageError}</span>
      : <img alt={tip.question} src={`data:image/jpeg;base64,${tip.jpeg}`} onError={() => setFailed(true)} />)}
  </details>;
}

export function VehicleTips({ tips }: { tips?: VehicleTip[] }) {
  if (!tips?.length) return null;
  return <div className="vehicle-tips">{tips.map((tip, index) => <Tip key={index} tip={tip}/>)}</div>;
}
