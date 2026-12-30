import type { MouseEvent } from "react";
import { targetLabel, targetTitle } from "../keyLabels";
import { controls as t } from "../locales/en/controls";
import type { BindingRule } from "../types";

interface Props {
  rule?: BindingRule;
  /** The control that this key belongs to. */
  name: string;
  sent?: boolean;
  short?: boolean;
  /** Another text for the key, such as the direction of a stick. */
  label?: string;
  open?: boolean;
  shared?: string;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
}

/** The key, button or axis of a control. With no key, it shows a plus. */
export function KeyCap({ rule, name, sent, short, label, open, shared, onClick }: Props) {
  const text = rule ? label ?? targetLabel(rule.target, short) : "+";
  const className = ["cap", !rule && "none", sent && "sent", open && "open", rule && !rule.enabled && "unused", shared && "shared"].filter(Boolean).join(" ");
  const title = shared ?? (rule && targetTitle(rule.target));
  if (!onClick) return <span className={className} title={title}>{text}</span>;
  return <button type="button" className={className} title={title} aria-label={t.changeKey(name, rule ? targetTitle(rule.target) : t.noKey)}
    onClick={onClick}>{text}</button>;
}
