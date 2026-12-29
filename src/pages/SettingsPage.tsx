import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, Download, ExternalLink, Heart, RefreshCw } from "lucide-react";
import { api } from "../api";
import type { AppUpdate } from "../appUpdate";
import { SupportLinks } from "../components/SupportLinks";
import { Toggle } from "../components/Toggle";
import { settings as t } from "../locales/en/settings";
import { support } from "../locales/en/support";
import { PRESS_A_DELAYS, type Preferences } from "../preferences";
import type { AppBuildInfo, PlatformCapabilities, PrerequisiteItem, StartupSettings } from "../types";
import "./controls.css";
import "./settings.css";

interface Props {
  update: AppUpdate;
  buildInfo: AppBuildInfo | null;
  prerequisites: PrerequisiteItem[];
  capabilities: PlatformCapabilities | null;
  preferences: Preferences;
  onPreferences: (patch: Partial<Preferences>) => void;
  developer: boolean;
  onDeveloper: (on: boolean) => void;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="settings-section"><h2>{title}</h2><div>{children}</div></section>;
}

function Row({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return <div className="setting-row"><div><b>{title}</b>{hint && <span>{hint}</span>}</div><div>{children}</div></div>;
}

const INTERFACE_SIZES = [80, 90, 100, 125];

/** The names of the system requirements, by the ID that the backend reports. */
const REQUIREMENTS: Record<string, { name: string; missing: string; text: string }> = {
  vigembus: { name: t.driver, missing: t.driverMissing, text: t.driverMissingText },
  linux_uinput: { name: t.inputAccess, missing: t.inputMissing, text: t.inputMissingText },
  macos_accessibility: { name: t.keyAccess, missing: t.keyAccess, text: t.keyAccessText },
};

export function SettingsPage({ update, buildInfo, prerequisites, capabilities, preferences, onPreferences, developer, onDeveloper }: Props) {
  const [copied, setCopied] = useState(false);
  const [startup, setStartup] = useState<StartupSettings>();
  const [startupError, setStartupError] = useState("");

  useEffect(() => { api.getStartup().then(setStartup, e => setStartupError(t.startupUnknown(String(e)))); }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copyBuild = async () => {
    if (!buildInfo) return;
    await navigator.clipboard.writeText(`OBD2Joy ${buildInfo.version} (${buildInfo.git_commit}), ${buildInfo.os} ${buildInfo.arch}`);
    setCopied(true);
  };
  /** The computer owns these settings, so read them again after each change. */
  const changeStartup = async (change: Promise<void>) => {
    setStartupError("");
    try {
      await change;
    } catch (e) {
      setStartupError(t.startupFailed(String(e)));
    }
    await api.getStartup().then(setStartup, e => setStartupError(t.startupUnknown(String(e))));
  };

  const known = prerequisites.filter(p => REQUIREMENTS[p.id]);
  return <section className="card settings">
    <div className="settings-rows">
      {known.filter(p => p.status === "missing").map(p => <div key={p.id} role="alert" className="settings-missing">
        <div><b>{REQUIREMENTS[p.id].missing}</b><span>{REQUIREMENTS[p.id].text}</span></div>
        {p.action_url && <a className="btn btn-primary" href={p.action_url} target="_blank" rel="noreferrer"><Download size={17}/>{t.installDriver}</a>}
      </div>)}
      {startupError && <div role="alert" className="alert err">{startupError}</div>}

      <Section title={t.updates}>
        <Row title={buildInfo ? t.version(buildInfo.version) : ""} hint={update.status && <span role="status">{update.status}</span>}>
          <button type="button" className="btn btn-sm" onClick={copyBuild}>{copied ? <Check size={16}/> : <Copy size={16}/>}{copied ? t.copied : t.copyBuild}</button>
          <a className="btn btn-sm" href="https://github.com/NightMean/OBD2Joy" target="_blank" rel="noreferrer"><ExternalLink size={16}/>{t.source}</a>
          <button type="button" className={`btn btn-sm${update.available ? " btn-primary" : ""}`} disabled={update.busy} onClick={update.run}>
            {update.available ? <Download size={16}/> : <RefreshCw size={16}/>}{update.available ? t.install : t.check}
          </button>
        </Row>
        <Row title={t.checkOnOpen}><Toggle label={t.checkOnOpen} on={preferences.checkForUpdates} onChange={checkForUpdates => onPreferences({ checkForUpdates })}/></Row>
      </Section>

      <Section title={t.general}>
        <Row title={t.interfaceSize}>
          <select aria-label={t.interfaceSize} value={startup?.interface_size ?? ""} disabled={!startup} onChange={e => changeStartup(api.setInterfaceSize(Number(e.target.value)))}>
            {INTERFACE_SIZES.map(size => <option key={size} value={size}>{t.percent(size)}</option>)}
          </select>
        </Row>
        <Row title={t.signIn}><Toggle label={t.signIn} on={!!startup?.sign_in} disabled={!startup} onChange={on => changeStartup(api.setStartAtSignIn(on))}/></Row>
        <Row title={t.minimized}><Toggle label={t.minimized} on={!!startup?.minimized} disabled={!startup} onChange={on => changeStartup(api.setStartMinimized(on))}/></Row>
        <Row title={t.connect} hint={t.connectHint}><Toggle label={t.connect} on={preferences.connect} onChange={connect => onPreferences({ connect })}/></Row>
      </Section>

      {(capabilities?.supports_gamepad || known.some(p => p.status !== "missing")) && <Section title={t.output}>
        {known.filter(p => p.status !== "missing").map(p => {
          const ready = p.status === "ready";
          return <Row key={p.id} title={REQUIREMENTS[p.id].name} hint={ready ? undefined : REQUIREMENTS[p.id].text}>
            <span className={`setting-state${ready ? " ready" : ""}`}>{!ready ? t.notAllowed : p.id === "vigembus" ? t.installed : t.allowed}</span>
          </Row>;
        })}
        {capabilities?.supports_gamepad && <Row title={t.pressADelay} hint={t.pressADelayHint}>
          <select aria-label={t.pressADelay} value={preferences.pressADelay} onChange={e => onPreferences({ pressADelay: Number(e.target.value) })}>
            {PRESS_A_DELAYS.map(s => <option key={s} value={s}>{t.seconds(s)}</option>)}
          </select>
        </Row>}
      </Section>}

      <Section title={t.advanced}>
        <Row title={t.developer} hint={t.developerHint}><Toggle label={t.developer} on={developer} onChange={onDeveloper}/></Row>
      </Section>
    </div>
    <footer><div className="settings-support"><Heart size={20}/><b>{support.title}</b><SupportLinks/></div></footer>
  </section>;
}
