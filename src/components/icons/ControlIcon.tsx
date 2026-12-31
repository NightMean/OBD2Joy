import { kindOf } from "../../controlKinds";
import type { Draw, IconState } from "./draw";
import { DRAWINGS } from "./drawings";

const toggle: Draw = state => <svg viewBox="0 0 46 28" className={`toggle-icon${state?.on ? " on" : ""}`} strokeWidth="2.5">
  <rect x="2" y="3" width="42" height="22" rx="11"/><circle cx="13" cy="14" r="6.5" stroke="none"/>
</svg>;

export function ControlIcon({ id, state }: { id: string; state?: IconState }) {
  const { name } = kindOf(id), draw = name ? DRAWINGS[name] : toggle;
  return <span className="control-icon" aria-hidden="true">{draw(state, id)}</span>;
}
