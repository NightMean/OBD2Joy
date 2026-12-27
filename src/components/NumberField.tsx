import { useId, useState } from "react";

interface Props {
  label: string;
  value: number;
  step: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}

/** Applies a number when editing ends. A half-typed value could press a key in the game. */
export function NumberField({ label, value, step, min = -Infinity, max = Infinity, onChange }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft !== "" && +draft >= min && +draft <= max && +draft !== value) onChange(+draft);
  };
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <input
      id={id}
      type="number"
      step={step}
      min={Number.isFinite(min) ? min : undefined}
      max={Number.isFinite(max) ? max : undefined}
      value={draft ?? value}
      onChange={e => setDraft(e.target.value)}
      onKeyDown={e => { if (e.key === "Enter") commit(); }}
      onBlur={commit}
    />
  </div>;
}
