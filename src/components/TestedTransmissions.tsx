import { vehicles } from "../locales/en/vehicles";
import type { ProfileMeta } from "../types";

export function TestedTransmissions({ meta }: { meta: ProfileMeta }) {
  const names = meta.tested_transmissions;
  if (!names?.length) return null;
  return (
    <div className="kv-item">
      <span className="kv-label">{names.length === 1 ? vehicles.testedTransmission : vehicles.testedTransmissions}</span>
      <span className="kv-value">{names.join(", ")}</span>
    </div>
  );
}
