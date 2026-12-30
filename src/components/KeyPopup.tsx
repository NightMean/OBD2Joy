import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { Ruler, Trash2 } from "lucide-react";
import { targetKey, useCapture } from "../capture";
import { assign, isAxisRule, isSent, mappedTo, onlyFor, partsOf, rulesFor, sharedWith, steerWithKeys, steerWithStick, steerWithTriggers, turnOn, type Control, type Part } from "../controls";
import { BUTTON_LABELS, keyLabel, targetLabel, targetTitle } from "../keyLabels";
import { calibration as calibrationText } from "../locales/en/calibration";
import { controls as t } from "../locales/en/controls";
import type { BindingPreset, BindingTarget, GamepadAxis, GamepadButton, PlatformCapabilities, TelemetrySnapshot, VehicleProfile } from "../types";
import { ControllerIcon, hasIcon } from "./ControllerIcon";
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

const Heading = ({ name, hint }: { name: string; hint: string }) => <div className="key-heading"><b>{name}</b><span>{hint}</span></div>;

/** A small window beside a key. It stays open after each change and records a key only after a click on the box. */
export function KeyPopup({ request, profile, controls, layout, telemetry, capabilities, onChange, onCalibrate, onCapture, onClose }: Props) {
  const { control, anchor } = request;
  const parts = partsOf(profile, control, layout);
  // The steering gets two parts when it switches from a stick to keys. Then both are listed.
  const list = parts.length > 1 && !parts.some(p => p.key === request.part);
  const [chosen, setChosen] = useState({ part: request.part ?? parts[0].key, index: request.index });
  const [issue, setIssue] = useState("");
  const [recording, setRecording] = useState(false);
  const [tip, setTip] = useState<{ text: string; left: number; top: number }>();
  const box = useRef<HTMLElement>(null);

  // The parts of the steering change when it switches between a stick and keys.
  const part: Part | undefined = parts.find(p => p.key === chosen.part) ?? parts[0];
  const rule = part && rulesFor(layout, part)[chosen.index];
  const steering = control.kind === "steering";
  const analog = profile.signals[control.signals[0]].kind === "analog";
  const gamepad = !!capabilities?.supports_gamepad;
  const [source, setSource] = useState<"keyboard" | "controller">(
    (rule ? rule.target.type !== "keyboard_key" : analog) ? "controller" : "keyboard");
  // While the output is on, the virtual controller and the sent keys would answer for the user.
  const listening = recording && !!part && !telemetry.live;

  const finish = (next: BindingPreset) => {
    onChange(next);
    setRecording(false);
    setIssue("");
    setTip(undefined);
  };
  const choose = (target: BindingTarget | null) => {
    if (!part) return;
    if (target) setSource(target.type === "keyboard_key" ? "keyboard" : "controller");
    if (steering && target?.type === "gamepad_axis" && !TRIGGERS.includes(target.axis)) finish(steerWithStick(layout, profile, part.signal, target));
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

  const shared = rule ? sharedWith(profile, controls, layout, rule) : [];
  const cap = (target: BindingTarget, label: ReactNode) => {
    const current = !!rule && targetKey(rule.target) === targetKey(target);
    const names = current || !part ? [] : mappedTo(profile, controls, layout, control, part, target);
    const text = names.length ? t.mappedTo(names) : undefined;
    const showTip = (e: SyntheticEvent<HTMLElement>) => {
      if (!text) return;
      const key = e.currentTarget.getBoundingClientRect(), popup = box.current!.getBoundingClientRect();
      setTip({ text, top: key.top - 6, left: Math.max(popup.left + 110, Math.min(popup.right - 110, key.left + key.width / 2)) });
    };
    const hide = () => setTip(undefined);
    return <button key={targetKey(target)} type="button" className={`cap${current ? (rule.enabled ? " chosen" : " unused") : text ? " used" : ""}${current && shared.length ? " twice" : ""}`}
      aria-pressed={current} aria-label={targetLabel(target)} aria-description={text} onClick={() => choose(target)}
      onMouseEnter={showTip} onMouseLeave={hide} onFocus={showTip} onBlur={hide}>{label}</button>;
  };
  // With a stick, one choice covers both sides. With keys or triggers, each side has its own.
  const wholeWheel = part?.side === "both";
  const chooseBoth = (next: BindingPreset) => {
    finish(next);
    setChosen({ part: `${part.signal}:left`, index: 0 });
  };
  const recorder = <button type="button" className={`key-record${listening ? " on" : ""}`} aria-pressed={listening} disabled={telemetry.live}
    onClick={() => { setIssue(""); setRecording(!recording); }}>
    <span role="status">{telemetry.live ? t.stopToRecord : listening ? t.pressKey : t.record}</span>
  </button>;
  const show = (next: typeof source) => { setIssue(""); setRecording(false); setTip(undefined); setSource(next); };
  const pick = (p: Part) => {
    const first = rulesFor(layout, p)[0];
    show(!first ? source : first.target.type === "keyboard_key" ? "keyboard" : "controller");
    setChosen({ part: p.key, index: 0 });
  };
  const canCalibrate = !!onCalibrate && gamepad && source === "controller" && analog && control.kind !== "other";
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
                onClick={() => pick(p)}>
                <span>{p.label}</span>
                <KeyCap rule={first} name={p.label} short sent={!!first && isSent(profile, telemetry, first)}/>
              </button>
            </li>;
          })}
        </ul>}
        {part && <div className="key-choice">
          <div className="key-group">
            {list && !steering && <span>{t.keyFor(part.label)}</span>}
            <div className={`key-now${shared.length ? " twice" : ""}`} role="status">
              {rule ? <><kbd className={`cap ${rule.enabled ? "chosen" : "unused"}${shared.length ? " twice" : ""}`}>{targetLabel(rule.target)}</kbd>
                <p>{rule.target.type === "keyboard_key" ? t.keyboard : t.controller}{shared.length > 0 && <em>{t.alsoUsedBy(shared)}</em>}{!rule.enabled && <em>{t.turnedOff}</em>}</p></>
                : <p>{t.nothingChosen}</p>}
            </div>
            {rule && !rule.enabled && <button type="button" className="btn btn-sm" onClick={() => finish(turnOn(layout, control))}>{t.turnOn}</button>}
            {rule && shared.length > 0 && <button type="button" className="btn btn-sm" onClick={() => finish(onlyFor(profile, control, layout, rule.target))}>
              {t.removeFrom(shared)}</button>}
          </div>
          {gamepad && <div className="key-tabs">
            {(["keyboard", "controller"] as const).map(s => <button key={s} type="button" aria-pressed={source === s} onClick={() => show(s)}>{t[s]}</button>)}
          </div>}
          {source === "keyboard" || !gamepad ? <div className="key-group">
            {analog && <Heading name={t.key} hint={t.pressedOrNot}/>}
            {wholeWheel ? <button type="button" className="cap" onClick={() => chooseBoth(steerWithKeys(layout, profile, part.signal, "KeyA", "KeyD"))}>
              {t.twoKeys("A", "D")}</button> : recorder}
            {issue && <p role="alert" className="key-issue">{issue}</p>}
          </div> : <>
            {analog && <div className="key-group">
              <Heading name={t.stickOrTrigger} hint={steering ? t.asFarAsWheel : t.asFarAsPedal}/>
              <div className="cap-pairs">
                {wholeWheel && <button type="button" className="cap both" onClick={() => chooseBoth(steerWithTriggers(layout, profile, part.signal))}>
                  <ControllerIcon part="left_trigger"/>{t.bothTriggers}<ControllerIcon part="right_trigger"/></button>}
                {(wholeWheel ? STICKS : [...TRIGGERS, ...STICKS]).map(axis => cap({ type: "gamepad_axis", axis }, <><ControllerIcon part={axis}/>{targetLabel({ type: "gamepad_axis", axis }).replace(/ [↔↕]$/, "")}</>))}</div>
            </div>}
            {!wholeWheel && <div className="key-group">
              {analog && <Heading name={t.button} hint={t.pressedOrNot}/>}
              <div className="cap-grid">
                {(Object.keys(BUTTON_LABELS) as GamepadButton[]).map(button => cap({ type: "gamepad_button", button }, hasIcon(button) ? <ControllerIcon part={button}/> : BUTTON_LABELS[button]))}
              </div>
            </div>}
          </>}
        </div>}
      </div>
      <div className="key-actions">
        {part && rule && <button type="button" className="btn btn-sm" onClick={() => choose(null)}><Trash2 size={15}/>{t.clear}</button>}
        {canCalibrate &&
          <button type="button" className="btn btn-sm" disabled={!!whyNot} aria-describedby={whyNot && "why-not"} onClick={() => onCalibrate!(control)}><Ruler size={15}/>{calibrationText.open}</button>}
        <button type="button" className="btn btn-sm close" onClick={onClose}>{t.close}</button>
      </div>
      {tip && <div role="tooltip" className="key-tip" style={{ left: tip.left, top: tip.top }}>{tip.text}</div>}
      {whyNot && <p id="why-not" className="key-why">{whyNot}</p>}
    </section>
  );
}
