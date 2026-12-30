import type { MouseEvent, ReactNode } from "react";
import { Pencil } from "lucide-react";
import { effectiveDeadzone, effectiveThreshold, bindingAvailable } from "../bindings";
import { calibrated, fullPress, steeringLimits, type Calibration } from "../calibration";
import { currentPosition, isAxisRule, isSent, isSideTrigger, partsOf, rulesFor, sharedWith, type Control, type Part } from "../controls";
import { targetLabel } from "../keyLabels";
import { calibration as calibrationText } from "../locales/en/calibration";
import { dashboard } from "../locales/en/dashboard";
import { controls as t } from "../locales/en/controls";
import { span } from "../response";
import type { BindingPreset, BindingRule, TelemetrySnapshot, VehicleProfile } from "../types";
import { KeyCap } from "./KeyCap";
import { ResponseGraph } from "./ResponseGraph";
import { Stepper } from "./Stepper";
import { Toggle } from "./Toggle";
import { VehicleTips } from "./VehicleTips";

interface Props {
  control: Control;
  controls: Control[];
  profile: VehicleProfile;
  layout: BindingPreset;
  telemetry: TelemetrySnapshot;
  calibration: Calibration | undefined;
  openKey: string | undefined;
  onKey: (part: Part, index: number, anchor: HTMLElement) => void;
  onChange: (layout: BindingPreset) => void;
  onCalibrate: () => void;
}

function Row({ name, hint, children }: { name: string; hint?: string; children: ReactNode }) {
  return <div className="setting-row"><div><b>{name}</b>{hint && <span>{hint}</span>}</div><div>{children}</div></div>;
}

const unitOf = (unit: string | undefined) => !unit ? "" : unit === "deg" ? "°" : unit === "%" ? "%" : ` ${unit}`;

