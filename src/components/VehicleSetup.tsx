import { useState } from "react";
import { Bluetooth, Check, ChevronRight, RefreshCw, Sliders, Usb } from "lucide-react";
import { discovery } from "../locales/en/discovery";
import { vehicles } from "../locales/en/vehicles";
import { AdditionalInputs } from "./AdditionalInputs";
import { api } from "../api";
import type { BindingPreset, DetectionReport, PlatformCapabilities, PrerequisiteItem, SerialPortInfo, VehicleProfile } from "../types";
import { baudRates, outputIssue, presetExplanation, presetName } from "../setup";

interface Props {
  ports: SerialPortInfo[];
  selectedPort: string;
  setSelectedPort: (value: string) => void;
  baudRate: number;
  setBaudRate: (value: number) => void;
  connecting: boolean;
  error?: string;
  detection: DetectionReport | null;
  profile: VehicleProfile | null;
  presets: BindingPreset[];
  selectedPresetId: string;
  prerequisites: PrerequisiteItem[];
  capabilities: PlatformCapabilities | null;
  onSelectPreset: (id: string) => void;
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
  const preset = p.presets.find(pr => pr.id === p.selectedPresetId);
  const issue = outputIssue(preset, p.capabilities, p.prerequisites, profile);
  const match = detection?.matches.find(m => m.profile_id === profile?.id);
  const feedback = (p.error || settingsError) && <div role="alert" className="alert err">{p.error || settingsError}</div>;
  const browse = <button className="btn" onClick={p.onOpenVehicles} disabled={connecting}>Select vehicle manually</button>;

  if (!detection) return (
    <section className="center-stage setup">
      <div>
        <h1>Connect your adapter</h1>
        <p>Plug in a USB adapter or pair a Bluetooth adapter that supports a serial connection.</p>
      </div>
      {feedback}
      <div className="card">
        <div className="card-header">
          <strong>{p.ports.length ? "Available ports" : "No serial ports found"}</strong>
          <div className="row">
            {p.capabilities?.os === "windows" && <button className="btn btn-sm" disabled={connecting}
              onClick={() => { setSettingsError(""); api.openBluetoothSettings().catch(e => setSettingsError(String(e))); }}>
              <Bluetooth size={15}/> Open Bluetooth settings
            </button>}
            <button className="btn btn-sm" onClick={p.onRefreshPorts} disabled={connecting}><RefreshCw size={14}/> Refresh</button>
          </div>
        </div>
        <div className="port-tile-list">
          {p.ports.map(port => (
            <button key={port.name} type="button" disabled={connecting} aria-pressed={selectedPort === port.name}
              className={`port-tile ${selectedPort === port.name ? "selected" : ""}`} onClick={() => p.setSelectedPort(port.name)}>
              {port.port_type === "bluetooth" ? <Bluetooth size={17}/> : <Usb size={17}/>}
              <span className="adapter-label"><strong>{port.description || port.name}</strong>
                <span className="muted">{port.name}{port.port_type === "pci" ? " · Internal system port" :
                  port.description.includes("Outgoing") || port.port_type === "usb" ? " · Suggested port" : ""}</span>
              </span>
              {selectedPort === port.name && <Check size={18}/>}
            </button>
          ))}
        </div>
        <details>
          <summary>Adapter speed</summary>
          <select aria-label="Baud rate" value={p.baudRate} disabled={connecting} onChange={e => p.setBaudRate(Number(e.target.value))}>
            {baudRates.map(b => <option key={b} value={b}>{b} baud{b === 115200 ? " (default)" : ""}</option>)}
          </select>
        </details>
      </div>
      <div className="row setup-actions connect-actions">
        {connecting ? <p role="status">Checking the adapter and reading vehicle data…</p> :
          selectedPort && <div className="row">
            {browse}
            {p.error && p.onDiscovery && <button className="btn btn-sm" onClick={p.onDiscovery}>{discovery.open}</button>}
          </div>}
        <button className="btn btn-primary" disabled={connecting || !selectedPort} onClick={p.onScanVehicle}>
          {connecting ? "Connecting…" : "Connect & identify"} <ChevronRight size={16}/>
        </button>
      </div>
    </section>
  );

  const inputs = [
    ["steering_angle", "Steering"], ["accelerator", "Accelerator"], ["brake", "Brake"],
  ];
  if (profile?.signals.clutch?.enabled && profile.signals.clutch.kind === "analog") {
    inputs.push(["clutch", vehicles.clutch]);
  }
  const partial = inputs.some(([key]) => !profile?.signals[key]?.enabled ||
    match?.live_probes.some(probe => probe.signal === key && !probe.responded));

  return (
    <section className="center-stage setup">
      {feedback}
      <div className="row setup-actions">
        <div>
          <h1>{profile ? `${profile.meta.make} ${profile.meta.model}` : "No supported controls found"}</h1>
          <p>{!profile ? vehicles.unsupported :
            !match || detection.recommended_profile_id !== profile.id ? "Selected manually from the vehicle database." :
            match.tier === "generic_fallback" ? "Partial support. Only standard OBD-II readings were found." :
            match.tier === "verified" ? "Detected automatically using the vehicle database." :
            "Possible match from the vehicle database. Check each control in preview."}</p>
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
                {!profile.signals[key]?.enabled ? "Unavailable" : !probe ? "Not tested" : probe.responded ? "Responded" : "No reading"}
              </span>
            </div>;
          })}
        </div>
        <AdditionalInputs profile={profile} preset={preset} probes={match?.live_probes}/>
        <div className="field">
          <label htmlFor="preset">Control preset</label>
          <select id="preset" disabled={connecting} value={p.selectedPresetId} onChange={e => p.onSelectPreset(e.target.value)}>
            {p.presets.map(pr => <option key={pr.id} value={pr.id}>{presetName(pr)}</option>)}
          </select>
          <p>{preset ? presetExplanation(preset) : "No presets available. Check the installation."}</p>
          {partial && <p>Only available inputs can be mapped.</p>}
        </div>
        {issue && <div className="alert warn">{issue}
          <button className="btn btn-sm" onClick={p.onRefreshPrereqs}>Re-check</button>
        </div>}
      </>}
      <div className="row setup-actions">
        <button className="btn" onClick={p.onCancelDetection} disabled={connecting}>Back</button>
        {profile ? <div className="row">
          <button className="btn" onClick={p.onOpenControls} disabled={connecting}><Sliders size={14}/> Customize controls</button>
          <button className="btn btn-primary" disabled={connecting || !preset || !Object.values(profile.signals).some(s => s.enabled)}
            onClick={p.onConfirmAndStart}>{connecting ? "Starting…" : "Test controls"} <ChevronRight size={16}/></button>
        </div> : p.onDiscovery && <button className="btn btn-primary" onClick={p.onDiscovery}>{discovery.open}</button>}
      </div>
    </section>
  );
}
