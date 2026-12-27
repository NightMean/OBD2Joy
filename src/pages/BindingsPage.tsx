import { VehicleTips } from "../components/VehicleTips";
import { bindingAvailable, defaultThreshold, effectiveDeadzone, effectiveThreshold, modeForAxis, positions, supportsInversion } from "../bindings";
import { vehicles } from "../locales/en/vehicles";
import { AXES, BUTTONS, formatKeyLabel, formatTargetBadge, friendlySignalName } from "../controlLabels";
import { settings } from "../locales/en/settings";
import { presetName, unsupportedKey } from "../setup";
import { useEffect, useState } from "react";
import { Plus, Save, Trash2, Keyboard, ArrowRight, AlertTriangle } from "lucide-react";
import { HelpPopover } from "../components/HelpPopover";
import { NumberField } from "../components/NumberField";
import type {
  BindingMode,
  PlatformCapabilities,
  BindingPreset,
  BindingRule,
  BindingTarget,
  GamepadAxis,
  GamepadButton,
  SignalDefinition,
  TelemetrySnapshot,
  VehicleProfile,
} from "../types";

const GAMEPAD_INDEX_MAP: Partial<Record<number, GamepadButton>> = {
  0: "a",
  1: "b",
  2: "x",
  3: "y",
  4: "lb",
  5: "rb",
  8: "back",
  9: "start",
  10: "ls",
  11: "rs",
  12: "dpad_up",
  13: "dpad_down",
  14: "dpad_left",
  15: "dpad_right",
};

function targetKey(target: BindingTarget): string {
  if (target.type === "keyboard_key") return `kbd:${target.key}`;
  if (target.type === "gamepad_button") return `btn:${target.button}`;
  return `axis:${target.axis}`;
}

function allowedModesFor(
  signalKind: SignalDefinition["kind"],
  targetType: BindingTarget["type"]
): { value: BindingMode; label: string }[] {
  if (signalKind === "selector") {
    return [{ value: "selector_hold", label: vehicles.holdPosition }];
  }
  if (signalKind === "digital") {
    return [{ value: "digital_hold", label: "Hold While Pressed" }];
  }
  if (signalKind === "rotary") {
    return [
      { value: "rotary_inc", label: "Turn Clockwise (+)" },
      { value: "rotary_dec", label: "Turn Counter-Clockwise (-)" },
    ];
  }
  if (targetType === "gamepad_axis") {
    return [
      { value: "bipolar_axis", label: "Analog Stick (Left / Right)" },
      { value: "unipolar_axis", label: "Analog Trigger (0–100%)" },
    ];
  }
  return [
    { value: "threshold_high", label: "Press When Above Threshold" },
    { value: "threshold_low", label: "Press When Below Threshold" },
  ];
}

function isThreshold(mode: BindingMode) {
  return mode === "threshold_high" || mode === "threshold_low";
}

/** A threshold for one direction can press the output at rest in the other direction. */
function thresholdFor(rule: BindingRule, mode: BindingMode, signal: SignalDefinition | undefined) {
  if (!isThreshold(mode) || (mode === rule.mode && rule.threshold != null)) return rule.threshold;
  return defaultThreshold(signal, mode);
}

const STICK_AXES: GamepadAxis[] = ["left_stick_x", "left_stick_y", "right_stick_x", "right_stick_y"];

function pressedTargets(pad: Gamepad, allowAxis: boolean): BindingTarget[] {
  const targets: BindingTarget[] = [];
  if (allowAxis && pad.buttons[6]?.value > 0.5) targets.push({ type: "gamepad_axis", axis: "left_trigger" });
  if (allowAxis && pad.buttons[7]?.value > 0.5) targets.push({ type: "gamepad_axis", axis: "right_trigger" });
  for (const [index, button] of Object.entries(GAMEPAD_INDEX_MAP)) {
    if (button && pad.buttons[Number(index)]?.pressed) targets.push({ type: "gamepad_button", button });
  }
  if (allowAxis) STICK_AXES.forEach((axis, index) => {
    if (Math.abs(pad.axes[index] ?? 0) > 0.65) targets.push({ type: "gamepad_axis", axis });
  });
  return targets;
}

