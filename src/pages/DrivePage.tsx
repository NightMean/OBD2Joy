import { useEffect, useRef, useState } from "react";
import { Gamepad2, Sliders } from "lucide-react";
import { EnableOutput } from "../components/EnableOutput";
import { formatKeyLabel, formatTargetBadge } from "../controlLabels";
import { outputIssue, presetName } from "../setup";
import { VehicleSetup } from "../components/VehicleSetup";
import { SteeringWheelSvg } from "../components/SteeringWheelSvg";
import { HelpPopover } from "../components/HelpPopover";
import type {
  BindingPreset,
  DetectionReport,
  LoadedProfile,
  PlatformCapabilities,
  PrerequisiteItem,
  SerialPortInfo,
  TelemetrySnapshot,
} from "../types";

interface Props {
  ports: SerialPortInfo[];
  selectedPort: string;
  setSelectedPort: (p: string) => void;
  baudRate: number;
  setBaudRate: (b: number) => void;
  onEnable: () => void;
  profiles: LoadedProfile[];
  selectedProfileId: string;
  presets: BindingPreset[];
  selectedPresetId: string;
  onSelectPreset: (id: string) => void;
  telemetry: TelemetrySnapshot;
  detection: DetectionReport | null;
  connecting: boolean;
  capabilities: PlatformCapabilities | null;
  prerequisites: PrerequisiteItem[];
  onRefreshPorts: () => void;
  onRefreshPrereqs: () => void;
  onScanVehicle: () => void;
  onConfirmAndStart: () => void;
  onCancelDetection: () => void;
  onTapA: () => void;
  onOpenControls: () => void;
  onOpenVehicles: () => void;
  onManual: () => void;
  onDiscovery: () => void;
}

function normalizePercent(val: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.max(0, Math.min(100, Math.round(((val - min) / (max - min)) * 100)));
}

