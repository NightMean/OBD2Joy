interface Props {
  label: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}

export function Toggle({ label, on, disabled, onChange }: Props) {
  return <button type="button" role="switch" className="switch" aria-label={label} title={label} aria-checked={on} disabled={disabled}
    onClick={() => onChange(!on)}><i/></button>;
}
