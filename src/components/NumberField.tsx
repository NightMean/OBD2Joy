import { useId, useState } from "react";

interface Props {
  label: string;
  value: number;
  step: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}

/** Keeps unfinished text such as "-" or an empty field out of the saved value. */
export function NumberField({ label, value, step, min = -Infinity, max = Infinity, onChange }: Props) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <input
      id={id}
      type="number"
      step={step}
      min={Number.isFinite(min) ? min : undefined}
      max={Number.isFinite(max) ? max : undefined}
      value={draft ?? value}
      onChange={e => {
        const text = e.target.value;
        setDraft(text);
        if (text !== "" && +text >= min && +text <= max) onChange(+text);
      }}
      onBlur={() => setDraft(null)}
    />
  </div>;
}
