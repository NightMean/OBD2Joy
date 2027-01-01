import { TipEditor } from "./TipEditor";
import { useState } from "react";
import { Copy, Download, Plus } from "lucide-react";
import { api } from "../api";
import { Toast, type Notice } from "./Toast";
import { discovery as t } from "../locales/en/discovery";
import type { SignalDefinition, SnifferDiffEvent, VehicleTip, VehicleProfile } from "../types";
import guide from "../../docs/LLM-MAPPING-PROMPT.md?raw";

/** The parts of a new profile that must survive a visit to another page. */
export interface ProfileDraft {
  make: string;
  model: string;
  signals: VehicleProfile["signals"];
  tips: VehicleTip[];
}

interface Props {
  draft: ProfileDraft;
  onDraftChange: (patch: Partial<ProfileDraft>) => void;
  passive: boolean;
  tx: string;
  rx: string;
  filter: string;
  mask: string;
  readings: SnifferDiffEvent[];
  disabled: boolean;
}

function slug(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

/** One filter covers the whole profile, so widen it when it would hide an added message. */
function passiveFilter(signals: ProfileDraft["signals"], filter: string, mask: string) {
  const ids = Object.values(signals).flatMap(s => s.source.type === "passive_can" ? [s.source.can_id] : []);
  const entered = { passive_can_filter: filter.trim(), passive_can_mask: mask.trim() };
  const hex = (value: string) => parseInt(value, 16);
  if (!ids.length || !entered.passive_can_filter || !entered.passive_can_mask ||
      ids.every(id => ((hex(id) ^ hex(filter)) & hex(mask)) === 0)) return entered;
  const different = ids.reduce((bits, id) => bits | (hex(id) ^ hex(ids[0])), 0);
  const width = ids[0].length;
  const common = (width === 8 ? 0x1fffffff : 0x7ff) & ~different;
  const text = (value: number) => value.toString(16).toUpperCase().padStart(width, "0");
  return { passive_can_filter: text(hex(ids[0]) & common), passive_can_mask: text(common) };
}

export function ProfileBuilder({ draft: { make, model, signals, tips }, onDraftChange, passive, tx, rx, filter, mask, readings, disabled }: Props) {
  const [label, setLabel] = useState("");
  const [source, setSource] = useState("");
  const [byte, setByte] = useState("0");
  const [bit, setBit] = useState("0");
  const [analog, setAnalog] = useState(false);
  const [low, setLow] = useState(false);
  const [min, setMin] = useState("0");
  const [max, setMax] = useState("255");
  const [message, setMessage] = useState<Notice>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const ids = [...new Set(readings.map(r => r.source_id))];
  const sample = readings.find(r => r.source_id === source) ?? readings[0];
  const entries = Object.entries(signals);
  const mixed = entries.some(([,s]) => (s.source.type === "passive_can") !== passive);

  function add() {
    setError(""); setMessage(undefined);
    const key = slug(label);
    const id = sample?.source_id.split("0x")[1];
    if (!key || Object.hasOwn(signals, key) || !id || !byte || !Number.isInteger(+byte) ||
        +byte < 0 || +byte >= sample.bytes.length || (analog
          ? !min || !max || !(+min >= 0 && +max <= 255 && +min < +max)
          : !bit || !Number.isInteger(+bit) || +bit < 0 || +bit > 7)) {
      return setError(t.invalid);
    }
    // One frame is faster to read. It holds four data bytes, or the first three of a longer reply.
    // A module number in the address, such as 6F1:12, takes the place of one byte.
    const unit = tx.includes(":") ? 1 : 0;
    const firstFrame = sample.bytes.length + unit <= 4 || +byte + unit < 3;
    const signal: SignalDefinition = {
      label: label.trim(), enabled: true, priority: "high", kind: analog ? "analog" : "digital",
      source: passive ? { type: "passive_can", can_id: id }
        : { type: "uds", tx, rx, service: "22", id, expected_frames: firstFrame ? 1 : 0 },
      decode: analog
        ? { type: "numeric", byte_offset: +byte, byte_length: 1, bit_shift: 0, signed: false, endian: "big", scale: 1, bias: 0, sign_negative_val: 1 }
        : { type: "bitmask", byte_index: +byte, bit_mask: 1 << +bit, active_low: low },
      ...(analog && { range: { min: +min, max: +max, rest: +min } }),
    };
    onDraftChange({ signals: { ...signals, [key]: signal } });
    setLabel("");
  }

  async function share(copy: boolean) {
    setError(""); setMessage(undefined);
    if (!slug(make) || !slug(model)) return setError(t.name);
    // Eight-digit addresses need the 29-bit protocol. Before an input is added, use the entered address.
    const read = entries[0]?.[1].source;
    const address = read?.type === "uds" ? read.tx : read?.type === "passive_can" ? read.can_id
      : passive ? filter || mask : tx;
    const draft: VehicleProfile = {
      schema_version: 1, min_app_version: "0.1.0", id: slug(make) + "/" + slug(model),
      meta: { make: make.trim(), model: model.trim(), status: "community", contributors: [], tips: copy ? [] : tips },
      identification: { vin_wmi: [], vin_regex: [], ecu_fingerprints: [] },
      transport: { protocol: address.trim().split(":")[0].length === 8 ? "iso15765_29bit_500k" : "iso15765_11bit_500k",
        mode: passive ? "passive_can" : "uds_poll",
        adaptive_timing: "ATAT2", st_timeout_hex: "19", low_priority_every_n: 5,
        ...(passive ? passiveFilter(signals, filter, mask) : { passive_can_filter: "", passive_can_mask: "" }) },
      signals,
    };
    setSaving(true);
    try {
      if (copy) {
        const prompt = guide.split("```text")[1].split("```")[0]
          .replace("<INSERT MAKE, MODEL, YEAR, ENGINE/TRIM>", make.trim() + " " + model.trim());
        await navigator.clipboard.writeText(prompt + "\nMy current profile draft:\n" + JSON.stringify(draft, null, 2));
        setMessage({ text: t.copied });
      } else {
        const path = await api.exportVehicleProfile(draft);
        if (path) setMessage({ text: t.exported(path), file: true });
      }
    } catch (e) { setError(copy ? t.clipboard : String(e)); }
    finally { setSaving(false); }
  }

  return <section className="card" style={{ display: "grid", gap: 14 }}>
    <div className="card-title">{t.title}</div>
    <p className="muted">{t.intro}</p>
    <div className="grid-2">
      <label className="field">{t.make}<input type="text" value={make} onChange={e => onDraftChange({ make: e.target.value })} /></label>
      <label className="field">{t.model}<input type="text" value={model} onChange={e => onDraftChange({ model: e.target.value })} /></label>
    </div>
    {entries.map(([key, signal]) => <div key={key} className="row">
      <strong>{signal.label}</strong><span className="muted">{signal.kind}</span>
      <button className="btn btn-sm" disabled={tips.some(tip => tip.signal === key)} onClick={() => {
        const next = { ...signals }; delete next[key]; onDraftChange({ signals: next });
      }}>{t.remove}</button>
    </div>)}
    {mixed ? <div className="alert warn">{t.separate}</div> : disabled || !sample ?
      <p className="muted">{t.watch}</p> : <>
      <div className="row" style={{ alignItems: "end" }}>
        <label className="field">{t.source}<select value={sample.source_id} onChange={e => setSource(e.target.value)}>
          {ids.map(id => <option key={id}>{id}</option>)}
        </select></label>
        <label className="field">{t.input}<input type="text" value={label} onChange={e => setLabel(e.target.value)} /></label>
        <label className="field">{t.type}<select value={analog ? "axis" : "button"} onChange={e => setAnalog(e.target.value === "axis")}>
          <option value="button">{t.button}</option><option value="axis">{t.axis}</option>
        </select></label>
      </div>
      <div className="row" style={{ alignItems: "end" }}>
        <label className="field">{t.byte}<input type="number" min={0} max={sample.bytes.length - 1} value={byte} onChange={e => setByte(e.target.value)} /></label>
        {analog ? <>
          <label className="field">{t.min}<input type="number" min={0} max={255} value={min} onChange={e => setMin(e.target.value)} /></label>
          <label className="field">{t.max}<input type="number" min={0} max={255} value={max} onChange={e => setMax(e.target.value)} /></label>
        </> : <>
          <label className="field">{t.bit}<input type="number" min={0} max={7} value={bit} onChange={e => setBit(e.target.value)} /></label>
          <label className="toggle"><input type="checkbox" checked={low} onChange={e => setLow(e.target.checked)} />{t.inverted}</label>
        </>}
        <button className="btn" onClick={add}><Plus size={14}/>{t.add}</button>
      </div>
      <p className="muted">{t.inputHint}</p>
    </>}
    <TipEditor signals={signals} tips={tips} onChange={tips => onDraftChange({ tips })} />
    {!entries.length && <span className="muted">{t.empty}</span>}
    <div className="row">
      <button className="btn" disabled={saving || mixed} onClick={() => share(true)}><Copy size={14}/>{t.prompt}</button>
      <button className="btn btn-primary" disabled={saving || mixed} onClick={() => share(false)}>
        <Download size={14}/>{entries.length ? t.export : t.template}
      </button>
    </div>
    {error && <div role="alert" className="alert err">{error}</div>}
    <Toast notice={message} onChange={setMessage}/>
  </section>;
}
