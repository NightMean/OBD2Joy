import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { pedalRange, STEERING_LIMITS, travel, type Calibration, type Range } from "../calibration";
import { calibrationTargets, type Control } from "../controls";
import { calibration as t } from "../locales/en/calibration";
import { dashboard } from "../locales/en/dashboard";
import type { BindingPreset, TelemetrySnapshot, VehicleProfile } from "../types";

export type CalibrationTarget = "wheel" | "pedals";

interface Props {
  profile: VehicleProfile;
  signals: Record<string, number>;
  saved: Calibration | undefined;
  onSave: (calibration: Calibration | undefined) => void;
  onClose: () => void;
}

function save(saved: Calibration | undefined, changes: Calibration, removed: string[] = []) {
  const next = { ...saved, ...changes };
  for (const id of removed) delete next[id];
  return Object.keys(next).length ? next : undefined;
}

function CalibrateWheel({ signals, saved, onSave, onClose }: Props) {
  const angle = signals.steering_angle;
  const limit = angle === undefined ? 0 : Math.round(Math.abs(angle));
  const usable = limit >= STEERING_LIMITS.min && limit <= STEERING_LIMITS.max;
  return <section className="calibrate right" role="dialog" aria-label={t.wheelTitle}>
    <h2>{t.wheelTitle}</h2>
    <p>{t.wheelText}</p>
    <div className="calibrate-angle">{angle === undefined ? "–" : dashboard.degrees(angle)}</div>
    <div className="calibrate-actions">
      <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
      {saved?.steering_angle && <button type="button" className="btn" onClick={() => { onSave(save(saved, {}, ["steering_angle"])); onClose(); }}>{t.reset}</button>}
      <button type="button" className="btn btn-primary" disabled={!usable} title={usable ? undefined : t.tooSmall(STEERING_LIMITS.min)}
        onClick={() => { onSave(save(saved, { steering_angle: { min: -limit, max: limit } })); onClose(); }}>{t.useAngle}</button>
    </div>
  </section>;
}

/** Records the lowest and highest reading of each pedal while it is open. */
function CalibratePedals({ profile, signals, saved, pedals, onSave, onClose }: Props & { pedals: Control[] }) {
  const [seen, setSeen] = useState<Record<string, Range>>({});
  // A range counts from the first full press. It grows if the driver presses harder later.
  const [ranges, setRanges] = useState<Calibration>({});
  const ids = pedals.map(p => p.id).join();

  useEffect(() => setSeen(previous => {
    const next = { ...previous };
    for (const id of ids.split(",")) {
      const value = signals[id];
      if (value === undefined) continue;
      const range = next[id] ?? { min: value, max: value };
      next[id] = { min: Math.min(range.min, value), max: Math.max(range.max, value) };
    }
    return next;
  }), [signals, ids]);
  useEffect(() => {
    for (const id of ids.split(",")) {
      const range = pedalRange(profile.signals[id], seen[id], signals[id]);
      if (range && range !== "held") setRanges(previous =>
        previous[id]?.min === range.min && previous[id].max === range.max ? previous : { ...previous, [id]: range });
    }
  }, [profile, signals, seen, ids]);

  const next = pedals.find(p => !ranges[p.id]);
  return <section className="calibrate left" role="dialog" aria-label={t.pedalsTitle}>
    <h2>{t.pedalsTitle}</h2>
    <p>{t.pedalsText}</p>
    {pedals.map((pedal, i) => {
      const signal = profile.signals[pedal.id], value = signals[pedal.id], done = !!ranges[pedal.id];
      const held = pedalRange(signal, seen[pedal.id], value) === "held";
      return <div key={pedal.id} className={`calibrate-step${done ? " done" : pedal === next ? " now" : ""}`}>
        <span className="number">{done ? <Check size={17}/> : i + 1}</span>
        <b>{pedal.name}</b>
        <span className="muted">{done ? t.done : held ? t.release : ""}</span>
        <div className="calibrate-bar"><i className={`pedal-${pedal.id}`} style={{ width: `${value === undefined ? 0 : travel(signal, value, undefined) * 100}%` }}/></div>
      </div>;
    })}
    <div className="calibrate-actions">
      <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
      {pedals.some(p => saved?.[p.id]) && <button type="button" className="btn" onClick={() => { onSave(save(saved, {}, pedals.map(p => p.id))); onClose(); }}>{t.reset}</button>}
      <button type="button" className="btn btn-primary" disabled={!Object.keys(ranges).length}
        onClick={() => { onSave(save(saved, ranges)); onClose(); }}>{t.save}</button>
    </div>
  </section>;
}

interface WindowProps {
  target: CalibrationTarget | undefined;
  profile: VehicleProfile;
  layout: BindingPreset;
  telemetry: TelemetrySnapshot;
  saved: Calibration | undefined;
  onSave: (calibration: Calibration | undefined) => void;
  onClose: () => void;
}

export function CalibrationWindow({ target, profile, layout, telemetry, saved, onSave, onClose }: WindowProps) {
  const open = !!target && telemetry.connected && !telemetry.live;
  // Output can start, or the car can disconnect, while the window is open.
  useEffect(() => { if (target && !open) onClose(); }, [target, open, onClose]);
  if (!open) return null;
  const props = { profile, signals: telemetry.signals, saved, onSave, onClose };
  return target === "wheel" ? <CalibrateWheel {...props}/>
    : <CalibratePedals {...props} pedals={calibrationTargets(profile, layout).pedals}/>;
}
