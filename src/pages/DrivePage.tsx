import { useEffect, useRef, useState } from "react";
import {
  Play,
  Square,
  RefreshCw,
  Usb,
  Gamepad2,
  ExternalLink,
  Car,
  Sliders,
} from "lucide-react";
import { SteeringWheelSvg } from "../components/SteeringWheelSvg";
import { HelpPopover } from "../components/HelpPopover";
import type {
  BindingPreset,
  DetectionReport,
  GamepadButton,
  LoadedProfile,
  PlatformCapabilities,
  PrerequisiteItem,
  SerialPortInfo,
  TelemetrySnapshot,
} from "../types";

const XBOX_BUTTONS: { id: GamepadButton; label: string }[] = [
  { id: "a", label: "A" },
  { id: "b", label: "B" },
  { id: "x", label: "X" },
  { id: "y", label: "Y" },
  { id: "lb", label: "LB" },
  { id: "rb", label: "RB" },
  { id: "start", label: "START" },
  { id: "back", label: "BACK" },
  { id: "dpad_up", label: "▲" },
  { id: "dpad_down", label: "▼" },
  { id: "dpad_left", label: "◀" },
  { id: "dpad_right", label: "▶" },
];

interface Props {
  ports: SerialPortInfo[];
  selectedPort: string;
  setSelectedPort: (p: string) => void;
  baudRate: number;
  setBaudRate: (b: number) => void;
  dryRun: boolean;
  onSetDryRun: (v: boolean) => void;
  profiles: LoadedProfile[];
  selectedProfileId: string;
  onChangeProfile: (id: string) => void;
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
  onDisconnect: () => void;
  onTapA: () => void;
  onOpenControls: () => void;
}

function normalizePercent(val: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.max(0, Math.min(100, Math.round(((val - min) / (max - min)) * 100)));
}

