import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { controls as t } from "../locales/en/controls";

interface Props {
  label: string;
  value: number;
  unit?: string;
  step: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** Applies a typed number when editing ends. A half-typed value could press a key in the game. */
export function Stepper({ label, value, unit = "", step, min, max, onChange }: Props) {
  const [draft, setDraft] = useState<string>();
  const set = (next: number) => {
    const valid = round(Math.max(min, Math.min(max, next)));
    if (valid !== round(value)) onChange(valid);
  };
  const commit = () => {
    if (draft === undefined) return;
    setDraft(undefined);
    const typed = parseFloat(draft.replace(",", "."));
    if (Number.isFinite(typed)) set(typed);
  };
  return <span className="stepper">
    <button type="button" aria-label={t.less(label)} disabled={round(value) <= min} onClick={() => set(value - step)}><Minus size={15}/></button>
    <input type="text" inputMode="decimal" aria-label={label} value={draft ?? `${round(value)}${unit}`}
      onFocus={e => { setDraft(String(round(value))); const field = e.target; requestAnimationFrame(() => field.select()); }}
      onChange={e => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setDraft(undefined); }}/>
    <button type="button" aria-label={t.more(label)} disabled={round(value) >= max} onClick={() => set(value + step)}><Plus size={15}/></button>
  </span>;
}
