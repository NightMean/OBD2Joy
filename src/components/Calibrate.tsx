import { useEffect, useRef, useState } from "react";
import { pedalLimits, pedalRange, readable, STEERING_LIMITS, steeringLimit, travel, type Calibration, type Range } from "../calibration";
import { controlsOf, followsTravel, type Control } from "../controls";
import { calibration as t } from "../locales/en/calibration";
import type { BindingPreset, TelemetrySnapshot, VehicleProfile } from "../types";

export type CalibrationTarget = "wheel" | "pedals";

interface Props {
  profile: VehicleProfile;
  signals: Record<string, number>;
  saved: Calibration | undefined;
  onSave: (calibration: Calibration | undefined) => void;
  onClose: () => void;
}

const without = (calibration: Calibration | undefined, ids: string[]): Calibration =>
  Object.fromEntries(Object.entries(calibration ?? {}).filter(([id]) => !ids.includes(id)));
const orNone = (calibration: Calibration) => Object.keys(calibration).length ? calibration : undefined;
const inside = (value: number, limits: Range) => value >= limits.min && value <= limits.max;

interface FieldProps {
  label: string;
  value: string;
  typed: string | undefined;
  onType: (typed: string | undefined) => void;
  decimals?: boolean;
  invalid: boolean;
  describedBy: string;
}

/** A number that follows the readings until the user types one. */
function NumberField({ label, value, typed, onType, decimals, invalid, describedBy }: FieldProps) {
  const before = useRef<string>(undefined), edited = useRef(false);
  return <input type="text" inputMode={decimals ? "decimal" : "numeric"} maxLength={5} aria-label={label} aria-describedby={describedBy} aria-invalid={invalid}
    value={typed ?? value}
    // The number must not change while the user edits it.
    onFocus={e => { before.current = typed; edited.current = false; onType(typed ?? value); const field = e.target; requestAnimationFrame(() => field.select()); }}
    onChange={e => { edited.current = true; onType(decimals ? e.target.value.replace(",", ".").replace(/[^\d.]/g, "") : e.target.value.replace(/\D/g, "")); }}
    onBlur={() => { if (!edited.current) onType(before.current); else if (!typed) onType(undefined); }}/>;
}

/** Shows the farthest angle so far, because a driver cannot hold the wheel and click. A typed angle replaces it. */
function CalibrateWheel({ profile, layout, signals, saved, onSave, onClose }: Props & { layout: BindingPreset }) {
  const angle = signals.steering_angle;
  const [base, setBase] = useState(saved);
  const [farthest, setFarthest] = useState<number>();
  const [typed, setTyped] = useState<string>();
  // The wheel can be turned already. The angle counts only after the driver moves the wheel.
  const start = useRef<number>(undefined);
  useEffect(() => {
    if (angle === undefined) return;
    start.current ??= angle;
    const moved = Math.abs(angle - start.current) >= STEERING_LIMITS.min;
    setFarthest(previous => previous === undefined && !moved ? undefined : Math.max(previous ?? 0, Math.round(Math.abs(angle))));
  }, [angle]);

  const { min, max } = STEERING_LIMITS;
  const current = Math.round(steeringLimit(layout, profile.signals.steering_angle, base?.steering_angle));
  const limit = typed === undefined ? farthest ?? current : Number(typed);
  const usable = inside(limit, STEERING_LIMITS);
  return <form className="calibrate right" role="dialog" aria-label={t.wheelTitle} onSubmit={e => {
    e.preventDefault();
    if (!usable) return;
    // An angle that the user did not change keeps its source, for example the default of the car.
    onSave(typed === undefined && farthest === undefined ? base : { ...base, steering_angle: { min: -limit, max: limit } });
    onClose();
  }}>
    <h2>{t.wheelTitle}</h2>
    <p>{t.wheelText}</p>
    <div className="calibrate-angle">
      <NumberField label={t.angle} value={String(farthest ?? current)} typed={typed} onType={setTyped} invalid={!usable} describedBy="calibrate-limits"/>
      <span>°</span>
    </div>
    <p id="calibrate-limits" className={usable ? "muted" : "key-issue"}>{t.limits(min, max)}</p>
    <div className="calibrate-actions">
      <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
      <button type="button" className="btn" onClick={() => {
        setBase(orNone(without(saved, ["steering_angle"])));
        setTyped(undefined);
        setFarthest(undefined);
        start.current = angle;
      }}>{t.reset}</button>
      <button type="submit" className="btn btn-primary" disabled={!usable}>{t.useAngle}</button>
    </div>
  </form>;
}

