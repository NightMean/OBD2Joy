import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Ruler, Trash2 } from "lucide-react";
import { targetKey, useCapture } from "../capture";
import { assign, isAxisRule, isSent, partsOf, rulesFor, sharedWith, steerWithKeys, steerWithStick, type Control, type Part } from "../controls";
import { BUTTON_LABELS, keyLabel, targetLabel, targetTitle } from "../keyLabels";
import { calibration as calibrationText } from "../locales/en/calibration";
import { controls as t } from "../locales/en/controls";
import type { BindingPreset, BindingTarget, GamepadAxis, GamepadButton, PlatformCapabilities, TelemetrySnapshot, VehicleProfile } from "../types";
import { KeyCap } from "./KeyCap";

const STICKS: GamepadAxis[] = ["left_stick_x", "right_stick_x", "left_stick_y", "right_stick_y"];
const TRIGGERS: GamepadAxis[] = ["left_trigger", "right_trigger"];

export interface KeyRequest {
  control: Control;
  /** Without a part, the window lists all parts of the control and starts with the first. */
  part?: string;
  /** 0 for the first key of the part, 1 for the second. */
  index: number;
  anchor: HTMLElement;
}

interface Props {
  request: KeyRequest;
  profile: VehicleProfile;
  controls: Control[];
  layout: BindingPreset;
  telemetry: TelemetrySnapshot;
  capabilities: PlatformCapabilities | null;
  onChange: (layout: BindingPreset) => void;
  onCalibrate?: (control: Control) => void;
  onCapture: (active: boolean) => void;
  onClose: () => void;
}

