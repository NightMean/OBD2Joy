import { bindingAvailable, positions } from "../bindings";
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
  if (signal.kind === "selector") return vehicles.unavailable;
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
          const choices = positions(signal);
          const current = choices.find(p => p.value === telemetry?.signals[id]);
          const status = telemetry ? current?.label ?? reading(id, signal, telemetry)
            : !probe ? vehicles.untested : probe.responded ? vehicles.responded : vehicles.unavailable;
          const targets = choices.length && !current
            ? vehicles.mappedPositions(new Set(preset?.bindings
                .filter(b => b.enabled && b.signal === id && bindingAvailable(profile, b))
                .map(b => b.position)).size, choices.length)
            : targetLabels(profile, preset, id, current?.id);
          return <li key={id}>
            <strong>{friendlySignalName(profile, id)}</strong>
            <span className={current || telemetry?.digital_signals[id] || probe?.responded ? "responded" : "muted"}>{status}</span>
            <span className="muted">{targets}</span>
          </li>;
        })}
      </ul>
    </section>
  );
}
