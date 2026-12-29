import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { bindingAvailable } from "../bindings";
import { steeringLimit, travel, type Calibration } from "../calibration";
import { CalibratePedals, CalibrateWheel } from "../components/Calibrate";
import { ControlIcon, type IconState } from "../components/ControlIcon";
import { GearGate } from "../components/GearGate";
import { KeyCap } from "../components/KeyCap";
import { KeyPopup, type KeyRequest } from "../components/KeyPopup";
import { WheelView } from "../components/WheelView";
import { controlsOf, currentPosition, isAxisRule, isSent, partsOf, positionLabel, rulesFor, sharedWith, type Control } from "../controls";
import { positions } from "../bindings";
import { controls as t } from "../locales/en/controls";
import { dashboard } from "../locales/en/dashboard";
import type { BindingPreset, PlatformCapabilities, TelemetrySnapshot, VehicleProfile } from "../types";
import "./dashboard.css";

export type CalibrationTarget = "wheel" | "pedals";

interface Props {
  profile: VehicleProfile;
  layout: BindingPreset;
  telemetry: TelemetrySnapshot;
  capabilities: PlatformCapabilities | null;
  calibration: Calibration | undefined;
  calibrating: CalibrationTarget | undefined;
  onCalibrating: (target: CalibrationTarget | undefined) => void;
  onCalibrate: (calibration: Calibration | undefined) => void;
  onChangeLayout: (layout: BindingPreset) => void;
  onCapture: (active: boolean) => void;
}

/** What can be calibrated: only a stick or a trigger follows the full travel. */
export function calibrationTargets(profile: VehicleProfile, layout: BindingPreset) {
  const axis = (c: Control) => layout.bindings.some(r => r.enabled && r.signal === c.id && isAxisRule(r) && bindingAvailable(profile, r));
  const controls = controlsOf(profile).filter(axis);
  return { wheel: controls.some(c => c.kind === "steering"), pedals: controls.filter(c => c.kind === "pedal") };
}

const digitalWords = (id: string): [string, string] =>
  /lock/.test(id) ? [t.locked, t.unlocked] : /handbrake|parking_brake/.test(id) ? [t.pulled, t.released] :
  /door|boot|trunk|tailgate/.test(id) ? [t.doorOpen, t.doorClosed] : [t.on, t.off];

/** The state of a control as text and for its icon. */
function read(control: Control, profile: VehicleProfile, telemetry: TelemetrySnapshot): { text: string; icon: IconState } {
  const [id, second] = control.signals, signal = profile.signals[id];
  if (second) {
    const left = telemetry.digital_signals[id], right = telemetry.digital_signals[second];
    const text = left === undefined && right === undefined ? t.noReading : [left && t.left, right && t.right].filter(Boolean).join(", ") || t.off;
    return { text, icon: { on: !!left || !!right, left: !!left, right: !!right } };
  }
  if (signal.kind === "digital") {
    const on = telemetry.digital_signals[id];
    return { text: on === undefined ? t.noReading : digitalWords(id)[on ? 0 : 1], icon: { on: !!on } };
  }
  const value = telemetry.signals[id];
  if (value === undefined) return { text: t.noReading, icon: { on: false } };
  if (signal.kind === "selector") {
    const position = currentPosition(profile, telemetry, id), all = positions(signal);
    return {
      text: position ? positionLabel(control, position) : t.noReading,
      icon: { on: !!position && !/^(off|0|none|neutral)$/.test(position.id), position, positions: all },
    };
  }
  const text = signal.kind === "rotary" ? "" : [Number(value.toFixed(1)), signal.range?.unit].join(" ").trim();
  return { text, icon: { on: false } };
}