export function DrivePage(props: Props) {
  const {
    ports,
    selectedPort,
    setSelectedPort,
    baudRate,
    setBaudRate,
    dryRun,
    onSetDryRun,
    profiles,
    selectedProfileId,
    onChangeProfile,
    presets,
    selectedPresetId,
    onSelectPreset,
    telemetry,
    detection,
    connecting,
    capabilities,
    prerequisites,
    onRefreshPorts,
    onRefreshPrereqs,
    onScanVehicle,
    onConfirmAndStart,
    onCancelDetection,
    onDisconnect,
    onTapA,
    onOpenControls,
  } = props;

  const [tapDelaySec, setTapDelaySec] = useState<number>(3);
  const [tapCountdown, setTapCountdown] = useState<number | null>(null);
  const [showProfilePicker, setShowProfilePicker] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTapTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    if (!telemetry.running) {
      clearTapTimer();
      setTapCountdown(null);
    }
    return clearTapTimer;
  }, [telemetry.running]);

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

  const missingPrereqs = prerequisites.filter((p) => p.status === "missing");
  const activeProfile =
    profiles.find((p) => p.profile.id === selectedProfileId)?.profile ?? null;
  const activeMatch = detection?.matches.find((m) => m.profile_id === selectedProfileId);

  // STAGE 1 & 2: NOT RUNNING — Step 1: Connect Adapter -> Step 2: Confirm Vehicle Model
  if (!telemetry.running) {
    if (detection) {
      return (
        <div className="center-stage">
          <div className="card">
            <div className="card-header">
              <div className="row" style={{ gap: 8 }}>
                <Car size={17} color="#f97316" />
                <div className="card-title">Step 2 — Confirm Your Vehicle</div>
              </div>
              {detection.vin && <span className="badge mono">VIN {detection.vin}</span>}
            </div>

            <p className="muted" style={{ marginBottom: 14 }}>
              {detection.matches.length > 0
                ? "Select the detected match below, or choose any compatible vehicle profile if your car was not matched automatically."
                : "No exact VIN or ECU match was found automatically. Select your vehicle platform or Generic OBD-II below."}
            </p>

            <div className="port-tile-list" style={{ marginBottom: 16 }}>
              {profiles.map((lp) => {
                const p = lp.profile;
                const match = detection.matches.find((m) => m.profile_id === p.id);
                const isSelected = selectedProfileId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`port-tile ${isSelected ? "selected" : ""}`}
                    onClick={() => onChangeProfile(p.id)}
                  >
                    <div>
                      <strong style={{ fontSize: 13.5 }}>
                        {p.meta.make} {p.meta.model}
                      </strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {match
                          ? match.reasons.join(" • ")
                          : p.meta.platform ?? p.id}
                      </div>
                    </div>
                    <span
                      className={`badge ${
                        match?.tier === "verified"
                          ? "verified"
                          : match?.tier === "compatible_unverified"
                          ? "compatible"
                          : "generic"
                      }`}
                    >
                      {match?.tier === "verified"
                        ? "Verified Match"
                        : match?.tier === "compatible_unverified"
                        ? "Close Enough"
                        : p.meta.status}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="row" style={{ justifyContent: "space-between" }}>
              <button className="btn" onClick={onCancelDetection}>
                Back
              </button>
              <div className="row">
                <button className="btn" onClick={onOpenControls}>
                  <Sliders size={14} />
                  Configure Controls
                </button>
                <button
                  className="btn btn-primary"
                  disabled={!selectedProfileId}
                  onClick={onConfirmAndStart}
                >
                  <Play size={14} />
                  Start Driving
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="center-stage">
        {missingPrereqs.map((item) => (
          <div key={item.id} className="alert warn">
            <div>
              <strong>{item.name} not installed:</strong> {item.detail}
            </div>
            <div className="row" style={{ flexShrink: 0 }}>
              {item.action_url && (
                <a href={item.action_url} target="_blank" rel="noreferrer" className="btn btn-sm">
                  <ExternalLink size={13} />
                  {item.action_label ?? "Download"}
                </a>
              )}
              <button className="btn btn-sm" onClick={onRefreshPrereqs}>
                Re-check
              </button>
            </div>
          </div>
        ))}

        {telemetry.error && (
          <div className="alert err">
            <span>{telemetry.error}</span>
          </div>
        )}

        <div className="card">
          <div className="card-header">
            <div className="row" style={{ gap: 8 }}>
              <Usb size={16} color="#f97316" />
              <div className="card-title">Connect Your OBD-II Adapter</div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <select
                className="select-sm"
                aria-label="Baud rate"
                title="Adapter serial baud rate"
                value={baudRate}
                onChange={(e) => setBaudRate(Number(e.target.value))}
              >
                <option value={38400}>38400 baud</option>
                <option value={115200}>115200 baud (Default)</option>
                <option value={230400}>230400 baud</option>
                <option value={500000}>500000 baud</option>
              </select>
              <HelpPopover
                title="Adapter Speed (Baud Rate)"
                body="Communication speed between your PC and the OBD-II adapter. Leave at 115200 (Default) for most ELM327 Bluetooth and USB adapters. Try 38400 only for older adapters, or 230400/500000 for high-speed STN/OBDLink adapters."
              />
              <button className="btn btn-sm" onClick={onRefreshPorts}>
                <RefreshCw size={13} />
                Refresh
              </button>
            </div>
          </div>

          {ports.length === 0 ? (
            <div
              style={{
                padding: "28px 18px",
                borderRadius: 8,
                background: "var(--bg)",
                border: "1px dashed var(--border-strong)",
                textAlign: "center",
                marginBottom: 16,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                No OBD-II adapter detected
              </div>
              <p className="muted">
                Plug in your USB adapter or pair your Bluetooth ELM327 in system settings, turn your car&apos;s ignition ON, and click Refresh.
              </p>
            </div>
          ) : (
            <div className="port-tile-list" style={{ marginBottom: 16 }}>
              {ports.map((p) => {
                const isRecommended = p.description.includes("Outgoing") || p.port_type === "usb";
                const isInternal = p.port_type === "pci";
                return (
                  <button
                    key={p.name}
                    type="button"
                    className={`port-tile ${selectedPort === p.name ? "selected" : ""}`}
                    onClick={() => setSelectedPort(p.name)}
                    style={isInternal ? { opacity: 0.65 } : undefined}
                  >
                    <div>
                      <div className="row" style={{ gap: 8 }}>
                        <span className="mono" style={{ fontSize: 13.5, fontWeight: 600 }}>
                          {p.name}
                        </span>
                        {isRecommended && (
                          <span className="badge verified">Recommended</span>
                        )}
                      </div>
                      <div className="muted">
                        {isInternal
                          ? `${p.description} (Internal system port — not OBD-II)`
                          : p.description}
                      </div>
                    </div>
                    <span className="badge">{p.port_type}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="muted">
              {connecting
                ? `Probing ${selectedPort} at ${baudRate} baud (reading VIN & ECUs)...`
                : "OBD2Joy automatically identifies your car and checks its sensors on connect."}
            </span>
            <button
              className="btn btn-primary"
              disabled={connecting || !selectedPort}
              onClick={onScanVehicle}
            >
              <Play size={14} />
              {connecting ? "Scanning Car..." : "Connect & Scan Car"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // STAGE 2: CONNECTED — Car Banner + Live Cockpit
  const angleDeg = telemetry.signals.steering_angle ?? 0;
  const accelPct = telemetry.signals.accelerator ?? 0;
  const brakeBar = telemetry.signals.brake ?? 0;

  const accelRange = activeProfile?.signals.accelerator?.range;
  const brakeRange = activeProfile?.signals.brake?.range;
  const gasFrac = normalizePercent(accelPct, accelRange?.min ?? 15, accelRange?.max ?? 85);
  const brakeFrac = normalizePercent(brakeBar, brakeRange?.min ?? 0.5, brakeRange?.max ?? 35);
  const activeDigital = Object.entries(telemetry.digital_signals).filter(([, on]) => on);

  return (
    <>
      {capabilities && !capabilities.supports_gamepad && (
        <div className="alert warn">
          <span>{capabilities.gamepad_note}</span>
        </div>
      )}

      {telemetry.error && (
        <div className="alert err">
          <span>{telemetry.error}</span>
        </div>
      )}

      {/* Connected Vehicle & Mode Banner */}
      <div className="session-banner">
        <div className="row" style={{ gap: 12 }}>
          <div className="brand-mark" style={{ width: 38, height: 38 }}>
            <Car size={18} />
          </div>
          <div>
            <div className="row" style={{ gap: 8 }}>
              <strong style={{ fontSize: 15 }}>
                {activeProfile
                  ? `${activeProfile.meta.make} ${activeProfile.meta.model}`
                  : "Connected Vehicle"}
              </strong>
              {activeMatch?.tier === "verified" ? (
                <span className="badge verified">Verified Match</span>
              ) : activeMatch?.tier === "compatible_unverified" ? (
                <span className="badge compatible">Close Enough (Unverified)</span>
              ) : (
                <span className="badge">Selected Profile</span>
              )}
              {detection?.vin && <span className="muted mono">VIN {detection.vin}</span>}
            </div>
            <div className="row" style={{ gap: 8, marginTop: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowProfilePicker((v) => !v)}
              >
                {showProfilePicker ? "Hide Profile Switcher" : "Switch Vehicle Profile"}
              </button>
              <button type="button" className="btn btn-sm" onClick={onOpenControls}>
                <Sliders size={13} />
                Edit Controls
              </button>
            </div>
          </div>
        </div>

        <div className="row" style={{ gap: 10 }}>
          <select
            style={{ width: 210 }}
            aria-label="Control preset"
            value={selectedPresetId}
            onChange={(e) => onSelectPreset(e.target.value)}
          >
            {presets.map((pr) => (
              <option key={pr.id} value={pr.id}>
                {pr.name}
              </option>
            ))}
          </select>

          <div className="row" style={{ gap: 5 }}>
            <div className="segmented" role="group" aria-label="Output mode">
              <button
                type="button"
                className={dryRun ? "active" : ""}
                onClick={() => onSetDryRun(true)}
              >
                Safe Preview
              </button>
              <button
                type="button"
                className={!dryRun ? "active" : ""}
                onClick={() => onSetDryRun(false)}
              >
                Live Output
              </button>
            </div>
            <HelpPopover
              title="Safe Preview vs. Live Output"
              body="Safe Preview shows live steering, pedals, and buttons inside OBD2Joy without sending inputs to games. Switch to Live Output when you are ready to drive."
            />
          </div>

          <button className="btn btn-danger" onClick={onDisconnect}>
            <Square size={14} />
            Disconnect
          </button>
        </div>
      </div>

      {/* Optional Inline Profile Switcher */}
      {showProfilePicker && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">Switch Vehicle Profile</div>
            <span className="muted">
              Choose an exact model or a compatible platform base if auto-detection did not match.
            </span>
          </div>
          <div className="grid-3">
            {profiles.map((lp) => {
              const p = lp.profile;
              const isCurrent = p.id === selectedProfileId;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`port-tile ${isCurrent ? "selected" : ""}`}
                  onClick={() => {
                    onChangeProfile(p.id);
                    setShowProfilePicker(false);
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 13 }}>
                      {p.meta.make} {p.meta.model}
                    </strong>
                    <div className="muted">{p.meta.platform ?? p.id}</div>
                  </div>
                  <span
                    className={`badge ${
                      p.meta.status === "verified"
                        ? "verified"
                        : p.meta.status === "base"
                        ? "compatible"
                        : "generic"
                    }`}
                  >
                    {p.meta.status}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Telemetry Cockpit */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div className="card-title">Steering Wheel</div>
          </div>
          <SteeringWheelSvg angleDeg={angleDeg} steerX={telemetry.output.left_stick_x} />
        </div>

        <div className="card">
          <div className="card-header">
            <div className="card-title">Pedals</div>
          </div>
          <div className="pedal-wrap">
            <div className="pedal-col">
              <span className="mono" style={{ fontSize: 13.5 }}>
                {brakeFrac}%
              </span>
              <div className="pedal-track">
                <div
                  className="pedal-fill"
                  style={{ height: `${brakeFrac}%`, background: "var(--red)" }}
                />
              </div>
              <span className="muted mono" style={{ fontSize: 12 }}>
                Brake {brakeBar.toFixed(1)} bar
              </span>
            </div>
            <div className="pedal-col">
              <span className="mono" style={{ fontSize: 13.5 }}>
                {gasFrac}%
              </span>
              <div className="pedal-track">
                <div
                  className="pedal-fill"
                  style={{ height: `${gasFrac}%`, background: "var(--green)" }}
                />
              </div>
              <span className="muted mono" style={{ fontSize: 12 }}>
                Gas {accelPct.toFixed(1)}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Live Outputs & Tap A */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">Live Buttons &amp; Outputs</div>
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
            <button className="btn btn-sm" onClick={handleTapA}>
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
        </div>

        <div className="chip-grid" style={{ marginBottom: 12 }}>
          {XBOX_BUTTONS.map((b) => {
            const on = telemetry.output.gamepad_buttons.includes(b.id);
            return (
              <span key={b.id} className={`chip ${on ? "on" : ""}`}>
                {b.label}
              </span>
            );
          })}
        </div>

        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="muted">Keyboard keys:</span>
            {telemetry.output.keyboard_keys.length === 0 ? (
              <span className="muted">None</span>
            ) : (
              telemetry.output.keyboard_keys.map((k) => (
                <span key={k} className="chip on">
                  {k}
                </span>
              ))
            )}
          </div>
          {activeDigital.length > 0 && (
            <div className="row" style={{ gap: 6 }}>
              <span className="muted">Car buttons pressed:</span>
              {activeDigital.map(([sig]) => (
                <span key={sig} className="badge generic">
                  {sig}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
