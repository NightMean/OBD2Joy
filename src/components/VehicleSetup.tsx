import { useEffect, useState } from "react";
import { connection } from "../locales/en/connection";
import { Bluetooth, Check, ChevronRight, RefreshCw, Sliders, Usb } from "lucide-react";
import { controls } from "../locales/en/controls";
import { discovery } from "../locales/en/discovery";
import { vehicles } from "../locales/en/vehicles";
import { AddYourCar } from "./AddYourCar";
import { AdditionalInputs } from "./AdditionalInputs";
import { api } from "../api";
import type { BindingPreset, DetectionReport, PlatformCapabilities, PrerequisiteItem, SerialPortInfo, VehicleProfile } from "../types";
import { baudRates, outputIssue } from "../setup";

interface Props {
  ports: SerialPortInfo[];
  selectedPort: string;
  setSelectedPort: (value: string) => void;
  baudRate: number;
  setBaudRate: (value: number) => void;
  connecting: boolean;
  canRetry: boolean;
  error?: string | null;
  detection: DetectionReport | null;
  profile: VehicleProfile | null;
  preset: BindingPreset | null;
  prerequisites: PrerequisiteItem[];
  capabilities: PlatformCapabilities | null;
  onRefreshPorts: () => void;
  onRefreshPrereqs: () => void;
  onScanVehicle: () => void;
  onConfirmAndStart: () => void;
  onCancelDetection: () => void;
  onOpenVehicles: () => void;
  onOpenControls: () => void;
  onDiscovery?: () => void;
}