function formatRuleSummary(rule: BindingRule, signal: SignalDefinition): string {
  const deadzone = effectiveDeadzone(rule, signal);
  const parts: string[] = [];
  switch (rule.mode) {
    case "bipolar_axis":
      parts.push("Analog Stick");
      if (deadzone) parts.push(`DZ ${deadzone}`);
      break;
    case "unipolar_axis":
      parts.push("Analog Trigger");
      if (deadzone) parts.push(`DZ ${deadzone}`);
      break;
    case "threshold_high":
      parts.push(`Above ${effectiveThreshold(rule)}`);
      break;
    case "threshold_low":
      parts.push(`Below ${effectiveThreshold(rule)}`);
      break;
    case "selector_hold":
      parts.push(vehicles.holdPosition);
      break;
    case "digital_hold":
      parts.push("Hold While Pressed");
      break;
    case "rotary_inc":
      parts.push("Turn +");
      break;
    case "rotary_dec":
      parts.push("Turn -");
      break;
  }
  if (supportsInversion(rule) && rule.invert) parts.push("Inverted");
  return parts.join(" • ");
}

interface Props {
  capabilities: PlatformCapabilities | null;
  connected: boolean;
  telemetry: TelemetrySnapshot;
  presets: BindingPreset[];
  preset: BindingPreset | null;
  profile: VehicleProfile | null;
  onSelectPreset: (id: string) => void;
  onChangePreset: (next: BindingPreset) => void;
  onSavePreset: (preset: BindingPreset) => Promise<void>;
  onCaptureChange: (capturing: boolean) => void;
  onGoToDrive: () => void;
  onOpenVehicles: () => void;
}

