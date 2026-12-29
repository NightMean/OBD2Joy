import { useCallback, useEffect, useMemo, useState } from "react";
import { bindingAvailable } from "../bindings";
import type { Calibration } from "../calibration";
import { CalibrationWindow, type CalibrationTarget } from "../components/Calibrate";
import { ControlEditor } from "../components/ControlEditor";
import { ControlIcon } from "../components/ControlIcon";
import { KeyCap } from "../components/KeyCap";
import { KeyPopup, type KeyRequest } from "../components/KeyPopup";
import { LayoutHeader } from "../components/LayoutControls";
import { controlsOf, isSent, partsOf, rulesFor, sharedWith, type Control } from "../controls";
import type { Layouts } from "../layouts";
import { controls as t } from "../locales/en/controls";
import { unsupportedKey } from "../setup";
import type { PlatformCapabilities, TelemetrySnapshot, VehicleProfile } from "../types";
import "./controls.css";

interface Props {
  profile: VehicleProfile | null;
  layouts: Layouts;
  telemetry: TelemetrySnapshot;
  capabilities: PlatformCapabilities | null;
  calibration: Calibration | undefined;
  calibrating: CalibrationTarget | undefined;
  onCalibrating: (target: CalibrationTarget | undefined) => void;
  onCalibrate: (calibration: Calibration | undefined) => void;
  onCapture: (active: boolean) => void;
  onOpenDashboard: () => void;
  onOpenVehicles: () => void;
}

export function ControlsPage(props: Props) {
  const { profile, layouts, telemetry, capabilities, calibration, calibrating, onCalibrating, onCalibrate, onCapture } = props;
  const layout = layouts.current;
  const [selected, setSelected] = useState("");
  const [request, setRequest] = useState<KeyRequest>();
  const close = useCallback(() => setRequest(undefined), []);
  const controls = useMemo(() => profile ? controlsOf(profile) : [], [profile]);
  useEffect(close, [layout?.id, profile, selected, close]);

  if (!layout) return <div className="card muted">{t.loading}</div>;
  const control = controls.find(c => c.id === selected) ?? controls[0];
  const canCalibrate = telemetry.connected && !telemetry.live;
  const calibrate = (c: Control) => { close(); onCalibrating(c.kind === "steering" ? "wheel" : "pedals"); };
  const keyIssue = unsupportedKey(layout, capabilities, profile);
  const unused = profile ? layout.bindings.filter(r => r.enabled && !bindingAvailable(profile, r)).length : 0;

  const caps = (c: Control) => {
    const keys = partsOf(profile!, c, layout).flatMap(part => rulesFor(layout, part)).filter(r => r.enabled);
    if (!keys.length) return <KeyCap name={c.name}/>;
    if (keys.length > 2) return <span className="cap">{t.keys(keys.length)}</span>;
    return keys.map(rule => <KeyCap key={rule.id} rule={rule} name={c.name} short={keys.length > 1} sent={isSent(profile!, telemetry, rule)}
      shared={sharedWith(profile!, controls, layout, rule).length ? t.usedTwice : undefined}/>);
  };

  return <>
    {keyIssue && <div role="alert" className="alert err">{keyIssue}</div>}
    <div className="split">
      <section className="card split-list">
        <LayoutHeader layouts={layouts}/>
        <div className="control-list">
          {profile && controls.map(c => <button key={c.id} type="button" className="list-row" aria-pressed={c === control} onClick={() => setSelected(c.id)}>
            <ControlIcon id={c.id}/><b>{c.name}</b><span className="tile-keys">{caps(c)}</span>
          </button>)}
          {unused > 0 && <p className="muted">{t.unusedKeys(unused)}</p>}
        </div>
      </section>
      {profile && control
        ? <ControlEditor key={control.id} control={control} controls={controls} profile={profile} layout={layout} telemetry={telemetry}
            calibration={calibration} openKey={request && `${request.part} ${request.index}`} onChange={layouts.change}
            onKey={(part, index, anchor) => { onCalibrating(undefined); setRequest({ control, part: part.key, index, anchor }); }}
            onCalibrate={canCalibrate && control.kind !== "other" ? () => calibrate(control) : undefined}/>
        : <section className="card control-editor no-car">
            <h2>{t.noCar}</h2><p className="muted">{t.noCarText}</p>
            <div className="row">
              <button type="button" className="btn btn-primary" onClick={props.onOpenDashboard}>{t.connect}</button>
              <button type="button" className="btn" onClick={props.onOpenVehicles}>{t.chooseCar}</button>
            </div>
          </section>}
      {request && profile && <KeyPopup key={`${request.part} ${request.index}`} request={request} profile={profile} controls={controls} layout={layout}
        telemetry={telemetry} capabilities={capabilities} onChange={layouts.change} onCapture={onCapture} onClose={close}
        onCalibrate={canCalibrate ? calibrate : undefined}/>}
      {profile && <CalibrationWindow target={calibrating} profile={profile} layout={layout} telemetry={telemetry} saved={calibration}
        onSave={onCalibrate} onClose={() => onCalibrating(undefined)}/>}
    </div>
  </>;
}
