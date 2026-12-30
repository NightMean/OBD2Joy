import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Check, CloudDownload, Download, Info, MoreVertical, RotateCcw, Sliders, Trash2, Upload } from "lucide-react";
import { api } from "../api";
import { AddYourCar } from "../components/AddYourCar";
import { ARROW_PAD, BLIND_SPOT, BRIGHTNESS, CRUISE_RESUME, CRUISE_SET, DIFFERENTIAL_LOCK, DISPLAY_RETURN, SCROLL_WHEEL } from "../components/ButtonIcons";
import { AIR_DIRECTION } from "../components/ClimateIcons";
import { ControlIcon } from "../components/ControlIcon";
import { DRIVE_MODE } from "../components/DriveModeIcon";
import { Dialog } from "../components/Dialog";
import { Menu } from "../components/Menu";
import { Toast, type Notice } from "../components/Toast";
import { TipPicture, VehicleTips } from "../components/VehicleTips";
import { controlsOf, type Control } from "../controls";
import { controls as controlText } from "../locales/en/controls";
import { vehicles as t } from "../locales/en/vehicles";
import { searchTerms } from "../search";
import type { LoadedProfile, ProfileSyncReport, VehicleTip } from "../types";
import "./controls.css";
import "./vehicles.css";

interface Props {
  profiles: LoadedProfile[];
  selectedProfileId: string;
  onUse: (id: string) => void;
  onSetUp: (id: string) => void;
  onUpdate: () => Promise<ProfileSyncReport>;
  onAdd: (json: string) => Promise<string>;
  onRemove: (id: string) => Promise<boolean>;
}

const nameOf = ({ profile: { meta } }: LoadedProfile) => `${meta.make} ${meta.model}`;

const REQUIRED: [string, string][] = [
  ["steering_angle", controlText.steering], ["brake", controlText.brake], ["accelerator", controlText.accelerator],
];
const GROUPS: [string, RegExp][] = [
  [t.groups.car, /belt|park_sensor|parking_sensor/],
  [t.groups.lights, BRIGHTNESS],
  [t.groups.lights, /light|fog|beam|blinker|turn_signal|indicator|hazard/],
  [t.groups.comfort, /steering\w*heat|heated_steering|(^|_)(fan|blower|ac)(_|$)|cooling/],
  [t.groups.comfort, AIR_DIRECTION],
  ...[ARROW_PAD, SCROLL_WHEEL, DISPLAY_RETURN].map((words): [string, RegExp] => [t.groups.comfort, words]),
  [t.groups.comfort, /mirror|(^|_)(menu|source|play|pause)(_|$)/],
  ...[DIFFERENTIAL_LOCK, BLIND_SPOT, CRUISE_RESUME, CRUISE_SET].map((words): [string, RegExp] => [t.groups.driving, words]),
  [t.groups.driving, /steering|clutch|brake|accelerator|gear|paddle|shift|cruise|distance_?control|auto_?hold|traction|stability|esc|lane|rpm|speed/],
  [t.groups.driving, DRIVE_MODE],
  [t.groups.comfort, /wiper|washer|heat|hvac|climate|recirc|condition|volume|mute|track|media|phone|call|voice|window|seat/],
];
const ORDER = [t.groups.driving, t.groups.lights, t.groups.comfort, t.groups.car];

/** The controls of the car. A control with a note is a button that shows it. */
function ControlSummary({ controls, tips = [] }: { controls: Control[]; tips?: VehicleTip[] }) {
  const notesOf = (c: Control) => tips.filter(tip => !!tip.signal && c.signals.includes(tip.signal));
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string>();
  const limit = 11, more = controls.length > limit + 1;
  const open = controls.find(c => c.id === openId), notes = open ? notesOf(open) : [];
  const general = tips.filter(tip => !controls.some(c => notesOf(c).includes(tip)));
  const chip = (c: Control) => {
    const content = <><ControlIcon id={c.id}/><span>{c.name}</span></>;
    if (!notesOf(c).length) return <div key={c.id}>{content}</div>;
    return <button key={c.id} type="button" aria-expanded={c === open} onClick={() => setOpenId(c === open ? undefined : c.id)}>
      {content}<Info size={16} aria-hidden/></button>;
  };
  const groupOf = (c: Control) => GROUPS.find(([, words]) => words.test(c.id))?.[0] ?? t.groups.car;
  return <>
    <div className="summary-title">
      <h3>{t.controls(controls.length)}</h3>
      {more && all && <button type="button" className="btn btn-sm" onClick={() => setAll(false)}>{t.showLess}</button>}
    </div>
    {more && all
      ? <div className="control-groups">{ORDER.map(group => [group, controls.filter(c => groupOf(c) === group)] as const)
          .filter(([, list]) => list.length).map(([group, list]) => <section key={group}><h4>{group}</h4><div>{list.map(chip)}</div></section>)}</div>
      : <div className="control-chips">
          {(more ? controls.slice(0, limit) : controls).map(chip)}
          {more && <button type="button" className="more" onClick={() => setAll(true)}>{t.moreControls(controls.length - limit)}</button>}
        </div>}
    {open && notes.length > 0 && <div key={open.id} role="status" className="control-note">
      {notes.map((tip, i) => <div key={i}><b>{notes.length > 1 ? tip.question : open.name}</b><p>{tip.answer}</p><TipPicture tip={tip}/></div>)}
    </div>}
    <VehicleTips tips={general}/>
  </>;
}

