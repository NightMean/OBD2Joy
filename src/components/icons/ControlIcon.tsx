import type { Draw, IconState } from "./draw";
import { RULES } from "./rules";

const toggle: Draw = state => <svg viewBox="0 0 46 28" className={`toggle-icon${state?.on ? " on" : ""}`} strokeWidth="2.5">
  <rect x="2" y="3" width="42" height="22" rx="11"/><circle cx="13" cy="14" r="6.5" stroke="none"/>
</svg>;

/** Profiles come from many people, so the icon follows the words in the ID. */
export function ControlIcon({ id, state }: { id: string; state?: IconState }) {
  const draw = RULES.find(([words]) => words.test(id))?.[1] ?? toggle;
  return <span className="control-icon" aria-hidden="true">{draw(state, id)}</span>;
}
