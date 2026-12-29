import { targetLabel } from "../keyLabels";
import type { Control, Part } from "../controls";
import { gearSymbol, positionLabel } from "../controls";
import type { BindingRule, SelectorPosition } from "../types";

interface Point { x: number; y: number; labelX: number; labelY: number; keyX?: number }
interface Gate { points: Map<string, Point>; path: string; viewBox: string; plate: { x: number; y: number; width: number; height: number } }

/** An H pattern for a manual gearbox, else one line with M, + and − beside it. */
function gateOf(positions: SelectorPosition[]): Gate {
  const symbols = positions.map(gearSymbol), points = new Map<string, Point>();
  const at = (symbol: string) => positions[symbols.indexOf(symbol)]?.id;
  const numbers = symbols.filter(s => /^[1-7]$/.test(s)).map(Number);

  if (numbers.length >= 3 && symbols.every(s => /^[1-7RN]$/.test(s))) {
    const columns = Math.ceil(Math.max(...numbers) / 2), column = (i: number) => 62 + 42 * i;
    const put = (symbol: string, x: number, y: number) => {
      const id = at(symbol);
      if (id) points.set(id, { x, y, labelX: x, labelY: y < 108 ? 24 : 192 });
    };
    for (const n of numbers) put(String(n), column(Math.ceil(n / 2) - 1), n % 2 ? 62 : 154);
    // Reverse takes the free place of an odd last gear.
    const free = Math.max(...numbers) % 2 === 1;
    const reverse = column(free ? columns - 1 : columns);
    put("R", reverse, 154);
    const neutral = at("N");
    if (neutral) points.set(neutral, { x: column(Math.min(1, columns - 1)), y: 108, labelX: 22, labelY: 108 });
    const end = at("R") && !free ? column(columns) : column(columns - 1);
    const rails = Array.from({ length: columns }, (_, i) => `M${column(i)} 62V${i === columns - 1 && free && !at("R") ? 108 : 154}`).join("");
    return {
      points, path: `${rails}M62 108H${end}${end > column(columns - 1) ? "V154" : ""}`,
      viewBox: `10 0 ${end - 62 + 104} 216`, plate: { x: 36, y: 36, width: end - 62 + 52, height: 144 },
    };
  }

  const hasManual = !!at("M") && (!!at("+") || !!at("−"));
  const line = positions.filter((_, i) => !hasManual || !["M", "+", "−"].includes(symbols[i]));
  const step = Math.min(41, 164 / Math.max(1, line.length - 1)), y = (i: number) => 108 + (i - (line.length - 1) / 2) * step;
  line.forEach((p, i) => points.set(p.id, { x: 106, y: y(i), labelX: 60, labelY: y(i), keyX: 20 }));
  const bottom = y(line.length - 1);
  let path = `M106 ${y(0)}V${bottom}`;
  if (hasManual) {
    const drive = points.get(at("D") ?? "")?.y ?? bottom;
    const middle = Math.min(Math.max(drive, 67), 149);
    points.set(at("M")!, { x: 158, y: middle, labelX: 202, labelY: middle, keyX: 248 });
    if (at("+")) points.set(at("+")!, { x: 158, y: middle - 41, labelX: 204, labelY: middle - 41, keyX: 248 });
    if (at("−")) points.set(at("−")!, { x: 158, y: middle + 41, labelX: 204, labelY: middle + 41, keyX: 248 });
    path += `M106 ${middle}H158M158 ${at("+") ? middle - 41 : middle}V${at("−") ? middle + 41 : middle}`;
  }
  return { points, path, viewBox: hasManual ? "-14 0 292 216" : "-14 0 166 216", plate: { x: 78, y: 2, width: hasManual ? 108 : 56, height: 212 } };
}

interface Props {
  control: Control;
  positions: SelectorPosition[];
  current?: SelectorPosition;
  keys: { part: Part; rule?: BindingRule; sent: boolean }[];
}

export function GearGate({ control, positions, current, keys }: Props) {
  const { points, path, viewBox, plate } = gateOf(positions);
  const knob = current && points.get(current.id);
  return <svg viewBox={viewBox} aria-hidden="true">
    <defs><radialGradient id="gear-knob" cx=".35" cy=".3"><stop offset="0" stopColor="#5b606e"/><stop offset="1" stopColor="#1a1c22"/></radialGradient></defs>
    <rect className="gate-plate" {...plate} rx="24"/>
    <path className="gate-edge" d={path}/><path className="gate-slot" d={path}/>
    {positions.map(p => {
      const point = points.get(p.id)!;
      const key = keys.find(k => k.part.position === p.id && k.rule);
      const label = key?.rule && targetLabel(key.rule.target, true);
      const half = label ? Math.max(15, label.length * 4.6 + 7) : 0;
      const name = positionLabel(control, p);
      return <g key={p.id}>
        <text className={`gate-label${current?.id === p.id ? " on" : ""}`} x={point.labelX} y={point.labelY}
          textLength={name.length > 5 ? 52 : undefined} lengthAdjust="spacingAndGlyphs">{name}</text>
        {label && point.keyX !== undefined && <g className={`gate-key${key!.sent ? " sent" : ""}`} transform={`translate(${point.keyX} ${point.labelY})`}>
          <rect x={-half} y="-13" width={2 * half} height="26" rx="6"/><text>{label}</text>
        </g>}
      </g>;
    })}
    {knob && <g className="gate-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}>
      <circle r="19" fill="url(#gear-knob)" stroke="var(--accent)" strokeWidth="3"/><circle r="5" fill="var(--accent)"/>
    </g>}
  </svg>;
}