type Question = { kind: "replace"; name: string; json: string; own: boolean } | { kind: "remove"; car: LoadedProfile };

export function VehiclesPage({ profiles, selectedProfileId, onUse, onSetUp, onUpdate, onAdd, onRemove }: Props) {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(selectedProfileId);
  const [message, setMessage] = useState<Notice>();
  const [question, setQuestion] = useState<Question>();
  const [busy, setBusy] = useState<"update" | "other">();
  const file = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  // An imported car can be below the visible part of the list.
  useEffect(() => { void row.current?.scrollIntoView({ block: "nearest" }); }, [openId, profiles]);

  const found = useMemo(() => {
    const matches = searchTerms(query);
    return profiles.filter(({ profile: { id, meta } }) =>
      matches([id, meta.make, meta.model, meta.platform, ...(meta.tested_transmissions ?? [])].join(" ")))
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  }, [profiles, query]);
  const car = found.find(p => p.profile.id === openId) ?? found.find(p => p.profile.id === selectedProfileId) ?? found[0];
  const controls = useMemo(() => car ? controlsOf(car.profile) : [], [car]);
  const missing = REQUIRED.filter(([id]) => !controls.some(c => c.signals.includes(id))).map(([, name]) => name);

  /** Only one action runs at a time. Its result replaces the previous message. A cancelled action has no result. */
  const run = async (action: () => Promise<string | Notice | undefined>, kind: "update" | "other" = "other") => {
    setMessage(undefined);
    setQuestion(undefined);
    setBusy(kind);
    try {
      const result = await action();
      if (result) setMessage(typeof result === "string" ? { text: result } : result);
    } catch (e) {
      setMessage({ text: String(e), error: true });
    } finally {
      setBusy(undefined);
    }
  };

  const update = () => run(async () => {
    const report = await onUpdate();
    return [t.updated(report.synced_ids.length > 0, report.retained),
      report.requires_app_update.length ? t.needsUpdate(report.requires_app_update) : ""].filter(Boolean).join(" ");
  }, "update");
  const add = (json: string) => run(async () => {
    const id = await onAdd(json);
    setQuery("");
    setOpenId(id);
    return t.added;
  });
  const chooseFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = "";
    if (!chosen) return;
    setMessage(undefined);
    if (chosen.size > 2 * 1024 * 1024) return setMessage({ text: t.tooLarge, error: true });
    let json: string, id: unknown;
    try {
      json = await chosen.text();
      id = JSON.parse(json)?.id;
    } catch { return setMessage({ text: t.invalidFile, error: true }); }
    if (typeof id !== "string") return setMessage({ text: t.invalidFile, error: true });
    const old = profiles.find(p => p.profile.id === id);
    if (old) setQuestion({ kind: "replace", name: nameOf(old), json, own: old.layer === "user" });
    else await add(json);
  };
  const remove = (old: LoadedProfile) => run(async () =>
    await onRemove(old.profile.id) ? t.resetDone(nameOf(old)) : t.removed(nameOf(old)));

  const dialog = question?.kind === "replace"
    ? { title: t.replaceTitle(question.name), text: question.own ? t.replaceOwn : t.replaceCatalog, action: t.replace, danger: question.own, run: () => add(question.json) }
    : question && { title: t.removeTitle(nameOf(question.car)), text: t.removeText, action: question.car.overrides_catalog ? t.resetShort : t.removeShort, danger: true, run: () => remove(question.car) };
  const meta = car?.profile.meta;

  return <>
    <Toast notice={message} onChange={setMessage}/>
    <input ref={file} type="file" accept=".json,application/json" hidden onChange={chooseFile}/>
    <div className="split">
      <section className="card split-list">
        <div className="list-search"><input type="search" placeholder={t.search} aria-label={t.search} value={query} onChange={e => setQuery(e.target.value)}/></div>
        <div className="control-list">
          {([[t.fromGithub, found.filter(p => p.layer !== "user")], [t.imported, found.filter(p => p.layer === "user")]] as const)
            .filter(([, list]) => list.length).map(([group, list]) => <section key={group} aria-label={group}><h3>{group}</h3>{list.map(p =>
          <button key={p.profile.id} ref={p === car ? row : undefined} type="button" className="list-row car-row" aria-pressed={p === car} onClick={() => setOpenId(p.profile.id)}>
            <b>{nameOf(p)}<small>{p.profile.meta.years ? t.years(p.profile.meta.years) : p.profile.meta.platform}</small></b>
            {p.profile.id === selectedProfileId && <Check className="in-use" size={18} aria-label={t.inUse}/>}
          </button>)}</section>)}
          {!found.length && <p className="muted">{t.noMatch}</p>}
        </div>
        <p className="list-help"><AddYourCar text={t.notInList}/></p>
        <div className="list-footer"><button type="button" className="btn" disabled={!!busy} onClick={update}><CloudDownload size={17}/>{busy === "update" ? t.updating : t.update}</button>
          <button type="button" className="btn" disabled={!!busy} onClick={() => file.current?.click()}><Upload size={17}/>{t.importFile}</button></div>
      </section>

      <section className="card control-editor car-details">
        {car && meta ? <>
          <header>
            <h2>{nameOf(car)}{car.layer === "user" && <span className="tag">{t.imported}</span>}</h2>
            <div className="row">
              {car.profile.id === selectedProfileId ? <span className="use-state"><Check size={17}/>{t.inUse}</span>
                : <button type="button" className="btn btn-primary" onClick={() => onUse(car.profile.id)}>{t.use}</button>}
              <Menu label={t.more} align="end" button={<MoreVertical size={17}/>}>{close => <>
                <button type="button" role="menuitem" disabled={!!busy} onClick={() => { close(); void run(async () => {
                  const path = await api.exportVehicleProfile(car.profile);
                  return path ? { text: t.saved(path), file: true } : undefined;
                }); }}><Download size={17}/>{t.saveFile}</button>
                {car.layer === "user" && <button type="button" role="menuitem" className="separate" disabled={!!busy} onClick={() => { close(); setQuestion({ kind: "remove", car }); }}>
                  {car.overrides_catalog ? <><RotateCcw size={17}/>{t.reset}</> : <><Trash2 size={17}/>{t.remove}</>}</button>}
              </>}</Menu>
            </div>
          </header>
          {(meta.years || !!meta.tested_transmissions?.length) && <dl className="car-facts">
            {meta.years && <div><dt>{t.modelYears}</dt><dd>{t.years(meta.years)}</dd></div>}
            {!!meta.tested_transmissions?.length && <div><dt>{t.gearbox(meta.tested_transmissions.length)}</dt><dd>{meta.tested_transmissions.join(", ")}</dd></div>}
          </dl>}
          {car.layer === "retained" && <p className="muted">{t.retained}</p>}
          {missing.length > 0 && <div className="alert warn">{t.needsProfile(missing)}</div>}
          {car.layer === "user" && <p className="muted">{t.importedText}{car.overrides_catalog && ` ${t.ownCopy}`}</p>}
          <ControlSummary key={car.profile.id} controls={controls} tips={meta.tips}/>
          <footer><span>{t.chooseKeys}</span><button type="button" className="btn" onClick={() => onSetUp(car.profile.id)}><Sliders size={17}/>{t.setUp}</button></footer>
        </> : <p className="muted">{t.noMatch}</p>}
      </section>
    </div>
    {dialog && <Dialog label={dialog.title} onClose={() => setQuestion(undefined)}><form onSubmit={e => { e.preventDefault(); void dialog.run(); }}>
      <h2>{dialog.title}</h2><p>{dialog.text}</p>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={() => setQuestion(undefined)}>{t.cancel}</button>
        <button type="submit" className={`btn ${dialog.danger ? "btn-stop" : "btn-primary"}`}>{dialog.action}</button>
      </div>
    </form></Dialog>}
  </>;
}
