import { bindingAvailable } from "../bindings";
import { controlsOf } from "../controls";
import { targetLabel } from "../keyLabels";
import { controls as controlText } from "../locales/en/controls";
import { vehicles as t } from "../locales/en/vehicles";
import type { BindingPreset, SignalProbeResult, VehicleProfile } from "../types";

interface Props {
  profile: VehicleProfile;
  layout?: BindingPreset;
  probes?: SignalProbeResult[];
}

/** The switches and levers that the car answered for, with their keys. */
export function AdditionalInputs({ profile, layout, probes }: Props) {
  const others = controlsOf(profile).filter(c => c.kind === "gear" || c.kind === "other");
  if (!others.length) return null;
  return (
    <section className="additional-inputs">
      <strong>{t.additional}</strong>
      <ul>
        {others.map(control => {
          const answers = probes?.filter(p => control.signals.includes(p.signal)) ?? [];
          const responded = answers.some(p => p.responded);
          const keys = layout?.bindings.filter(b => b.enabled && control.signals.includes(b.signal) && bindingAvailable(profile, b)) ?? [];
          return <li key={control.id}>
            <strong>{control.name}</strong>
            <span className={responded ? "responded" : "muted"}>{!answers.length ? t.untested : responded ? t.responded : t.unavailable}</span>
            <span className="muted">{!keys.length ? t.noKey : keys.length > 2 ? controlText.keys(keys.length) : keys.map(b => targetLabel(b.target)).join(", ")}</span>
          </li>;
        })}
      </ul>
    </section>
  );
}