export function DashboardPage(props: Props) {
  const { profile, layout, telemetry, capabilities, calibration, calibrating, onCalibrating, onCalibrate, onChangeLayout, onCapture } = props;
  const [request, setRequest] = useState<KeyRequest>();
  const controls = useMemo(() => controlsOf(profile), [profile]);
  const close = useCallback(() => setRequest(undefined), []);

  // Output can start while the calibration is open, and another layout can have no axis.
  useEffect(() => { if (telemetry.live) onCalibrating(undefined); }, [telemetry.live, onCalibrating]);
  useEffect(close, [layout.id, profile, close]);

  const open = (control: Control, part?: string) => (e: MouseEvent<HTMLElement>) => {
    const anchor = e.currentTarget;
    onCalibrating(undefined);
    setRequest(previous => previous?.anchor === anchor ? undefined : { control, part, index: 0, anchor });
  };

  const keysOf = (control: Control) => partsOf(profile, control, layout).flatMap(part =>
    rulesFor(layout, part).filter(r => r.enabled).map(rule => ({ part, rule, sent: isSent(profile, telemetry, rule), shared: sharedWith(profile, controls, layout, rule) })));

  /** The keys of a tile. More than two do not fit, so it shows their number. */
  const caps = (control: Control) => {
    const keys = keysOf(control);
    if (!keys.length) return <KeyCap name={control.name}/>;
    if (keys.length > 2) return <span className={`cap${keys.some(k => k.sent) ? " sent" : ""}`}>{t.keys(keys.length)}</span>;
    return keys.map(({ rule, sent, shared }) =>
      <KeyCap key={rule.id} rule={rule} name={control.name} sent={sent} short shared={shared.length ? t.alsoUsedBy(shared) : undefined}/>);
  };

  /** One button for each part of the steering, or for a pedal. */
  const partCaps = (control: Control, short: boolean) => partsOf(profile, control, layout).map(part => {
    const rule = rulesFor(layout, part).find(r => r.enabled);
    const shared = rule ? sharedWith(profile, controls, layout, rule) : [];
    return <KeyCap key={part.key} rule={rule} name={part.label} short={short} sent={!!rule && isSent(profile, telemetry, rule)}
      open={request?.part === part.key} shared={shared.length ? t.alsoUsedBy(shared) : undefined} onClick={open(control, part.key)}/>;
  });

  const steering = controls.find(c => c.kind === "steering"), gear = controls.find(c => c.kind === "gear");
  const pedals = controls.filter(c => c.kind === "pedal"), others = controls.filter(c => c.kind === "other");
  const compact = others.length > 12;

  const angle = telemetry.signals.steering_angle;
  const limit = steering && steeringLimit(layout, profile.signals.steering_angle, calibration?.steering_angle);
  const turned = steering && angle !== undefined ? travel(profile.signals.steering_angle, angle, undefined, limit) : 0;
  const horn = others.find(c => /horn/.test(c.id) && profile.signals[c.id].kind === "digital");
  const blinkers = others.find(c => /blinker|turn_signal|indicator/.test(c.id));
  const arrows = blinkers && read(blinkers, profile, telemetry).icon;
  const direction = arrows?.position ? `${arrows.position.id} ${arrows.position.label}`.toLowerCase() : "";
  const followsStick = steering && layout.bindings.some(r => r.enabled && r.signal === "steering_angle" && isAxisRule(r));

  const columns = [
    steering && (gear ? "minmax(0,1.3fr)" : "minmax(0,1.5fr)"),
    pedals.length && (pedals.length > 2 ? "minmax(0,1.05fr)" : gear ? "minmax(0,.85fr)" : "minmax(0,1fr)"),
    gear && "minmax(0,.9fr)",
  ].filter(Boolean).join(" ");

  return <div className={`dashboard card${pedals.length > 2 ? " three-pedals" : ""}${others.length || gear ? "" : " basic"}`}>
    {others.length > 0 && <div className={`tiles${compact ? " compact" : ""}`} style={compact ? undefined : { gridTemplateColumns: `repeat(${Math.min(4, others.length)}, minmax(0, 1fr))` }}>
      {others.map(control => {
        const { text, icon } = read(control, profile, telemetry);
        const detail = !compact || text === t.noReading || profile.signals[control.signals[0]].kind !== "digital";
        return <button key={control.id} type="button" className={`tile${request?.control.id === control.id ? " open" : ""}`}
          aria-label={t.changeKeys(control.name)} onClick={open(control)}>
          <ControlIcon id={control.id} state={icon}/>
          <span className="tile-text"><b>{control.name}</b>{detail && text && <span>{text}</span>}</span>
          <span className="tile-keys">{caps(control)}</span>
        </button>;
      })}
    </div>}

    <div className="instruments" style={{ gridTemplateColumns: columns }}>
      {steering && <div className="instrument">
        <div className="drawing"><WheelView angle={angle} steering={turned}
          horn={horn && !!telemetry.digital_signals[horn.id]}
          blinkers={arrows && { left: arrows.left ?? /left/.test(direction), right: arrows.right ?? /right/.test(direction) }}/></div>
        <div className="reading">
          <strong>{angle === undefined ? "–" : `${Math.round(Math.abs(turned) * 100)}%`}</strong>
          <span>{angle === undefined ? t.noReading : dashboard.degrees(angle)}{angle !== undefined && followsStick && `, ${dashboard.fullAt(limit!)}`}</span>
          <div>{partCaps(steering, false)}</div>
        </div>
      </div>}

      {pedals.length > 0 && <div className="pedals">
        {pedals.map(pedal => {
          const value = telemetry.signals[pedal.id];
          const pressed = value === undefined ? 0 : travel(profile.signals[pedal.id], value, calibration?.[pedal.id]);
          return <div key={pedal.id} className="instrument">
            <div className="pedal-bar"><i className={`pedal-${pedal.id}`} style={{ height: `${pressed * 100}%` }}/></div>
            <div className="reading">
              <strong>{value === undefined ? "–" : `${Math.round(pressed * 100)}%`}</strong>
              <span title={value === undefined ? t.noReading : undefined}>{pedal.name}</span>
              <div>{partCaps(pedal, pedals.length > 2)}</div>
            </div>
          </div>;
        })}
      </div>}

      {gear && <div className="instrument">
        <button type="button" className="drawing gate" aria-label={t.changeKeys(gear.name)} onClick={open(gear)}>
          <GearGate control={gear} positions={positions(profile.signals.gear_selector)} current={currentPosition(profile, telemetry, "gear_selector")} keys={keysOf(gear)}/>
        </button>
        <div className="reading">
          <strong>{read(gear, profile, telemetry).text.replace(t.noReading, "–")}</strong>
          <span>{gear.name}</span>
          <div>{(() => {
            const count = keysOf(gear).length;
            return <button type="button" className={`cap${count ? "" : " none"}`} aria-label={t.changeKeys(gear.name)} onClick={open(gear)}>{count ? t.keys(count) : "+"}</button>;
          })()}</div>
        </div>
      </div>}
    </div>

    {request && <KeyPopup key={`${request.control.id} ${request.part}`} request={request} profile={profile} controls={controls} layout={layout}
      telemetry={telemetry} capabilities={capabilities} onChange={onChangeLayout} onCapture={onCapture} onClose={close}
      onCalibrate={control => { close(); onCalibrating(control.kind === "steering" ? "wheel" : "pedals"); }}/>}
    {calibrating === "wheel" && steering && <CalibrateWheel profile={profile} signals={telemetry.signals} saved={calibration}
      onSave={onCalibrate} onClose={() => onCalibrating(undefined)}/>}
    {calibrating === "pedals" && <CalibratePedals profile={profile} signals={telemetry.signals} saved={calibration}
      pedals={calibrationTargets(profile, layout).pedals} onSave={onCalibrate} onClose={() => onCalibrating(undefined)}/>}
  </div>;
}