export function BindingsPage({
  capabilities,
  connected,
  telemetry,
  presets,
  preset,
  profile,
  onSelectPreset,
  onChangePreset,
  onSavePreset,
  onCaptureChange,
  onGoToDrive,
  onOpenVehicles,
}: Props) {
  const [selectedRuleId, setSelectedRuleId] = useState<string>("");
  const [capturingRuleId, setCapturingRuleId] = useState<string | null>(null);
  const [captureIssue, setCaptureIssue] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<{ preset: BindingPreset; ok: boolean } | null>(null);
  useEffect(() => {
    if (!saveResult?.ok) return;
    const timeout = window.setTimeout(() => setSaveResult(null), 2000);
    return () => window.clearTimeout(timeout);
  }, [saveResult]);

  useEffect(() => setCaptureIssue(""), [preset]);

  const applyCapturedTarget = (ruleId: string, target: BindingTarget) => {
    if (!preset || !profile) return;
    const next: BindingPreset = {
      ...preset,
      bindings: preset.bindings.map((b) => {
        if (b.id !== ruleId) return b;
        const kind = profile.signals[b.signal]?.kind ?? "analog";
        const allowed = allowedModesFor(kind, target.type);
        let nextMode = b.mode;
        if (!allowed.some((m) => m.value === nextMode)) {
          nextMode = allowed[0]?.value ?? "threshold_high";
        }
        if (target.type === "gamepad_axis" && targetKey(target) !== targetKey(b.target)) {
          nextMode = modeForAxis(target.axis, profile.signals[b.signal], b.min_override);
        }
        // Inverted, an output that rests at zero would be fully pressed after a mode change.
        const invert = nextMode === b.mode && b.invert;
        return { ...b, target, mode: nextMode, invert, threshold: thresholdFor(b, nextMode, profile.signals[b.signal]) };
      }),
    };
    onChangePreset(next);
    setCapturingRuleId(null);
  };

  useEffect(() => {
    if (!capturingRuleId || !preset) return;
    // The virtual controller can appear in getGamepads alongside physical devices.
    if (telemetry.live) {
      setCapturingRuleId(null);
      return;
    }

    const rule = preset.bindings.find(b => b.id === capturingRuleId);
    if (!rule || !profile || !bindingAvailable(profile, rule)) {
      setCapturingRuleId(null);
      return;
    }
    const allowAxis = profile.signals[rule.signal].kind === "analog";
    onCaptureChange(true);
    setCaptureIssue("");
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      // Enter still repeats while the key that opened the capture is held.
      if (e.repeat) return;
      if (e.code === "Escape") {
        setCapturingRuleId(null);
        return;
      }
      if (!capabilities?.keyboard_codes.includes(e.code)) {
        setCaptureIssue(settings.unsupportedKey(e.code));
        setCapturingRuleId(null);
        return;
      }
      // While it is held, Enter would press the focused button again and reopen the capture.
      const ignoreRepeat = (next: KeyboardEvent) => {
        if (!next.repeat) return;
        next.preventDefault();
        next.stopPropagation();
      };
      window.addEventListener("keydown", ignoreRepeat, true);
      window.addEventListener("keyup", () => window.removeEventListener("keydown", ignoreRepeat, true), { capture: true, once: true });
      applyCapturedTarget(capturingRuleId, { type: "keyboard_key", key: e.code });
    };

    let rafId = 0;
    // Inputs held since the capture opened, such as a worn stick, count only after a release.
    let held: Set<string> | undefined;
    const pollGamepad = () => {
      if (!capabilities?.supports_gamepad) return;
      const active = new Map<string, BindingTarget>();
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        for (const target of pressedTargets(pad, allowAxis)) active.set(`${pad.index} ${targetKey(target)}`, target);
      }
      held = new Set([...(held ?? active.keys())].filter(key => active.has(key)));
      for (const [key, target] of active) {
        if (held.has(key)) continue;
        applyCapturedTarget(capturingRuleId, target);
        return;
      }
      rafId = window.requestAnimationFrame(pollGamepad);
    };

    window.addEventListener("keydown", onKeyDown, true);
    rafId = window.requestAnimationFrame(pollGamepad);
    return () => {
      onCaptureChange(false);
      window.removeEventListener("keydown", onKeyDown, true);
      window.cancelAnimationFrame(rafId);
    };
  }, [capturingRuleId, preset, profile, onCaptureChange, capabilities, telemetry.live]);

  if (!profile) {
    return (
      <div className="center-stage">
        <div className="card" style={{ textAlign: "center", padding: "32px 24px" }}>
          <div className="card-title" style={{ marginBottom: 8 }}>
            No Vehicle Selected
          </div>
          <p className="muted" style={{ marginBottom: 20 }}>
            Connect your adapter on the Dashboard to detect your vehicle, or choose it manually in Vehicles.
          </p>
          <div className="row" style={{ justifyContent: "center", gap: 10 }}>
            <button className="btn btn-primary" onClick={onGoToDrive}>
              Connect OBD-II Adapter
            </button>
            <button className="btn" onClick={onOpenVehicles}>
              Browse Vehicles
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!preset) {
    return <div className="card muted">Loading control presets...</div>;
  }

  const signalEntries = Object.entries(profile.signals).filter(([, s]) => s.enabled);
  const signalNames = signalEntries.map(([k]) => k);

  // Only show bindings whose car signal actually exists in the active vehicle profile
  const visibleBindings = preset.bindings.filter((r) => bindingAvailable(profile, r));
  const hiddenBindings = preset.bindings.filter((r) => !bindingAvailable(profile, r));

  // Duplicate OUTPUT TARGETS across enabled visible bindings
  const targetOwners = new Map<string, string[]>();
  for (const r of visibleBindings) {
    if (!r.enabled) continue;
    const tk = targetKey(r.target);
    const list = targetOwners.get(tk) ?? [];
    list.push(r.id);
    targetOwners.set(tk, list);
  }
  const conflictingRuleIds = new Set<string>();
  for (const ids of targetOwners.values()) {
    if (ids.length > 1) {
      ids.forEach((id) => conflictingRuleIds.add(id));
    }
  }
  const keyIssue = unsupportedKey(preset, capabilities, profile);
  const hasOutputConflicts = conflictingRuleIds.size > 0;

  const activeRule =
    visibleBindings.find((r) => r.id === selectedRuleId) ?? visibleBindings[0] ?? null;

  const updateRule = (id: string, patch: Partial<BindingRule>) => {
    onChangePreset({
      ...preset,
      bindings: preset.bindings.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  };

  const nextPosition = (signal: string) => {
    const choices = positions(profile.signals[signal]);
    const unused = choices.find(p => p.id !== "neutral" &&
      !visibleBindings.some(b => b.signal === signal && b.position === p.id));
    return (unused ?? choices.find(p => p.id !== "neutral") ?? choices[0])?.id;
  };

  const changeSignal = (rule: BindingRule, nextSignal: string) => {
    if (rule.signal === nextSignal) return;
    const kind = profile.signals[nextSignal]?.kind ?? "analog";
    const target: BindingTarget = kind !== "analog" && rule.target.type === "gamepad_axis"
      ? { type: "gamepad_button", button: "a" }
      : rule.target;
    const allowed = allowedModesFor(kind, target.type);
    let nextMode = allowed.some((m) => m.value === rule.mode)
      ? rule.mode
      : allowed[0]?.value ?? "threshold_high";
    if (target.type === "gamepad_axis") {
      nextMode = modeForAxis(target.axis, profile.signals[nextSignal]);
    } else if (nextMode === "threshold_low" && (profile.signals[nextSignal]?.range?.min ?? 0) >= 0) {
      // A released pedal is always below the threshold.
      nextMode = "threshold_high";
    }
    updateRule(rule.id, {
      signal: nextSignal, target, mode: nextMode, position: nextPosition(nextSignal),
      // These belong to the previous car input.
      invert: false,
      min_override: undefined, max_override: undefined, deadzone: undefined, hysteresis: undefined,
      threshold: isThreshold(nextMode) ? defaultThreshold(profile.signals[nextSignal], nextMode) : undefined,
    });
  };

  const changeTargetKind = (rule: BindingRule, kind: BindingTarget["type"]) => {
    const sigKind = profile.signals[rule.signal]?.kind ?? "analog";
    const target: BindingTarget =
      kind === "gamepad_axis"
        ? { type: "gamepad_axis", axis: "left_stick_x" }
        : kind === "gamepad_button"
        ? { type: "gamepad_button", button: "a" }
        : { type: "keyboard_key", key: "KeyW" };
    const allowed = allowedModesFor(sigKind, kind);
    const nextMode = allowed.some((m) => m.value === rule.mode)
      ? rule.mode
      : allowed[0]?.value ?? "threshold_high";
    updateRule(rule.id, { target, mode: nextMode, threshold: thresholdFor(rule, nextMode, profile.signals[rule.signal]) });
  };

  const addRule = () => {
    const usedSignals = new Set(visibleBindings.map((b) => b.signal));
    const nextSig =
      (activeRule?.mode === "selector_hold" ? activeRule.signal : undefined) ??
      signalNames.find((s) => !usedSignals.has(s)) ?? signalNames[0];
    const sigKind = profile.signals[nextSig]?.kind ?? "analog";
    const usedKeys = new Set(
      preset.bindings
        .filter((b) => b.target.type === "keyboard_key")
        .map((b) => (b.target.type === "keyboard_key" ? b.target.key : ""))
    );
    const defaultKey =
      ["Space", "KeyE", "KeyQ", "KeyF", "KeyG", "KeyH", "KeyR"].find((k) => !usedKeys.has(k)) ??
      "KeyT";
    const id = `rule_${Date.now()}`;
    const mode = allowedModesFor(sigKind, "keyboard_key")[0].value;
    const rule: BindingRule = {
      id,
      signal: nextSig,
      enabled: true,
      target: { type: "keyboard_key", key: defaultKey },
      mode,
      position: nextPosition(nextSig),
      invert: false,
      curve: 1.0,
      threshold: sigKind === "analog" ? defaultThreshold(profile.signals[nextSig], mode) : undefined,
      hysteresis: sigKind === "analog" ? 2 : undefined,
    };
    onChangePreset({ ...preset, bindings: [...preset.bindings, rule] });
    setSelectedRuleId(id);
  };

  const removeRule = (id: string) => {
    onChangePreset({
      ...preset,
      bindings: preset.bindings.filter((r) => r.id !== id),
    });
    if (selectedRuleId === id) setSelectedRuleId("");
  };

  const handleSave = async () => {
    if (saving || hasOutputConflicts || keyIssue) return;
    setSaving(true);
    setSaveResult(null);
    try {
      await onSavePreset(preset);
      setSaveResult({ preset, ok: true });
    } catch (error) {
      console.error("Could not save preset", error);
      setSaveResult({ preset, ok: false });
    } finally {
      setSaving(false);
    }
  };

  const getLivePct = (rule: BindingRule): number => {
    if (!connected) return 0;
    const sig = rule.signal;
    if (rule.mode === "selector_hold") {
      const current = positions(profile.signals[sig]).find(p => p.value === telemetry.signals[sig]);
      return current?.id === rule.position ? 100 : 0;
    }
    if (sig in telemetry.digital_signals) {
      return telemetry.digital_signals[sig] ? 100 : 0;
    }
    const raw = telemetry.signals[sig];
    if (raw === undefined) return 0;
    const range = profile.signals[sig]?.range;
    const min = range?.min ?? 0;
    const max = range?.max ?? 100;
    if (min < 0) {
      return Math.min(100, Math.round((Math.abs(raw) / Math.max(1, Math.abs(max))) * 100));
    }
    return Math.max(0, Math.min(100, Math.round(((raw - min) / Math.max(1, max - min)) * 100)));
  };

  const activeSigKind = activeRule ? profile.signals[activeRule.signal]?.kind ?? "analog" : "analog";
  const activeAllowedModes = activeRule
    ? allowedModesFor(activeSigKind, activeRule.target.type)
    : [];

  return (
    <>
      <div className="catalog-toolbar">
        <div className="catalog-toolbar-filters">
          <span className="muted" style={{ fontWeight: 600 }}>
            Preset:
          </span>
          <select
            style={{ width: 250 }}
            aria-label="Control preset"
            value={preset.id}
            onChange={(e) => onSelectPreset(e.target.value)}
          >
            {presets.map((pr) => (
              <option key={pr.id} value={pr.id}>
                {presetName(pr)}
              </option>
            ))}
          </select>
          <HelpPopover
            title="Binding Rules"
            align="left"
            body="One car input can drive multiple different outputs (for example, Steering Left to A and Steering Right to D, or RPM to both a key and a button). However, two enabled bindings cannot share the same output key or controller button."
          />
        </div>

        <div className="catalog-toolbar-actions">
          <button className="btn" disabled={!signalEntries.length} onClick={addRule}>
            <Plus size={14} /> Add Binding
          </button>
          <button
            className="btn btn-primary"
            disabled={saving || hasOutputConflicts || !!keyIssue}
            title={
              keyIssue ?? (hasOutputConflicts
                ? "Resolve duplicate output bindings before saving"
                : "Save this control preset")
            }
            onClick={handleSave}
          >
            <Save size={14} /> {saving ? settings.presetSaving : saveResult?.preset === preset && saveResult.ok ? settings.presetSaved : settings.savePreset}
          </button>
        </div>
      </div>

      {saveResult?.preset === preset && !saveResult.ok &&
        <div role="alert" className="alert err">{settings.presetFailed}</div>}
      {(captureIssue || keyIssue) && <div role="alert" className="alert err">{captureIssue || keyIssue}</div>}
      {hasOutputConflicts && (
        <div className="alert err">
          <span className="row" style={{ gap: 8 }}>
            <AlertTriangle size={15} />
            Duplicate output conflict: two or more enabled bindings share the same key or controller button. Rebind or disable one before saving.
          </span>
        </div>
      )}

      <div className="bindings-layout">
        {/* Left pane: compact scannable keybinding list with centered arrows */}
        <div className="vehicle-list-pane">
          <div className="vehicle-list-header">
            <span>Bindings ({visibleBindings.length})</span>
            <span className="muted" style={{ fontSize: 11.5 }}>
              {telemetry.live ? settings.stopToCapture : settings.captureHint}
            </span>
          </div>
          <div className="vehicle-list-scroll">
            {visibleBindings.length === 0 ? (
              <div className="muted" style={{ padding: 16 }}>
                No bindings for this vehicle yet. Click Add Binding to map a car input.
              </div>
            ) : (
              visibleBindings.map((rule) => {
                const isSelected = activeRule?.id === rule.id;
                const livePct = getLivePct(rule);
                const choice = positions(profile.signals[rule.signal]).find(p => p.id === rule.position);
                const sigLabel = [friendlySignalName(profile, rule.signal), choice?.label].filter(Boolean).join(" · ");
                const badge = formatTargetBadge(rule.target);
                const isCapturing = capturingRuleId === rule.id;
                const isConflict = conflictingRuleIds.has(rule.id);

                return (
                  <div
                    key={rule.id}
                    role="button"
                    tabIndex={0}
                    className={`binding-row-item ${isSelected ? "selected" : ""} ${
                      isConflict ? "conflict" : ""
                    } ${!rule.enabled ? "disabled" : ""}`}
                    onClick={() => setSelectedRuleId(rule.id)}
                    onKeyDown={(e) => {
                      // Leave keys pressed on the checkbox and the keycap to those controls.
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedRuleId(rule.id);
                      }
                    }}
                  >
                    <div className="row" style={{ gap: 10, minWidth: 0, flexWrap: "nowrap" }}>
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 600,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {sigLabel}
                        </div>
                        <div
                          className="muted"
                          style={{
                            fontSize: 11.5,
                            color: isConflict ? "#fca5a5" : undefined,
                          }}
                        >
                          {isConflict
                            ? `Duplicate output (${badge.label})`
                            : formatRuleSummary(rule, profile.signals[rule.signal])}
                        </div>
                      </div>
                      {connected && (
                        <div className="live-meter" style={{ width: 38, flexShrink: 0 }}>
                          <div className="live-meter-fill" style={{ width: `${livePct}%` }} />
                        </div>
                      )}
                    </div>

                    <div style={{ display: "flex", justifyContent: "center" }}>
                      <ArrowRight size={14} color="#7c808f" />
                    </div>

                    <div style={{ display: "flex", justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        className={`keycap ${badge.isXbox ? "xbox" : ""} ${
                          isConflict ? "conflict" : ""
                        } ${isCapturing ? "capturing" : ""}`}
                        style={{ width: "100%" }}
                        disabled={telemetry.live}
                        title={telemetry.live ? settings.stopToCapture : profile.signals[rule.signal].kind === "analog"
                          ? "Press a key, press a controller button or move a stick or trigger"
                          : "Press a key or controller button"}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRuleId(rule.id);
                          setCapturingRuleId(isCapturing ? null : rule.id);
                        }}
                      >
                        {isCapturing ? "Press key / pad..." : badge.label}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
            {hiddenBindings.length > 0 && (
              <div className="muted" style={{ padding: "10px 12px", fontSize: 11.5, borderTop: "1px solid var(--border)", marginTop: 4 }}>
                {hiddenBindings.length} preset binding(s) hidden ({hiddenBindings.map((b) => friendlySignalName(profile, b.signal)).join(", ")}) — not supported by {profile.meta.make} {profile.meta.model}.
              </div>
            )}
          </div>
        </div>

        {/* Right pane: clean full-width binding inspector */}
        <div className="vehicle-detail-pane">
          {!activeRule ? (
            <div className="muted" style={{ margin: "auto" }}>
              Select a binding on the left to edit its input, output, or calibration.
            </div>
          ) : (
            <>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="card-title">Edit Binding</div>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => removeRule(activeRule.id)}
                >
                  <Trash2 size={13} /> Remove
                </button>
              </div>

              {conflictingRuleIds.has(activeRule.id) && (
                <div className="alert err">
                  <span className="row" style={{ gap: 6 }}>
                    <AlertTriangle size={14} />
                    This output is already used by another enabled binding. Change it before saving.
                  </span>
                </div>
              )}

              <div className="inspector-form">
                <div className="field">
                  <label>Car Input</label>
                  <select
                    value={activeRule.signal}
                    onChange={(e) => changeSignal(activeRule, e.target.value)}
                  >
                    {signalEntries.map(([key, def]) => (
                      <option key={key} value={key}>
                        {def.label ?? friendlySignalName(profile, key)}
                      </option>
                    ))}
                  </select>
                </div>

                <VehicleTips key={profile.id + activeRule.signal} tips={profile.meta.tips} signal={activeRule.signal} />
                {activeSigKind === "selector" && (
                  <div className="field">
                    <label htmlFor="selector-position">{vehicles.position}</label>
                    <select id="selector-position" value={activeRule.position}
                      onChange={event => updateRule(activeRule.id, { position: event.target.value })}>
                      {positions(profile.signals[activeRule.signal]).map(p => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                    <span className="muted">{vehicles.positionHint}</span>
                  </div>
                )}
                <div className="grid-2">
                  <div className="field">
                    <label>Output Type</label>
                    <select
                      value={activeRule.target.type}
                      onChange={(e) =>
                        changeTargetKind(activeRule, e.target.value as BindingTarget["type"])
                      }
                    >
                      {activeSigKind === "analog" && (
                        <option disabled={!capabilities?.supports_gamepad} value="gamepad_axis">Xbox axis</option>
                      )}
                      <option disabled={!capabilities?.supports_gamepad} value="gamepad_button">Xbox Button</option>
                      <option value="keyboard_key">Keyboard</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>Game Output</label>
                    {activeRule.target.type === "gamepad_axis" && (
                      <select
                        value={activeRule.target.axis}
                        onChange={(e) => {
                          const axis = e.target.value as GamepadAxis;
                          const mode = modeForAxis(axis, profile.signals[activeRule.signal], activeRule.min_override);
                          updateRule(activeRule.id, {
                            target: { type: "gamepad_axis", axis }, mode, invert: mode === activeRule.mode && activeRule.invert,
                          });
                        }}
                      >
                        {AXES.map((a) => (
                          <option key={a.value} value={a.value}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    )}
                    {activeRule.target.type === "gamepad_button" && (
                      <select
                        value={activeRule.target.button}
                        onChange={(e) =>
                          updateRule(activeRule.id, {
                            target: {
                              type: "gamepad_button",
                              button: e.target.value as GamepadButton,
                            },
                          })
                        }
                      >
                        {BUTTONS.map((b) => (
                          <option key={b.value} value={b.value}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    )}
                    {activeRule.target.type === "keyboard_key" && (
                      <button
                        className={`btn ${capturingRuleId === activeRule.id ? "btn-primary" : ""}`}
                        style={{ width: "100%" }}
                        disabled={telemetry.live}
                        title={telemetry.live ? settings.stopToCapture : undefined}
                        onClick={() =>
                          setCapturingRuleId(
                            capturingRuleId === activeRule.id ? null : activeRule.id
                          )
                        }
                      >
                        <Keyboard size={14} />
                        {capturingRuleId === activeRule.id
                          ? "Press key / pad..."
                          : formatKeyLabel(activeRule.target.key)}
                      </button>
                    )}
                  </div>
                </div>

                {activeAllowedModes.length > 1 && (
                  <div className="field">
                    <label>Behavior</label>
                    <select
                      value={activeRule.mode}
                      onChange={(e) => {
                        const mode = e.target.value as BindingMode;
                        updateRule(activeRule.id, {
                          mode, threshold: thresholdFor(activeRule, mode, profile.signals[activeRule.signal]),
                        });
                      }}
                    >
                      {activeAllowedModes.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {(activeRule.mode === "bipolar_axis" ||
                  activeRule.mode === "unipolar_axis") && (
                  <div className="grid-2">
                    <NumberField
                      key={`deadzone-${activeRule.id}`}
                      label="Deadzone"
                      step={0.5}
                      min={0}
                      value={effectiveDeadzone(activeRule, profile.signals[activeRule.signal])}
                      onChange={(deadzone) => updateRule(activeRule.id, { deadzone })}
                    />
                    <NumberField
                      key={`curve-${activeRule.id}`}
                      label="Response Curve"
                      step={0.1}
                      min={0.2}
                      max={4}
                      value={activeRule.curve}
                      onChange={(curve) => updateRule(activeRule.id, { curve })}
                    />
                  </div>
                )}

                {(activeRule.mode === "threshold_high" ||
                  activeRule.mode === "threshold_low") && (
                  <div className="grid-2">
                    <NumberField
                      key={`threshold-${activeRule.id}`}
                      label="Trigger Threshold"
                      step={1}
                      value={effectiveThreshold(activeRule)}
                      onChange={(threshold) => updateRule(activeRule.id, { threshold })}
                    />
                    <NumberField
                      key={`hysteresis-${activeRule.id}`}
                      label="Hysteresis (Anti-Chatter)"
                      step={0.5}
                      min={0}
                      value={activeRule.hysteresis ?? 0}
                      onChange={(hysteresis) => updateRule(activeRule.id, { hysteresis })}
                    />
                  </div>
                )}

                {supportsInversion(activeRule) && <label className="toggle" style={{ paddingTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={activeRule.invert}
                    onChange={(e) => updateRule(activeRule.id, { invert: e.target.checked })}
                  />
                  Invert direction
                </label>}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