export function ControlEditor({ control, controls, profile, layout, telemetry, calibration, openKey, onKey, onChange, onCalibrate }: Props) {
  const signal = profile.signals[control.signals[0]];
  const parts = partsOf(profile, control, layout);
  const rules = layout.bindings.filter(r => control.signals.includes(r.signal) && bindingAvailable(profile, r));
  const steering = control.kind === "steering", analog = signal.kind === "analog";
  const used = rules.some(r => r.enabled);

  const patch = (targets: BindingRule[], change: (rule: BindingRule) => Partial<BindingRule>) =>
    onChange({ ...layout, bindings: layout.bindings.map(r => targets.includes(r) ? { ...r, ...change(r) } : r) });
  const cap = (part: Part, index: number, rule?: BindingRule) => {
    const shared = rule ? sharedWith(profile, controls, layout, rule) : [];
    return <KeyCap key={`${part.key} ${index}`} rule={rule} name={index ? t.secondKey(part.label) : part.label}
      open={openKey === `${part.key} ${index}`} sent={!!rule && isSent(profile, telemetry, rule)}
      shared={shared.length ? t.alsoUsedBy(shared) : undefined}
      onClick={(e: MouseEvent<HTMLButtonElement>) => onKey(part, index, e.currentTarget)}/>;
  };
  /** Steering has one key for each side. Other controls can send two. */
  const caps = (part: Part) => {
    const own = rulesFor(layout, part);
    if (!own.length) return cap(part, 0);
    return <>{own.map((rule, i) => cap(part, i, rule))}{own.length < 2 && !steering && cap(part, 1)}</>;
  };
  const shared = [...new Set(rules.flatMap(rule => sharedWith(profile, controls, layout, rule)))];

  const heading = <header>
    <h2>{control.name}</h2>
    {rules.length > 0 && <Toggle label={t.use} on={used} onChange={enabled => patch(rules, () => ({ enabled }))}/>}
  </header>;
  const notes = <>
    {shared.length > 0 && <p className="key-issue">{t.alsoUsedBy(shared)}</p>}
    <VehicleTips key={profile.id + control.id} tips={profile.meta.tips?.filter(tip => !!tip.signal && control.signals.includes(tip.signal))}/>
  </>;

  if (!analog) {
    const off = signal.kind === "digital" && rules.some(r => r.invert);
    const change = signal.kind === "digital" && rules.some(r => r.mode === "on_change");
    const hint = signal.kind === "selector" ? t.holdPosition : signal.kind === "rotary" ? t.eachStep : change ? t.pressChange : off ? t.holdOff : t.holdOn;
    const now = signal.kind === "selector" ? currentPosition(profile, telemetry, control.id)?.id : undefined;
    return <section className="card control-editor">
      {heading}
      {parts.length === 1 ? <Row name={t.sends} hint={hint}>{caps(parts[0])}</Row> : <>
        <ul className="part-list">{parts.map(part => <li key={part.key} className={part.position && part.position === now ? "now" : undefined}>
          <span>{part.label}</span><div>{rulesFor(layout, part).map((rule, i) => cap(part, i, rule))}{!rulesFor(layout, part).length && cap(part, 0)}</div>
        </li>)}</ul>
        <p className="muted">{hint}</p>
      </>}
      {signal.kind === "digital" && rules.length > 0 &&
        <Row name={t.onChange}><Toggle label={t.onChange} on={change} onChange={on => patch(rules, () => ({ mode: on ? "on_change" : "digital_hold" }))}/></Row>}
      {signal.kind === "digital" && rules.length > 0 && !change &&
        <Row name={t.whenOff}><Toggle label={t.whenOff} on={off} onChange={invert => patch(rules, () => ({ invert }))}/></Row>}
      {notes}
    </section>;
  }

  // The engine gets the calibrated ranges, so the graph and the limits use them too.
  const ranged = calibrated(layout, calibration).bindings;
  const inUse = (rule: BindingRule) => ranged[layout.bindings.indexOf(rule)];
  // The two triggers of the steering share their settings.
  const axes = rules.filter(isAxisRule), axis = axes.at(0), keys = rules.filter(r => !isAxisRule(r));
  const saved = calibration?.[control.id];
  const range = axis ? inUse(axis) : { min_override: saved?.min, max_override: saved?.max };
  const base = span(range, signal), limits = steering && steeringLimits(layout, signal, saved);
  const unit = unitOf(signal.range?.unit), length = Math.min(base.full, span(range, signal, -1).full) - base.rest;
  const curve = axis?.curve ?? 1;
  // The keys for both sides of the steering use the same angle.
  const groups = base.centered ? (keys.length ? [keys] : []) : keys.map(rule => [rule]);
  const reading = telemetry.connected ? telemetry.signals[control.id] : undefined;
  /** The value opens the calibration window. */
  const editable = (value: string) => <button type="button" className="btn btn-sm" aria-label={`${calibrationText.open}: ${value}`} title={calibrationText.open}
    disabled={telemetry.live} onClick={onCalibrate}>{value}<Pencil size={15}/></button>;
  const whyNot = telemetry.live ? calibrationText.stopFirst : undefined;

  return <section className="card control-editor">
    {heading}
    {parts.length > 1 ? parts.map(part => <Row key={part.key} name={part.label}>{caps(part)}</Row>) : <Row name={t.sends}>{caps(parts[0])}</Row>}
    {axis && <>
      {limits
        ? <Row name={t.fullSteering} hint={whyNot}>{editable(dashboard.sides(limits.left, limits.right))}</Row>
        : control.kind === "pedal" && <Row name={t.fullPress} hint={whyNot}>{editable(fullPress(signal, saved))}</Row>}
      <Row name={t.deadzone} hint={t.deadzoneHint}>
        <Stepper label={t.deadzone} unit={unit} step={0.5} min={0} max={Math.round(length / 2)} value={effectiveDeadzone(axis, signal)}
          onChange={deadzone => patch(axes, () => ({ deadzone }))}/>
      </Row>
      <Row name={t.response} hint={curve > 1 ? t.softer : curve < 1 ? t.stronger : t.even}>
        <Stepper label={t.response} step={0.1} min={0.2} max={4} value={curve} onChange={value => patch(axes, () => ({ curve: value }))}/>
      </Row>
      {!(base.centered && axes.some(isSideTrigger)) &&
        <Row name={t.reverse}><Toggle label={t.reverse} on={axis.invert} onChange={invert => patch(axes, () => ({ invert }))}/></Row>}
    </>}
    {groups.map(group => {
      const [rule] = group, low = rule.mode === "threshold_low" && !base.centered;
      const point = Math.abs(effectiveThreshold(rule)), gap = Math.abs(rule.hysteresis ?? 0);
      const prefix = groups.length > 1 ? `${targetLabel(rule.target)}: ` : "";
      const signed = (value: number, r: BindingRule) => base.centered && r.mode === "threshold_low" ? -value : value;
      return <div key={rule.id}>
        <Row name={prefix + (low ? t.pressedBelow : t.pressedFrom)}>
          <Stepper label={t.pressedFrom} unit={unit} step={1} min={Math.ceil(base.rest) + 1} max={Math.floor(base.full)} value={point}
            onChange={value => patch(group, r => ({ threshold: signed(value, r) }))}/>
        </Row>
        <Row name={prefix + (low ? t.releasedAbove : t.releasedBelow)} hint={t.releasedHint}>
          <Stepper label={t.releasedBelow} unit={unit} step={1} min={low ? point : Math.max(0, base.rest)} max={low ? base.full : point}
            value={low ? point + gap : point - gap} onChange={value => patch(group, () => ({ hysteresis: Math.abs(point - value) }))}/>
        </Row>
      </div>;
    })}
    {notes}
    {rules.length > 0 && <ResponseGraph rule={inUse(axis ?? keys[0])} signal={signal} steering={steering} reading={reading}/>}
  </section>;
}
