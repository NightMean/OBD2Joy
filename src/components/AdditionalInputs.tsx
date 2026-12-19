import { friendlySignalName, targetLabels } from "../controlLabels";
import { vehicles } from "../locales/en/vehicles";
import type { BindingPreset, SignalDefinition, SignalProbeResult, TelemetrySnapshot, VehicleProfile } from "../types";

interface Props {
  profile: VehicleProfile;
  preset?: BindingPreset;
  probes?: SignalProbeResult[];
  telemetry?: TelemetrySnapshot;
}

function reading(id: string, signal: SignalDefinition, telemetry: TelemetrySnapshot) {
  if (signal.kind === "digital") {
    const value = telemetry.digital_signals[id];
    return value === undefined ? vehicles.unavailable : value ? vehicles.on : vehicles.off;
  }
  const value = telemetry.signals[id];
  if (value === undefined) return vehicles.unavailable;
  return [Number(value.toFixed(2)), signal.range?.unit].join(" ").trim();
}

export function AdditionalInputs({ profile, preset, probes, telemetry }: Props) {
  const inputs = Object.entries(profile.signals).filter(([id, signal]) =>
    signal.enabled && !(signal.kind === "analog" && ["steering_angle", "brake", "accelerator", "clutch"].includes(id)));
  if (!inputs.length) return null;

  return (
    <section className="additional-inputs">
      <div className="row">
        <strong>{vehicles.additional}</strong>
        <span className="muted">{vehicles.mapInputs}</span>
      </div>
      <ul>
        {inputs.map(([id, signal]) => {
          const probe = probes?.find(item => item.signal === id);
          const status = telemetry ? reading(id, signal, telemetry)
            : !probe ? vehicles.untested : probe.responded ? vehicles.responded : vehicles.unavailable;
          return <li key={id}>
            <strong>{friendlySignalName(profile, id)}</strong>
            <span className={telemetry?.digital_signals[id] || probe?.responded ? "responded" : "muted"}>{status}</span>
            <span className="muted">{targetLabels(preset, id)}</span>
          </li>;
        })}
      </ul>
    </section>
  );
}