/** Shows the hardest press of each pedal while it is open. A typed value replaces it. */
function CalibratePedals({ profile, signals, saved, pedals, onSave, onClose }: Props & { pedals: Control[] }) {
  const [base, setBase] = useState(saved);
  const [seen, setSeen] = useState<Record<string, Range>>({});
  const [typed, setTyped] = useState<Record<string, string | undefined>>({});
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

  const rows = pedals.map(pedal => {
    const signal = profile.signals[pedal.id], text = typed[pedal.id];
    const pressed = pedalRange(signal, seen[pedal.id]), current = pressed ?? base?.[pedal.id];
    const shown = readable(current?.max ?? signal.range?.max ?? 100);
    const full = text === undefined ? shown : Number(text);
    const limits = pedalLimits(signal);
    return {
      pedal, signal, text, shown, full, limits,
      usable: text === undefined || full === shown || inside(full, limits),
      // A pedal that the user did not change keeps its range.
      range: text !== undefined ? { min: current?.min ?? signal.range?.min ?? 0, max: full } : pressed,
    };
  });
  const usable = rows.every(row => row.usable);

  return <form className="calibrate left" role="dialog" aria-label={t.pedalsTitle} onSubmit={e => {
    e.preventDefault();
    if (!usable) return;
    onSave(orNone({ ...base, ...Object.fromEntries(rows.flatMap(({ pedal, range }) => range ? [[pedal.id, range]] : [])) }));
    onClose();
  }}>
    <h2>{t.pedalsTitle}</h2>
    <p>{t.pedalsText}</p>
    {rows.map(({ pedal, signal, text, shown, full, limits, usable, range }) => {
      const value = signals[pedal.id], min = signal.range?.min ?? 0, unit = signal.range?.unit;
      const used = range ?? base?.[pedal.id];
      const top = Math.max(signal.range?.max ?? 100, seen[pedal.id]?.max ?? 0, usable ? full : 0);
      const place = (reading: number) => `${Math.max(0, Math.min(1, (reading - min) / (top - min))) * 100}%`;
      const hint = `calibrate-${pedal.id}`;
      return <div key={pedal.id} className="calibrate-pedal">
        <b>{pedal.name}</b>
        <span className="muted">{value === undefined || !usable ? "–" : `${Math.round(travel(signal, value, used) * 100)}%`}</span>
        <label>{t.fullAt}
          <NumberField label={t.fullAtPedal(pedal.name)} value={String(shown)} typed={text} decimals invalid={!usable} describedBy={hint}
            onType={next => setTyped(previous => ({ ...previous, [pedal.id]: next }))}/>
          <span>{unit}</span>
        </label>
        <div className="calibrate-bar"><i className={`pedal-${pedal.id}`} style={{ width: value === undefined ? 0 : place(value) }}/>
          {usable && <u style={{ left: place(full) }}/>}</div>
        <p id={hint} className="key-issue">{!usable && t.enter(limits.min, limits.max, unit)}</p>
      </div>;
    })}
    <div className="calibrate-actions">
      <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
      <button type="button" className="btn" onClick={() => {
        setBase(orNone(without(saved, pedals.map(p => p.id))));
        setTyped({});
        setSeen({});
      }}>{t.reset}</button>
      <button type="submit" className="btn btn-primary" disabled={!usable}>{t.save}</button>
    </div>
  </form>;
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
  return target === "wheel" ? <CalibrateWheel {...props} layout={layout}/>
    : <CalibratePedals {...props} pedals={controlsOf(profile).filter(c => c.kind === "pedal" && followsTravel(profile, layout, c))}/>;
}
