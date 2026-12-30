import { useEffect, useRef, useState } from "react";
import { pedalLimits, pedalRange, press, readable, STEERING_LIMITS, steeringLimits, type Calibration, type Range, type Sides } from "../calibration";
import { controlsOf, followsTravel, type Control } from "../controls";
import { calibration as t } from "../locales/en/calibration";
import { dashboard } from "../locales/en/dashboard";
import { LimitBar } from "./LimitBar";
import { Toggle } from "./Toggle";
import type { BindingPreset, TelemetrySnapshot, VehicleProfile } from "../types";

export type CalibrationTarget = "wheel" | "pedals";

interface Props {
  profile: VehicleProfile;
  /** Undefined without the car. The user can then only type the values. */
  signals: Record<string, number> | undefined;
  saved: Calibration | undefined;
  onSave: (calibration: Calibration | undefined) => void;
  onClose: () => void;
}

const without = (calibration: Calibration | undefined, ids: string[]): Calibration =>
  Object.fromEntries(Object.entries(calibration ?? {}).filter(([id]) => !ids.includes(id)));
const orNone = (calibration: Calibration) => Object.keys(calibration).length ? calibration : undefined;
/** Leaves room to drag a mark to a higher value. */
const withRoom = (highest: number, limit: number) => Math.min(limit, highest * 1.25);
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

type Side = keyof Sides;

