import { useState } from "react";
import { discovery as t } from "../locales/en/discovery";
import type { VehicleProfile, VehicleTip } from "../types";
import { VehicleTips } from "./VehicleTips";

async function picture(file: File) {
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 8000000) throw Error(t.photoError);
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 720 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error(t.photoError);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL("image/jpeg", 0.78).split(",")[1];
    if (!jpeg || jpeg.length > 200000) throw Error(t.photoError);
    return jpeg;
  } finally { image.close(); }
}

interface Props {
  signals: VehicleProfile["signals"];
  tips: VehicleTip[];
  onChange: (tips: VehicleTip[]) => void;
}

export function TipEditor({ signals, tips, onChange }: Props) {
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  return <details className="vehicle-tips">
    <summary>{t.optionalTips} ({tips.length})</summary>
    {tips.map((tip, index) => <div key={index} className="row">
      <VehicleTips tips={[tip]} signal={tip.signal} />
      <button className="btn btn-sm" onClick={() => onChange(tips.filter(item => item !== tip))}>{t.remove}</button>
    </div>)}
    {tips.length < 12 && <form className="field" onSubmit={async e => {
      e.preventDefault();
      const form = e.currentTarget;
      const fields = new FormData(form);
      const file = fields.get("photo") as File;
      const question = String(fields.get("question")).trim();
      const answer = String(fields.get("answer")).trim();
      if (!question || !answer) return;
      setBusy(true); setError(false);
      try {
        const jpeg = file?.size ? await picture(file) : undefined;
        onChange([...tips, { question, answer, signal: String(fields.get("signal")) || undefined, jpeg }]);
        form.reset();
      } catch { setError(true); }
      finally { setBusy(false); }
    }}>
      <label>{t.about}<select name="signal">
        <option value="">{t.general}</option>
        {Object.entries(signals).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
      </select></label>
      <input type="text" name="question" aria-label={t.question} placeholder={t.question} required maxLength={160} />
      <input type="text" name="answer" aria-label={t.answer} placeholder={t.answer} required maxLength={1200} />
      <span className="muted">{t.photo}</span>
      <div className="row">
        <input type="file" name="photo" aria-label={t.photo} accept="image/jpeg,image/png" />
        <button className="btn btn-sm" type="submit" disabled={busy}>{t.addTip}</button>
      </div>
      {error && <span role="alert">{t.photoError}</span>}
    </form>}
  </details>;
}
