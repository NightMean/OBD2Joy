import { friendlySignalName, targetLabels } from "../controlLabels";
import type { BindingPreset, SignalProbeResult, TelemetrySnapshot, VehicleProfile } from "../types";

interface Props {
  profile: VehicleProfile;
  preset?: BindingPreset;
  probes?: SignalProbeResult[];
  readings?: TelemetrySnapshot["digital_signals"];
}

export function VehicleButtons({ profile, preset, probes, readings }: Props) {
  const buttons = Object.entries(profile.signals).filter(([, s]) => s.enabled && s.kind === "digital");
  if (!buttons.length) return null;

  return (
    <section className="vehicle-buttons">
      <div className="row">
        <strong>Buttons and switches</strong>
        <span className="muted">Map in Controls → Add Binding</span>
      </div>
      <ul>
        {buttons.map(([id]) => {
          const value = readings?.[id];
          const probe = probes?.find(item => item.signal === id);
          const status = readings
            ? value === undefined ? "No reading" : value ? "On" : "Off"
            : !probe ? "Not tested" : probe.responded ? "Responded" : "No reading";
          return <li key={id}>
            <strong>{friendlySignalName(profile, id)}</strong>
            <span className={value || probe?.responded ? "responded" : "muted"}>{status}</span>
            <span className="muted">{targetLabels(preset, id)}</span>
          </li>;
        })}
      </ul>
    </section>
  );
}
