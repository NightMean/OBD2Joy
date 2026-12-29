import { useEffect, useState } from "react";
import { NumberField } from "./NumberField";
import { pedalRange, steeringLimit, type Calibration, type Range } from "../calibration";
import { calibration as t } from "../locales/en/calibration";
import type { BindingPreset, VehicleProfile } from "../types";

const LIMITS = { min: 20, max: 1080 };

interface Props {
  profile: VehicleProfile;
  preset: BindingPreset | undefined;
  signals: Record<string, number>;
  pedals: { key: string; label: string }[];
  saved: Calibration | undefined;
  onSave: (calibration: Calibration | undefined) => void;
  onClose: () => void;
}

/** Records the lowest and highest reading of each pedal while it is open. */
export function CalibrationPanel({ profile, preset, signals, pedals, saved, onSave, onClose }: Props) {
  const [seen, setSeen] = useState<Calibration>({});
  const [limit, setLimit] = useState<number>();
  const steering = profile.signals.steering_angle;
  const hasSteering = steering?.enabled && steering.kind === "analog";
  const angle = signals.steering_angle;
  const measured = pedals.filter(p => profile.signals[p.key]?.enabled);

  useEffect(() => setSeen(prev => {
    const next = { ...prev };
    for (const [key, value] of Object.entries(signals)) {
      const range: Range = next[key] ?? { min: value, max: value };
      next[key] = { min: Math.min(range.min, value), max: Math.max(range.max, value) };
    }
    return next;
  }), [signals]);

  const changes: Calibration = {};
  if (limit !== undefined) changes.steering_angle = { min: -limit, max: limit };
  const held = new Set<string>();
  for (const { key } of measured) {
    const range = pedalRange(profile.signals[key], seen[key], signals[key]);
    if (range === "held") held.add(key);
    else if (range) changes[key] = range;
  }
  const usesKeys = preset?.bindings.some(b => b.enabled && b.target.type === "keyboard_key" &&
    (b.signal === "steering_angle" || measured.some(p => p.key === b.signal)));

  return <section className="card calibration" aria-label={t.title}>
    <h2>{t.title}</h2>
    {hasSteering && <div>
      <div className="row">
        <NumberField label={t.steering(steering.range?.unit === "deg" ? "°" : steering.range?.unit ?? "°")} step={5} {...LIMITS}
          value={limit ?? steeringLimit(preset, steering, saved?.steering_angle)} onChange={setLimit}/>
        <button type="button" className="btn btn-sm"
          disabled={angle === undefined || Math.abs(angle) < LIMITS.min || Math.abs(angle) > LIMITS.max}
          onClick={() => setLimit(Math.round(Math.abs(angle)))}>{t.useAngle}</button>
      </div>
      <p className="muted">{t.steeringHint}</p>
    </div>}
    {measured.length > 0 && <div>
      <p>{t.pedals}</p>
      <dl>
        {measured.map(({ key, label }) => <div key={key}>
          <dt>{label}</dt>
          <dd className={changes[key] ? "responded" : "muted"}>
            {changes[key] ? t.range(seen[key].min, seen[key].max, profile.signals[key].range?.unit ?? "") : held.has(key) ? t.release : t.waiting}
          </dd>
        </div>)}
      </dl>
    </div>}
    {usesKeys && <p className="muted">{t.keys}</p>}
    <div className="row">
      <button type="button" className="btn btn-sm btn-primary" disabled={!Object.keys(changes).length}
        onClick={() => { onSave({ ...saved, ...changes }); onClose(); }}>{t.save}</button>
      <button type="button" className="btn btn-sm" onClick={onClose}>{t.cancel}</button>
      {saved && <button type="button" className="btn btn-sm" onClick={() => { onSave(undefined); onClose(); }}>{t.reset}</button>}
    </div>
  </section>;
}
