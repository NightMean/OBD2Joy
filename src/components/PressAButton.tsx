import { Gamepad2 } from "lucide-react";
import { dashboard as t } from "../locales/en/dashboard";

export function PressAButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return <button type="button" className="btn press-a" disabled={disabled} onClick={onClick}>
    <Gamepad2 size={17}/><span><b>{t.pressA}</b><span>{t.pressAHint}</span></span>
  </button>;
}