export function VehicleSetup(p: Props) {
  const [settingsError, setSettingsError] = useState("");
  const { profile, detection, connecting, selectedPort } = p;
  const preset = p.preset ?? undefined;
  const issue = outputIssue(preset, p.capabilities, p.prerequisites, profile);
  const match = detection?.matches.find(m => m.profile_id === profile?.id);
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (!connecting) {
      setDelayed(false);
      return;
    }
    const timer = window.setTimeout(() => setDelayed(true), 6000);
    return () => window.clearTimeout(timer);
  }, [connecting]);
  const windows = p.capabilities?.os === "windows";
  const port = p.ports.find(item => item.name === selectedPort);
  const bluetooth = windows && port?.port_type === "bluetooth";
  const incoming = bluetooth && port.description.includes("(Incoming)");
  const device = port?.description.replace(/ \(Outgoing Bluetooth SPP\)$/, "") || selectedPort;
  const settings = windows && <button className="btn btn-sm"
    onClick={() => { setSettingsError(""); api.openBluetoothSettings().catch(e => setSettingsError(String(e))); }}>
    <Bluetooth size={15}/> {connection.settings}
  </button>;
  const feedback = <>
    {p.error && <div role="alert" className="alert err">{p.error}</div>}
    {settingsError && <div role="alert" className="alert err">{settingsError}</div>}
  </>;
  // An error has its own advice. The adapter can be paired already, for example when the ignition is off.
  const guidance = incoming ? connection.incoming : bluetooth ?
    (delayed ? connection.missed : connection.notification(device)) :
    delayed ? connection.delayed : null;
  const browse = <button className="btn" onClick={p.onOpenVehicles} disabled={connecting}>{connection.manual}</button>;

  if (!detection) return (
    <section className="center-stage setup">
      <div>
        <h1>{connection.title}</h1>
        <p role="status">{guidance ?? (windows ? connection.windowsSetup : connection.setup)}</p>
      </div>
      {feedback}
      <div className="card">
        <div className="card-header">
          <strong>{p.ports.length ? connection.ports : connection.noPorts}</strong>
          <div className="row">
            {settings}
            <button className="btn btn-sm" onClick={p.onRefreshPorts} disabled={connecting}><RefreshCw size={14}/> {connection.refresh}</button>
          </div>
        </div>
        <div className="port-tile-list">
          {p.ports.map(port => (
            <button key={port.name} type="button" disabled={connecting} aria-pressed={selectedPort === port.name}
              className={`port-tile ${selectedPort === port.name ? "selected" : ""}`} onClick={() => p.setSelectedPort(port.name)}>
              {port.port_type === "bluetooth" ? <Bluetooth size={17}/> : <Usb size={17}/>}
              <span className="adapter-label"><strong>{port.description || port.name}</strong>
                <span className="muted">{port.name}{port.port_type === "pci" ? ` · ${connection.internalPort}` :
                  port.description.includes("Outgoing") || port.port_type === "usb" ? ` · ${connection.suggestedPort}` : ""}</span>
              </span>
              {selectedPort === port.name && <Check size={18}/>}
            </button>
          ))}
        </div>
        <details>
          <summary>{connection.speed}</summary>
          <select aria-label={connection.baudRate} value={p.baudRate} disabled={connecting} onChange={e => p.setBaudRate(Number(e.target.value))}>
            {baudRates.map(b => <option key={b} value={b}>{connection.baud(b, b === 115200)}</option>)}
          </select>
        </details>
      </div>
      <div className="row setup-actions connect-actions">
        {connecting ? <p role="status">{connection.checking}</p> :
          selectedPort && <div className="row">
            {browse}
            {p.error && p.onDiscovery && <button className="btn btn-sm" onClick={p.onDiscovery}>{discovery.open}</button>}
          </div>}
        <button className="btn btn-primary" disabled={connecting || !selectedPort || incoming} onClick={p.onScanVehicle}>
          {connecting ? connection.connecting : p.canRetry ? connection.retry : connection.connect} <ChevronRight size={16}/>
        </button>
      </div>
    </section>
  );

  const inputs = [
    ["steering_angle", controls.steering], ["accelerator", controls.accelerator], ["brake", controls.brake],
  ];
  if (profile?.signals.clutch?.enabled && profile.signals.clutch.kind === "analog") {
    inputs.push(["clutch", vehicles.clutch]);
  }
  const missed = inputs.some(([key]) => profile?.signals[key]?.enabled &&
    match?.live_probes.some(probe => probe.signal === key && !probe.responded));

  return (
    <section className="center-stage setup">
      {feedback}
      {guidance && (incoming || delayed) && <div className="row">
        <p role="status">{guidance}</p>{bluetooth && settings}
      </div>}
      <div className="row setup-actions">
        <div>
          <h1>{profile ? `${profile.meta.make} ${profile.meta.model}` : vehicles.unsupported}</h1>
          <p>{!profile ? <AddYourCar text={vehicles.unsupportedText}/> :
            !match || detection.recommended_profile_id !== profile.id ? connection.chosen :
            match.tier === "verified" ? connection.detected :
            connection.possible}</p>
        </div>
        {browse}
      </div>
      {profile && <>
        <div className="signal-summary">
          {inputs.map(([key,label]) => {
            const probe = match?.live_probes.find(item => item.signal === key);
            return <div key={key}>
              <strong>{label}</strong>
              <span className={probe?.responded ? "responded" : "muted"}>
                {!profile.signals[key]?.enabled ? connection.unavailable : !probe ? connection.notTested : probe.responded ? connection.responded : connection.missing}
              </span>
            </div>;
          })}
        </div>
        <AdditionalInputs profile={profile} layout={preset} probes={match?.live_probes}/>
        {missed && <p>{connection.partial}</p>}
        {issue && <div className="alert warn">{issue}
          <button className="btn btn-sm" onClick={p.onRefreshPrereqs}>{connection.checkAgain}</button>
        </div>}
      </>}
      <div className="row setup-actions">
        <button className="btn" onClick={p.onCancelDetection} disabled={connecting}>{connection.back}</button>
        {profile ? <div className="row">
          <button className="btn" onClick={p.onOpenControls} disabled={connecting}><Sliders size={14}/> {vehicles.setUp}</button>
          <button className="btn btn-primary" disabled={connecting || incoming || !preset || !Object.values(profile.signals).some(s => s.enabled)}
            onClick={p.onConfirmAndStart}>{connecting ? connection.starting : connection.test} <ChevronRight size={16}/></button>
        </div> : p.onDiscovery && <button className="btn btn-primary" onClick={p.onDiscovery}>{discovery.open}</button>}
      </div>
    </section>
  );
}