export function DrivePage(props: Props) {
  const {
    profiles,
    selectedProfileId,
    presets,
    selectedPresetId,
    onSelectPreset,
    telemetry,
    capabilities,
    onTapA,
    onOpenControls,
  } = props;

  const [tapDelaySec, setTapDelaySec] = useState<number>(3);
  const [tapCountdown, setTapCountdown] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTapTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    setTapCountdown(null);
    return clearTapTimer;
  }, [telemetry.live, telemetry.connected, selectedPresetId]);

  const handleTapA = () => {
    if (tapCountdown !== null) return;
    const startSec = Math.max(0, Math.min(15, tapDelaySec));
    if (startSec === 0) {
      onTapA();
      setTapCountdown(0);
      timerRef.current = window.setTimeout(() => setTapCountdown(null), 700);
      return;
    }
    setTapCountdown(startSec);
    const tick = (rem: number) => {
      if (rem <= 0) {
        onTapA();
        setTapCountdown(0);
        timerRef.current = window.setTimeout(() => setTapCountdown(null), 700);
      } else {
        setTapCountdown(rem);
        timerRef.current = window.setTimeout(() => tick(rem - 1), 1000);
      }
    };
    timerRef.current = window.setTimeout(() => tick(startSec - 1), 1000);
  };

  const activeProfile =
    profiles.find((p) => p.profile.id === selectedProfileId)?.profile ?? null;

  if (!telemetry.running) {
    return <VehicleSetup {...props} profile={activeProfile} error={telemetry.error} />;
  }

  const preset = presets.find(p => p.id === selectedPresetId);
  const bindings = preset?.bindings.filter(b => b.enabled && activeProfile?.signals[b.signal]?.enabled) ?? [];
  const gamepad = bindings.some(b => b.target.type !== "keyboard_key");
  const issue = outputIssue(preset, capabilities, props.prerequisites);
  const mapped = bindings.some(b => b.signal in telemetry.signals || b.signal in telemetry.digital_signals);
  const targets = (signal: string) => bindings.filter(b => b.signal === signal)
    .map(b => formatTargetBadge(b.target).label).join(" / ") || "Unmapped";
  const missing = (key: string) => activeProfile?.signals[key]?.enabled ? "No reading" : "Unavailable";
  const angle = telemetry.signals.steering_angle;
  const usesStick = bindings.some(b => b.signal === "steering_angle" && b.target.type === "gamepad_axis" && b.target.axis === "left_stick_x");
  const carButtons = Object.keys(telemetry.digital_signals).filter(id => telemetry.digital_signals[id]);
  const pressed = [
    ...telemetry.output.gamepad_buttons.map(b => b.toUpperCase()),
    ...telemetry.output.keyboard_keys.map(formatKeyLabel),
  ];

  return (
    <div className="cockpit">
      <div className="row setup-actions">
        <h1>{activeProfile ? `${activeProfile.meta.make} ${activeProfile.meta.model}` : "Vehicle"}</h1>
        <div className="row">
          <select aria-label="Control preset" className="select-sm" value={selectedPresetId}
            onChange={e => onSelectPreset(e.target.value)}>
            {presets.map(pr => <option key={pr.id} value={pr.id}>{presetName(pr)}</option>)}
          </select>
          <button type="button" className="btn btn-sm" onClick={onOpenControls}>
            <Sliders size={14}/> Edit controls
          </button>
        </div>
      </div>
      <div className="grid-2 instruments">
        <section>
          <h2>Steering</h2>
          {angle === undefined ? <span className="muted">{missing("steering_angle")}</span> :
            <SteeringWheelSvg angleDeg={angle} steerX={usesStick ? telemetry.output.left_stick_x : undefined}/>}
          <span className="muted">{angle !== undefined && targets("steering_angle")}</span>
        </section>
        <section>
          <h2>Pedals</h2>
          <div className="pedal-wrap">
            {["brake", "accelerator"].map(key => {
              const brake = key === "brake";
              const val = telemetry.signals[key];
              const range = activeProfile?.signals[key]?.range;
              const pct = val === undefined ? undefined : normalizePercent(val, range?.min ?? (brake ? 0.5 : 15), range?.max ?? (brake ? 35 : 85));
              return <div key={key} className="pedal-col">
                <strong>{brake ? "Brake" : "Accelerator"}</strong>
                {val === undefined ? <span className="muted">{missing(key)}</span> : <>
                  <div className="pedal-track">
                    <div className="pedal-fill" style={{ height: `${pct}%`, background: brake ? "var(--red)" : "var(--green)" }}/>
                  </div>
                  <span className="mono">{pct}%</span>
                  <span className="muted">{targets(key)}</span>
                </>}
              </div>;
            })}
          </div>
        </section>
      </div>
      <div className="row setup-actions">
        <div className="row">
          <span className="muted">{telemetry.live ? "Active buttons" : "Button preview"}</span>
          {pressed.length ? pressed.map((key,i) => <span key={i} className="chip on">{key}</span>) : <span className="muted">None</span>}
        </div>
        {carButtons.length > 0 && <span className="muted">Vehicle buttons · {carButtons.map(id => activeProfile?.signals[id]?.label ?? id).join(", ")}</span>}
        {gamepad && (
          <div className="row" style={{ gap: 6 }}>
            <select
              className="select-sm"
              aria-label="Tap A delay in seconds"
              title="Delay before pressing A"
              disabled={tapCountdown !== null}
              value={tapDelaySec}
              onChange={(e) => setTapDelaySec(Number(e.target.value))}
            >
              <option value={0}>0s</option>
              <option value={1}>1s</option>
              <option value={2}>2s</option>
              <option value={3}>3s</option>
              <option value={5}>5s</option>
              <option value={10}>10s</option>
            </select>
            <button className="btn btn-sm" disabled={!telemetry.live || tapCountdown !== null} onClick={handleTapA}>
              <Gamepad2 size={14} />
              {tapCountdown === null
                ? "Tap A"
                : tapCountdown === 0
                ? "Tapped A"
                : `Tapping in ${tapCountdown}s...`}
            </button>
            <HelpPopover
              title="Controller Registration (Tap A)"
              body="Sends a short Xbox 360 A button press after the chosen delay. Useful for games or remote-streaming apps (such as Parsec, Moonlight, or Steam Link) that require pressing a button while their window is focused to register Controller 1."
            />
          </div>
        )}
      </div>
      <div className="row setup-actions output-actions">
        {telemetry.live ? <strong>Game output is on</strong> : <>
          <p className="muted">{issue || (!mapped ? "Waiting for a mapped input. Check your controls." :
            "Test each available control. Game output is off.")}</p>
          <EnableOutput disabled={!telemetry.connected || !mapped || !!issue} onEnable={props.onEnable}/>
        </>}
      </div>
    </div>
  );
}
