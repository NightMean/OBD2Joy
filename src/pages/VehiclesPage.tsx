import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { CloudDownload, Download, MoreVertical, RotateCcw, Sliders, Trash2, Upload } from "lucide-react";
import { api } from "../api";
import { ControlIcon } from "../components/ControlIcon";
import { Dialog } from "../components/Dialog";
import { Menu } from "../components/Menu";
import { VehicleTips } from "../components/VehicleTips";
import { controlsOf, type Control } from "../controls";
import { controls as controlText } from "../locales/en/controls";
import { vehicles as t } from "../locales/en/vehicles";
import { searchTerms } from "../search";
import type { LoadedProfile, ProfileSyncReport } from "../types";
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
/** A profile without a tag was tested in the car. */
const tagOf = ({ profile: { meta } }: LoadedProfile) =>
  meta.status === "generic" ? t.basic : meta.status === "base" || meta.status === "experimental" ? t.untested : undefined;

const REQUIRED: [string, string][] = [
  ["steering_angle", controlText.steering], ["brake", controlText.brake], ["accelerator", controlText.accelerator],
];
const GROUPS: [string, RegExp][] = [
  [t.groups.car, /belt|park_sensor|parking_sensor/],
  [t.groups.lights, /light|fog|beam|blinker|turn_signal|indicator|hazard/],
  [t.groups.driving, /steering|clutch|brake|accelerator|gear|paddle|shift|cruise|sport|drive_mode|traction|stability|esc|lane|rpm|speed/],
  [t.groups.comfort, /wiper|heat|hvac|climate|recirc|condition|volume|mute|track|media|phone|call|voice|window|seat/],
];
const ORDER = [t.groups.driving, t.groups.lights, t.groups.comfort, t.groups.car];

function ControlSummary({ controls }: { controls: Control[] }) {
  const [all, setAll] = useState(false);
  const limit = 11, more = controls.length > limit + 1;
  const chip = (c: Control) => <span key={c.id}><ControlIcon id={c.id}/>{c.name}</span>;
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
          {more && <button type="button" onClick={() => setAll(true)}>{t.moreControls(controls.length - limit)}</button>}
        </div>}
  </>;
}

type Question = { kind: "replace"; name: string; json: string; own: boolean } | { kind: "remove"; car: LoadedProfile };

export function VehiclesPage({ profiles, selectedProfileId, onUse, onSetUp, onUpdate, onAdd, onRemove }: Props) {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(selectedProfileId);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [question, setQuestion] = useState<Question>();
  const [busy, setBusy] = useState<"update" | "other">();
  const file = useRef<HTMLInputElement>(null);

  const found = useMemo(() => {
    const matches = searchTerms(query);
    // The profiles for many cars come after the profiles for one car.
    const shared = (p: LoadedProfile) => ["base", "generic"].indexOf(p.profile.meta.status);
    return profiles.filter(({ profile: { id, meta } }) =>
      matches([id, meta.make, meta.model, meta.platform, ...(meta.tested_transmissions ?? [])].join(" ")))
      .sort((a, b) => shared(a) - shared(b) || nameOf(a).localeCompare(nameOf(b)));
  }, [profiles, query]);
  const car = found.find(p => p.profile.id === openId) ?? found.find(p => p.profile.id === selectedProfileId) ?? found[0];
  const controls = useMemo(() => car ? controlsOf(car.profile) : [], [car]);
  const missing = REQUIRED.filter(([id]) => !controls.some(c => c.signals.includes(id))).map(([, name]) => name);

  /** Only one action runs at a time. Its result replaces the previous message. A cancelled action has no result. */
  const run = async (action: () => Promise<string | undefined>, kind: "update" | "other" = "other") => {
    setMessage(undefined);
    setQuestion(undefined);
    setBusy(kind);
    try {
      const text = await action();
      if (text) setMessage({ text });
    } catch (e) {
      setMessage({ text: String(e), error: true });
    } finally {
      setBusy(undefined);
    }
  };

  const update = () => run(async () => {
    const report = await onUpdate();
    return [t.updated(report.synced_ids.length, report.retained),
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
    {message && <div role={message.error ? "alert" : "status"} className={`alert${message.error ? " err" : ""}`}><span>{message.text}</span></div>}
    <input ref={file} type="file" accept=".json,application/json" hidden onChange={chooseFile}/>
    <div className="split">
      <section className="card split-list">
        <div className="list-search"><input type="search" placeholder={t.search} aria-label={t.search} value={query} onChange={e => setQuery(e.target.value)}/></div>
        <div className="control-list">
          {found.map(p => <button key={p.profile.id} type="button" className="list-row car-row" aria-pressed={p === car} onClick={() => setOpenId(p.profile.id)}>
            <b>{nameOf(p)}<small>{p.profile.meta.years ? t.years(p.profile.meta.years) : p.profile.meta.status === "generic" ? t.standard : p.profile.meta.platform}</small></b>
            {p.profile.id === selectedProfileId ? <span className="tag in-use">{t.inUse}</span> : tagOf(p) && <span className="tag">{tagOf(p)}</span>}
          </button>)}
          {!found.length && <p className="muted">{t.noMatch}</p>}
        </div>
        <div className="list-footer"><button type="button" className="btn" disabled={!!busy} onClick={update}><CloudDownload size={17}/>{busy === "update" ? t.updating : t.update}</button></div>
      </section>

      <section className="card control-editor car-details">
        {car && meta ? <>
          <header>
            <h2>{nameOf(car)}</h2>
            <div className="row">
              {car.profile.id === selectedProfileId ? <span className="tag in-use">{t.inUse}</span>
                : <button type="button" className="btn btn-primary" onClick={() => onUse(car.profile.id)}>{t.use}</button>}
              <Menu label={t.more} align="end" button={<MoreVertical size={17}/>}>{close => <>
                <button type="button" role="menuitem" disabled={!!busy} onClick={() => { close(); file.current?.click(); }}><Upload size={17}/>{t.addFile}</button>
                <button type="button" role="menuitem" disabled={!!busy} onClick={() => { close(); void run(async () => {
                  const path = await api.exportVehicleProfile(car.profile);
                  return path ? t.saved(path) : undefined;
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
          {car.layer === "user" && car.overrides_catalog && <p className="muted">{t.ownCopy}</p>}
          {missing.length > 0 && <div className="alert warn">{t.needsProfile(missing)}</div>}
          {!missing.length && tagOf(car) === t.untested && <div className="alert warn">{t.untestedText}</div>}
          <ControlSummary key={car.profile.id} controls={controls}/>
          <VehicleTips key={`${car.profile.id} tips`} tips={meta.tips}/>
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
