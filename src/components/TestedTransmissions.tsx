import { vehicles } from "../locales/en/vehicles";
import type { ProfileMeta } from "../types";

export function TestedTransmissions({ meta }: { meta: ProfileMeta }) {
  const names = meta.tested_transmissions;
  if (!names?.length) return null;
  return (
    <div className="tested-transmissions">
      {names.length === 1 ? vehicles.testedTransmission : vehicles.testedTransmissions}
      {" · "}<strong>{names.join(", ")}</strong>
    </div>
  );
}