/** Shows the farthest angle so far, because a driver cannot hold the wheel and click. A typed angle replaces it. */
function CalibrateWheel({ profile, layout, signals, saved, onSave, onClose }: Props & { layout: BindingPreset }) {
  const angle = signals?.steering_angle;
  const limitsOf = (calibration: Calibration | undefined) => steeringLimits(layout, profile.signals.steering_angle, calibration?.steering_angle);
  const [base, setBase] = useState(saved);
  const [split, setSplit] = useState(() => { const { left, right } = limitsOf(saved); return left !== right; });
  const [farthest, setFarthest] = useState<Partial<Sides>>({});
  const [typed, setTyped] = useState<Partial<Record<Side, string>>>({});
  // The bar must not become shorter when the wheel turns back.
  const [reach, setReach] = useState(0);
  // The wheel can be turned already. The angle counts only after the driver moves the wheel.
  const start = useRef<number>(undefined), moved = useRef(false);
  useEffect(() => {
    if (angle === undefined) return;
    start.current ??= angle;
    setReach(previous => Math.max(previous, Math.abs(angle)));
    const { min } = STEERING_LIMITS, turned = Math.round(Math.abs(angle));
    moved.current ||= Math.abs(angle - start.current) >= min;
    if (!moved.current || turned < min) return;
    const side: Side = angle < 0 ? "left" : "right";
    setFarthest(previous => turned > (previous[side] ?? 0) ? { ...previous, [side]: turned } : previous);
  }, [angle]);

  const { min, max } = STEERING_LIMITS, now = limitsOf(base);
  const seen = split ? farthest : { right: Math.max(farthest.left ?? 0, farthest.right ?? 0) || undefined };
  const current = split ? now : { left: 0, right: Math.max(now.left, now.right) };
  // One angle for both sides uses the field of the right side.
  const sides: Side[] = split ? ["left", "right"] : ["right"];
  const shown = (side: Side) => Math.round(seen[side] ?? current[side]);
  const limit = (side: Side) => typed[side] === undefined ? shown(side) : Number(typed[side]);
  const usable = sides.every(side => inside(limit(side), STEERING_LIMITS));
  const right = limit("right"), left = split ? limit("left") : right;
  const normal = limitsOf(undefined);
  const top = Math.max(reach, withRoom(Math.max(normal.left, normal.right, now.left, now.right, usable ? left : 0, usable ? right : 0), max));
  const setAngle = (side: Side, next: string | undefined) => setTyped(previous => ({ ...previous, [side]: next }));
  const changed = sides.some(side => typed[side] !== undefined || seen[side] !== undefined) || (!split && now.left !== now.right);
  // Angles that the user did not change keep their source, for example the default of the car.
  const result = changed ? { ...base, steering_angle: { min: -left, max: right } } : base;
  const restart = (next: Calibration | undefined) => {
    setBase(next);
    setTyped({});
    setFarthest({});
    start.current = angle;
    moved.current = false;
  };

  return <form className="calibrate right" role="dialog" aria-label={t.wheelTitle} onSubmit={e => {
    e.preventDefault();
    if (!usable) return;
    onSave(result);
    onClose();
  }}>
    <h2>{t.wheelTitle}</h2>
    <p>{signals ? t.wheelText : t.wheelTyped}</p>
    <div className="calibrate-angles">
      {sides.map(side => <div key={side}>
        {split && <span>{t[side]}</span>}
        <div className="calibrate-angle">
          <NumberField label={split ? t.sideAngle(t[side]) : t.angle} value={String(shown(side))} typed={typed[side]} invalid={!inside(limit(side), STEERING_LIMITS)}
            describedBy="calibrate-limits" onType={next => setAngle(side, next)}/>
          <span>°</span>
        </div>
      </div>)}
    </div>
    <LimitBar scale={{ min: -top, max: top }} origin={0} reading={angle} className="wheel" marks={usable ? [
      { label: t.sideAngle(t.left), at: -left, text: `${left}°`, limits: { min: -max, max: -min }, onMove: value => setAngle(split ? "left" : "right", String(Math.round(-value))) },
      { label: t.sideAngle(t.right), at: right, text: `${right}°`, limits: STEERING_LIMITS, onMove: value => setAngle("right", String(Math.round(value))) },
    ] : []}/>
    <p id="calibrate-limits" className={usable ? "muted" : "key-issue"}>{!usable ? t.enter(min, max, "°")
      : angle === undefined ? "" : `${Math.round(Math.min(1, Math.abs(angle) / (angle < 0 ? left : right)) * 100)}%, ${dashboard.degrees(angle)}`}</p>
    {/* Both sides start with the angle that is in the window now. */}
    <label className="calibrate-split">{t.split}<Toggle label={t.split} on={split} onChange={on => { restart(usable ? result : base); setSplit(on); }}/></label>
    <div className="calibrate-actions">
      <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
      <button type="button" className="btn" onClick={() => {
        const next = orNone(without(saved, ["steering_angle"])), { left, right } = limitsOf(next);
        restart(next);
        setSplit(left !== right);
      }}>{t.reset}</button>
      <button type="submit" className="btn btn-primary" disabled={!usable}>{t.save}</button>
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
      const value = signals?.[id];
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
    <p>{signals ? t.pedalsText : t.pedalsTyped}</p>
    {rows.map(({ pedal, signal, text, shown, full, limits, usable }) => {
      const value = signals?.[pedal.id], min = signal.range?.min ?? 0, unit = signal.range?.unit;
      const top = Math.max(seen[pedal.id]?.max ?? 0, withRoom(Math.max(signal.range?.max ?? 100, usable ? full : 0), limits.max));
      const setFull = (next: string | undefined) => setTyped(previous => ({ ...previous, [pedal.id]: next }));
      const hint = `calibrate-${pedal.id}`;
      return <div key={pedal.id} className="calibrate-pedal">
        <b>{pedal.name}</b>
        <span className="muted">{value === undefined ? "–" : press(signal, value)}</span>
        <label>{t.fullAt}
          <NumberField label={t.fullAtPedal(pedal.name)} value={String(shown)} typed={text} decimals invalid={!usable} describedBy={hint}
            onType={setFull}/>
          <span>{unit}</span>
        </label>
        <LimitBar scale={{ min, max: top }} origin={min} reading={value} className={`pedal-${pedal.id}`} marks={usable ? [
          { label: t.fullAtPedal(pedal.name), at: full, text: press(signal, full), limits, onMove: next => setFull(String(readable(next))) },
        ] : []}/>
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
  const open = !!target && !telemetry.live;
  // Output can start while the window is open.
  useEffect(() => { if (target && !open) onClose(); }, [target, open, onClose]);
  if (!open) return null;
  const props = { profile, signals: telemetry.connected ? telemetry.signals : undefined, saved, onSave, onClose };
  return target === "wheel" ? <CalibrateWheel {...props} layout={layout}/>
    : <CalibratePedals {...props} pedals={controlsOf(profile).filter(c => c.kind === "pedal" && followsTravel(profile, layout, c))}/>;
}
