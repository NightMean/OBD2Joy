import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { Ruler, Trash2 } from "lucide-react";
import { targetKey, useCapture } from "../capture";
import { assign, isAxisRule, isSent, mappedTo, onlyFor, hasStateKeys, partsOf, pressBriefly, pressesBriefly, rulesFor, sharedWith, steeringSides, steerSide, steerWithKeys, steerWithStick, stickOf, turnOn, type Control, type Part } from "../controls";
import { BUTTON_LABELS, keyLabel, targetLabel, targetTitle } from "../keyLabels";
import { calibration as calibrationText } from "../locales/en/calibration";
import { controls as t } from "../locales/en/controls";
import type { BindingPreset, BindingRule, BindingTarget, GamepadAxis, GamepadButton, PlatformCapabilities, TelemetrySnapshot, VehicleProfile } from "../types";
import { ControllerIcon, hasIcon } from "./ControllerIcon";
import { KeyCap } from "./KeyCap";
import { Toggle } from "./Toggle";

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
  const steering = control.kind === "steering";
  // The steering always lists both sides, so that the window stays the same with a stick, triggers or keys.
  const parts = steering ? steeringSides(control.id) : partsOf(profile, control, layout);
  const list = steering || (parts.length > 1 && !parts.some(p => p.key === request.part));
  const [chosen, setChosen] = useState({ part: request.part ?? parts[0].key, index: request.index });
  const [issue, setIssue] = useState("");
  const [recording, setRecording] = useState(false);
  const [tip, setTip] = useState<{ text: string; left: number; top: number }>();
  const box = useRef<HTMLElement>(null);
  const tallest = useRef(0), place = useRef<DOMRect>(undefined);

  const stick = steering ? stickOf(layout, control.id) : undefined;
  const ruleOf = (p: Part, index = 0) => rulesFor(layout, p)[index] ?? stick;
  // The steering has no side with the key of its stick.
  const part: Part | undefined = parts.find(p => p.key === chosen.part) ?? parts[0];
  const rule = part && ruleOf(part, chosen.index);
  const own = part ? rulesFor(layout, part) : [];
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
    if (target && own.some((r, i) => i !== chosen.index && targetKey(r.target) === targetKey(target))) {
      setRecording(false);
      return setIssue(t.sameKey);
    }
    if (steering && target?.type === "gamepad_axis" && STICKS.includes(target.axis)) finish(steerWithStick(layout, profile, part.signal, target));
    else if (steering && target) finish(steerSide(layout, profile, part, target));
    else if (rule === stick && stick) finish({ ...layout, bindings: layout.bindings.filter(r => r !== stick) });
    else finish(assign(layout, profile, part, chosen.index, target));
  };

  const clear = () => {
    choose(null);
    // The other key would take this place, and the window would then show a different key.
    if (own.length > 1) onClose();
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
    // A change of the steering can remove the key. The window then stays where it is.
    if (anchor.isConnected || !place.current) place.current = anchor.getBoundingClientRect();
    const element = box.current!, a = place.current, { offsetWidth: w, offsetHeight: h } = element;
    // The top stays in place when a tab with less content opens.
    tallest.current = Math.max(tallest.current, h);
    const inside = (value: number, max: number) => Math.max(10, Math.min(max - 10, value));
    const tall = a.height > 150;
    const over = tall && a.width > w && a.right + 8 + w > window.innerWidth - 10;
    const left = tall && !over ? a.right + 8 : a.left + a.width / 2 - w / 2;
    const below = a.bottom + 8;
    const top = over ? a.top + a.height / 2 - tallest.current / 2 : tall ? a.top : below + h > window.innerHeight - 10 ? a.top - h - 8 : below;
    element.style.left = `${inside(left, window.innerWidth - w)}px`;
    element.style.top = `${inside(top, window.innerHeight - (tall ? tallest.current : h))}px`;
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
  const axisCap = (axis: GamepadAxis) => cap({ type: "gamepad_axis", axis },
    <><ControllerIcon part={axis}/>{targetLabel({ type: "gamepad_axis", axis }).replace(/ [↔↕]$/, "")}</>);
  /** A stick covers both sides, so each side shows its own direction. */
  const stickSide = (p: Part, r: BindingRule) => {
    const back = (p.side === "left") !== r.invert, name = targetLabel(r.target, true);
    return name.replace("↔", back ? "←" : "→").replace("↕", back ? "↓" : "↑");
  };
  const sentFor = (p: Part, r: BindingRule) => isSent(profile, telemetry, r) && (r !== stick || telemetry.signals[p.signal] < 0 === (p.side === "left"));
  const recorder = <button type="button" className={`key-record${listening ? " on" : ""}`} aria-pressed={listening} disabled={telemetry.live}
    onClick={() => { setIssue(""); setRecording(!recording); }}>
    <span role="status">{telemetry.live ? t.stopToRecord : listening ? t.pressKey : t.record}</span>
  </button>;
  const show = (next: typeof source) => { setIssue(""); setRecording(false); setTip(undefined); setSource(next); };
  const pick = (p: Part) => {
    const first = ruleOf(p);
    show(!first ? source : first.target.type === "keyboard_key" ? "keyboard" : "controller");
    setChosen({ part: p.key, index: 0 });
  };
  const canCalibrate = !!onCalibrate && gamepad && source === "controller" && analog && control.kind !== "other";
  const whyNot = !canCalibrate ? undefined : telemetry.live ? calibrationText.stopFirst : rule && isAxisRule(rule) ? undefined : calibrationText.onlyAxis;

  const fixes = <>
    {rule && !rule.enabled && <button type="button" className="btn btn-sm" onClick={() => finish(turnOn(layout, control))}>{t.turnOn}</button>}
    {rule && shared.length > 0 && <button type="button" className="btn btn-sm" onClick={() => finish(onlyFor(profile, control, layout, rule.target))}>
      {t.removeFrom(shared)}</button>}
  </>;
  const why = whyNot && <p id="why-not" className="key-why">{whyNot}</p>;

  const name = part && parts.length > 1 && !list ? `${control.name}, ${part.label}` : control.name;
  const title = chosen.index && own.length < 2 ? t.secondKey(name) : name;
  return (
    <section ref={box} className={`key-popup${list ? " wide" : ""}${steering ? " both-sides" : ""}`} role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <div className="key-columns">
        {list && <div className="key-side"><ul className="key-list">
          {parts.map(p => {
            const first = ruleOf(p);
            return <li key={p.key}>
              <button type="button" aria-pressed={part === p} aria-label={t.changeKey(`${control.name} ${p.label}`, first ? targetTitle(first.target) : t.noKey)}
                onClick={() => pick(p)}>
                <span>{p.label}</span>
                <KeyCap rule={first} name={p.label} short label={first && first === stick ? stickSide(p, first) : undefined} sent={!!first && sentFor(p, first)}/>
              </button>
            </li>;
          })}
        </ul>
        {/* Here, a notice does not move the choices. */}
        {steering && rule && (shared.length > 0 || !rule.enabled) && <div className="key-group" role="status">
          {shared.length > 0 && <p className="key-issue">{t.alsoUsedBy(shared)}</p>}{!rule.enabled && <p className="key-issue">{t.turnedOff}</p>}{fixes}
        </div>}
        </div>}
        {part && <div className="key-choice">
          {!steering && <div className="key-group">
            {list && <span>{t.keyFor(part.label)}</span>}
            {own.length > 1 && <div className="key-tabs">
              {own.map((r, i) => <button key={r.id} type="button" aria-pressed={i === chosen.index} onClick={() => {
                show(r.target.type === "keyboard_key" ? "keyboard" : "controller");
                setChosen({ part: part.key, index: i });
              }}>{i ? t.second : t.first}</button>)}
            </div>}
            <div className={`key-now${shared.length ? " twice" : ""}`} role="status">
              {rule ? <><kbd className={`cap ${rule.enabled ? "chosen" : "unused"}${shared.length ? " twice" : ""}`}>{targetLabel(rule.target)}</kbd>
                <p>{rule.target.type === "keyboard_key" ? t.keyboard : t.controller}{shared.length > 0 && <em>{t.alsoUsedBy(shared)}</em>}{!rule.enabled && <em>{t.turnedOff}</em>}</p></>
                : <p>{t.nothingChosen}</p>}
            </div>
            {fixes}
          </div>}
          {gamepad && <div className="key-tabs">
            {(["keyboard", "controller"] as const).map(s => <button key={s} type="button" aria-pressed={source === s} onClick={() => show(s)}>{t[s]}</button>)}
          </div>}
          {source === "keyboard" || !gamepad ? <div className="key-group">
            {analog && <Heading name={t.key} hint={t.pressedOrNot}/>}
            {recorder}
            {steering && <button type="button" className="cap" onClick={() => finish(steerWithKeys(layout, profile, control.id, "KeyA", "KeyD"))}>{t.twoKeys("A", "D")}</button>}
          </div> : <>
            {analog && !steering && <div className="key-group">
              <Heading name={t.stickOrTrigger} hint={t.asFarAsPedal}/>
              <div className="cap-pairs">{[...TRIGGERS, ...STICKS].map(axisCap)}</div>
            </div>}
            {steering && <>
              <div className="key-group"><Heading name={t.stick} hint={t.bothSides}/><div className="cap-pairs">{STICKS.map(axisCap)}</div></div>
              <div className="key-group"><Heading name={t.trigger} hint={t.oneSide}/><div className="cap-pairs">{TRIGGERS.map(axisCap)}</div></div>
            </>}
            <div className="key-group">
              {analog && <Heading name={t.button} hint={t.pressedOrNot}/>}
              <div className="cap-grid">
                {(Object.keys(BUTTON_LABELS) as GamepadButton[]).map(button => cap({ type: "gamepad_button", button }, hasIcon(button) ? <ControllerIcon part={button}/> : BUTTON_LABELS[button]))}
              </div>
            </div>
          </>}
          {issue && <p role="alert" className="key-issue">{issue}</p>}
          {["digital", "selector"].includes(profile.signals[part.signal].kind) && <label className="switch-row">{t.brief}
            <Toggle label={t.brief} on={pressesBriefly(layout, control)} disabled={!hasStateKeys(layout, control)}
              onChange={on => finish(pressBriefly(layout, control, on))}/></label>}
        </div>}
      </div>
      <div className="key-actions">
        {part && rule && <button type="button" className="btn btn-sm" onClick={clear}><Trash2 size={15}/>{t.clear}</button>}
        {canCalibrate &&
          <button type="button" className="btn btn-sm" disabled={!!whyNot} aria-describedby={whyNot && "why-not"} onClick={() => onCalibrate!(control)}><Ruler size={15}/>{calibrationText.open}</button>}
        {steering && why}
        <button type="button" className="btn btn-sm close" onClick={onClose}>{t.close}</button>
      </div>
      {tip && <div role="tooltip" className="key-tip" style={{ left: tip.left, top: tip.top }}>{tip.text}</div>}
      {!steering && why}
    </section>
  );
}
