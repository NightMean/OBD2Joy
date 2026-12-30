import { effectiveThreshold } from "../bindings";
import { isAxisRule } from "../controls";
import { controls as t } from "../locales/en/controls";
import { axisOutput, span } from "../response";
import type { BindingRule, SignalDefinition } from "../types";

interface Props {
  rule: BindingRule;
  signal: SignalDefinition;
  steering: boolean;
  reading: number | undefined;
}

/** The movement in the car from left to right, and what the game gets from bottom to top. */
export function ResponseGraph({ rule, signal, steering, reading }: Props) {
  const { centered, rest, full } = span(rule, signal, reading);
  // The curve shows the side that the wheel is on.
  const side = centered && (reading ?? 0) < 0 ? -1 : 1;
  const place = (value: number) => Math.max(0, Math.min(1, ((centered ? Math.abs(value) : value) - rest) / Math.max(1e-6, full - rest)));
  const threshold = effectiveThreshold(rule);
  // A key for the left side has negative angles, but the graph shows the travel to one side.
  const above = rule.mode === "threshold_high" || centered;
  const output = (value: number) => isAxisRule(rule) ? axisOutput(rule, signal, value)
    : +(above ? place(value) >= place(threshold) : place(value) <= place(threshold));
  const edge = place(threshold) * 300;
  const path = isAxisRule(rule)
    ? "M" + Array.from({ length: 61 }, (_, i) => `${i * 5} ${200 - output(side * (rest + (full - rest) * i / 60)) * 192}`).join("L")
    : above ? `M0 200H${edge}V8H300` : `M0 8H${edge}V200H300`;
  return <div className="response">
    <div>
      <svg viewBox="0 0 300 208" preserveAspectRatio="none" aria-hidden="true">
        <path className="lines" d="M0 8H300M0 104H300M0 200H300M0 8V200M150 8V200M300 8V200"/>
        <path className="curve" d={path}/>
      </svg>
      {reading !== undefined && <i style={{ left: `${place(reading) * 100}%`, top: `${(200 - output(reading) * 192) / 2.08}%` }}/>}
    </div>
    <span>{t.inGame}</span><span>{steering ? t.wheel : t.pedal}</span>
  </div>;
}
