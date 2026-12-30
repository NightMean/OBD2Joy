import { dashboard as t } from "../locales/en/dashboard";
import { ControllerIcon } from "./ControllerIcon";

export function PressAButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return <button type="button" className="btn press-a" disabled={disabled} onClick={onClick}>
    <ControllerIcon part="a"/><span><b>{t.pressA}</b><span>{t.pressAHint}</span></span>
  </button>;
}
