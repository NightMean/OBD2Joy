import { ChevronDown, Gamepad2, Ruler } from "lucide-react";
import { calibration } from "../locales/en/calibration";
import { dashboard as t } from "../locales/en/dashboard";
import type { CalibrationTarget } from "../pages/DashboardPage";
import { Menu } from "./Menu";

/** Only a stick or a trigger can be calibrated, so a layout with keys has no button. */
export function CalibrateMenu({ wheel, pedals, onSelect }: { wheel: boolean; pedals: boolean; onSelect: (target: CalibrationTarget) => void }) {
  if (!wheel && !pedals) return null;
  return <Menu label={calibration.open} align="end" button={<><Ruler size={17}/><span className="wide-only">{calibration.open}</span><ChevronDown size={17}/></>}>
    {close => <>
      {wheel && <button type="button" role="menuitem" onClick={() => { close(); onSelect("wheel"); }}>{calibration.wheel}</button>}
      {pedals && <button type="button" role="menuitem" onClick={() => { close(); onSelect("pedals"); }}>{calibration.pedals}</button>}
    </>}
  </Menu>;
}

export function PressAButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return <button type="button" className="btn press-a" disabled={disabled} onClick={onClick}>
    <Gamepad2 size={17}/><span><b>{t.pressA}</b><span>{t.pressAHint}</span></span>
  </button>;
}