/** A small window beside a key. It stays open after each change and records a key only after a click on the box. */
export function KeyPopup({ request, profile, controls, layout, telemetry, capabilities, onChange, onCalibrate, onCapture, onClose }: Props) {
  const { control, anchor } = request;
  const parts = partsOf(profile, control, layout);
  // The steering gets two parts when it switches from a stick to keys. Then both are listed.
  const list = parts.length > 1 && !parts.some(p => p.key === request.part);
  const [chosen, setChosen] = useState({ part: request.part ?? parts[0].key, index: request.index });
  const [issue, setIssue] = useState("");
  const [recording, setRecording] = useState(false);
  const box = useRef<HTMLElement>(null);

  // The parts of the steering change when it switches between a stick and keys.
  const part: Part | undefined = parts.find(p => p.key === chosen.part) ?? parts[0];
  const rule = part && rulesFor(layout, part)[chosen.index];
  const steering = control.kind === "steering";
  const analog = profile.signals[control.signals[0]].kind === "analog";
  const gamepad = !!capabilities?.supports_gamepad;
  // While the output is on, the virtual controller and the sent keys would answer for the user.
  const listening = recording && !!part && !telemetry.live;

  const finish = (next: BindingPreset) => {
    onChange(next);
    setRecording(false);
    const changed = part && rulesFor(next, part)[chosen.index];
    const shared = changed ? sharedWith(profile, controls, next, changed) : [];
    setIssue(shared.length ? t.alsoUsedBy(shared) : "");
  };
  const choose = (target: BindingTarget | null) => {
    if (!part) return;
    if (steering && target?.type === "gamepad_axis") finish(steerWithStick(layout, profile, part.signal, target));
    else finish(assign(layout, profile, part, chosen.index, target));
  };

  useCapture({
    active: listening, allowAxis: analog, capabilities,
    onTarget: choose,
    onCancel: () => setRecording(false),
    onUnsupported: code => setIssue(t.unsupportedKey(keyLabel(code))),
  });
  useEffect(() => {
    onCapture(listening);
    return () => onCapture(false);
  }, [listening, onCapture]);

  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchor, onClose]);

  // Below the key or above it. A tall control has it on the right, or in the middle if there is no space. Always inside the window.
  useLayoutEffect(() => {
    const element = box.current!, a = anchor.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = element;
    const inside = (value: number, max: number) => Math.max(10, Math.min(max - 10, value));
    const tall = a.height > 150;
    const over = tall && a.width > w && a.right + 8 + w > window.innerWidth - 10;
    const left = tall && !over ? a.right + 8 : a.left + a.width / 2 - w / 2;
    const below = a.bottom + 8;
    const top = over ? a.top + a.height / 2 - h / 2 : tall ? a.top : below + h > window.innerHeight - 10 ? a.top - h - 8 : below;
    element.style.left = `${inside(left, window.innerWidth - w)}px`;
    element.style.top = `${inside(top, window.innerHeight - h)}px`;
  });

  const cap = (target: BindingTarget, label: string) => {
    const current = !!rule && targetKey(rule.target) === targetKey(target);
    return <button key={targetKey(target)} type="button" className={`cap${current ? " chosen" : ""}`} aria-pressed={current} onClick={() => choose(target)}>{label}</button>;
  };
  const axes = steering ? STICKS : [...TRIGGERS, ...STICKS];
  const usesKeys = steering && !part?.modes.includes("bipolar_axis");
  const key = rule?.target.type === "keyboard_key" ? targetLabel(rule.target) : undefined;
  const recorder = <button type="button" className={`key-record${listening ? " on" : ""}`} aria-pressed={listening} disabled={telemetry.live}
    onClick={() => { setIssue(""); setRecording(!recording); }}>
    <span role="status">{telemetry.live ? t.stopToRecord : listening ? t.pressKey : key ? <><kbd className="cap">{key}</kbd>{t.recordAgain}</> : t.record}</span>
  </button>;
  const canCalibrate = !!onCalibrate && analog && control.kind !== "other";
  const whyNot = !canCalibrate ? undefined : telemetry.live ? calibrationText.stopFirst : rule && isAxisRule(rule) ? undefined : calibrationText.onlyAxis;

  const title = part && parts.length > 1 && !list && !steering ? `${control.name}, ${part.label}` : control.name;
  return (
    <section ref={box} className={`key-popup${list ? " wide" : ""}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <div className="key-columns">
        {list && <ul className="key-list">
          {parts.map(p => {
            const first = rulesFor(layout, p)[0];
            return <li key={p.key}>
              <button type="button" aria-pressed={part === p} aria-label={t.changeKey(`${control.name} ${p.label}`, first ? targetTitle(first.target) : t.noKey)}
                onClick={() => { setIssue(""); setRecording(false); setChosen({ part: p.key, index: 0 }); }}>
                <span>{p.label}</span>
                <KeyCap rule={first} name={p.label} short sent={!!first && isSent(profile, telemetry, first)}/>
              </button>
            </li>;
          })}
        </ul>}
        {part && <div className="key-choice">
          {steering && !usesKeys ? <div className="key-group"><span>{t.keysOnOff}</span>
            <button type="button" className="cap" onClick={() => {
              onChange(steerWithKeys(layout, profile, part.signal, "KeyA", "KeyD"));
              setChosen({ part: `${part.signal}:left`, index: 0 });
            }}>{t.twoKeys("A", "D")}</button></div>
            : <div className="key-group">{list && !steering && <span>{t.keyFor(part.label)}</span>}{recorder}</div>}
          {issue && <p role="alert" className="key-issue">{issue}</p>}
          {analog && gamepad && <div className="key-group">
            <span>{steering ? t.followsWheel : t.followsPedal}</span>
            <div className="cap-pairs">{axes.map(axis => cap({ type: "gamepad_axis", axis }, targetLabel({ type: "gamepad_axis", axis })))}</div>
          </div>}
          {gamepad && (!steering || usesKeys) && <div className="key-group">
            <span>{t.buttons}</span>
            <div className="cap-grid">
              {(Object.keys(BUTTON_LABELS) as GamepadButton[]).map(button => cap({ type: "gamepad_button", button }, BUTTON_LABELS[button].replace("D-pad ", "")))}
            </div>
          </div>}
        </div>}
      </div>
      <div className="key-actions">
        {part && rule && <button type="button" className="btn btn-sm" onClick={() => choose(null)}><Trash2 size={15}/>{t.clear}</button>}
        {canCalibrate &&
          <button type="button" className="btn btn-sm" disabled={!!whyNot} aria-describedby={whyNot && "why-not"} onClick={() => onCalibrate!(control)}><Ruler size={15}/>{calibrationText.open}</button>}
        <button type="button" className="btn btn-sm close" onClick={onClose}>{t.close}</button>
      </div>
      {whyNot && <p id="why-not" className="key-why">{whyNot}</p>}
    </section>
  );
}
