import { useState } from "react";
import { vehicles } from "../locales/en/vehicles";
import type { VehicleTip } from "../types";

export function TipPicture({ tip }: { tip: VehicleTip }) {
  const [failed, setFailed] = useState(false);
  if (!tip.jpeg) return null;
  return failed ? <span className="muted">{vehicles.imageError}</span>
    : <img alt={tip.question} src={`data:image/jpeg;base64,${tip.jpeg}`} onError={() => setFailed(true)} />;
}

function Tip({ tip }: { tip: VehicleTip }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{tip.question}</summary>
    <p>{tip.answer}</p>
    {open && <TipPicture tip={tip}/>}
  </details>;
}

export function VehicleTips({ tips }: { tips?: VehicleTip[] }) {
  if (!tips?.length) return null;
  return <div className="vehicle-tips">{tips.map((tip, index) => <Tip key={index} tip={tip}/>)}</div>;
}
