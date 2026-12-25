import { api } from "../api";
import { settings } from "../locales/en/settings";
import { useState, useEffect } from "react";
import { RefreshCw, Copy, Check, ExternalLink } from "lucide-react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import type { AppBuildInfo, PrerequisiteItem } from "../types";

interface Props {
  developer: boolean;
  onDeveloperChange: (enabled: boolean) => void;
  buildInfo: AppBuildInfo | null;
  prerequisites: PrerequisiteItem[];
}

export function SettingsPage({ buildInfo, prerequisites, developer, onDeveloperChange }: Props) {
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);

  const [available, setAvailable] = useState<Update | null>(null);
  useEffect(() => () => { if (available) void available.close(); }, [available]);

  const handleCheckAppUpdate = async () => {
    setChecking(true);
    try {
      if (available) {
        setUpdateStatus(settings.installing);
        await available.download();
        // The Windows installer ends this process at once. Release game output first.
        await api.stopSession();
        await available.install();
        await relaunch();
        return;
      }
      setUpdateStatus(settings.checking);
      const update = await check({ timeout: 15000 });
      setAvailable(update);
      setUpdateStatus(update ? settings.available(update.version) : settings.latest);
    } catch {
      setUpdateStatus(available ? settings.installFailed : settings.checkFailed);
    } finally {
      setChecking(false);
    }
  };

  const versionStr = buildInfo ? `v${buildInfo.version}` : "v0.1.0";
  const commitStr = buildInfo?.git_commit ?? "local";
  const platformStr = buildInfo ? `${buildInfo.os} / ${buildInfo.arch}` : "desktop";
  const identityText = `OBD2Joy ${versionStr} (${commitStr}) — ${platformStr}`;

  const handleCopy = async () => {
    await navigator.clipboard?.writeText(identityText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      <div className="card">
        <div className="settings-update-row">
          <div>
            <div className="card-title" style={{ marginBottom: 4 }}>
              Application Updates
            </div>
            <div className="muted">
              {updateStatus ?? "Check for newer releases."}
            </div>
          </div>
          <button
            className="btn btn-primary"
            style={{ minWidth: 170 }}
            disabled={checking}
            onClick={handleCheckAppUpdate}
          >
            <RefreshCw size={15} />
            {available ? settings.install : settings.check}
          </button>
        </div>
      </div>

      <div className="card">
        <label className="settings-update-row" style={{ cursor: "pointer" }}>
          <span>
            <strong className="card-title" style={{ display: "block", marginBottom: 4 }}>{settings.developer}</strong>
            <span className="muted">{settings.developerInfo}</span>
          </span>
          <input type="checkbox" aria-label={settings.developer} checked={developer}
            onChange={event => onDeveloperChange(event.target.checked)} />
        </label>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="row" style={{ gap: 10 }}>
            <div className="brand-mark">2J</div>
            <div>
              <div className="card-title">About OBD2Joy</div>
              <div className="muted">Universal OBD-II / UDS / CAN game controller bridge</div>
            </div>
          </div>
          <button className="btn btn-sm" onClick={handleCopy}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? "Copied" : "Copy Build Info"}
          </button>
        </div>

        <div className="kv-grid">
          <div className="kv-item">
            <span className="kv-label">Version</span>
            <span className="kv-value mono">{versionStr}</span>
          </div>
          <div className="kv-item">
            <span className="kv-label">Build Commit</span>
            <span className="kv-value mono">{commitStr}</span>
          </div>
          <div className="kv-item">
            <span className="kv-label">Platform</span>
            <span className="kv-value mono">{platformStr}</span>
          </div>
          <div className="kv-item">
            <span className="kv-label">Repository</span>
            <a
              className="kv-value mono"
              href="https://github.com/NightMean/OBD2Joy"
              target="_blank"
              rel="noreferrer"
            >
              NightMean/OBD2Joy
            </a>
          </div>
        </div>
      </div>

      {prerequisites.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">Driver Status</div>
          </div>
          <div className="prereq-list">
            {prerequisites.map((item) => (
              <div key={item.id} className="prereq-row">
                <div className="prereq-info">
                  <div className="row" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>{item.name}</strong>
                    <span
                      className={`badge ${
                        item.status === "ready"
                          ? "verified"
                          : item.status === "missing"
                          ? "missing"
                          : "generic"
                      }`}
                    >
                      {item.status === "ready"
                        ? "Installed"
                        : item.status === "missing"
                        ? "Not Installed"
                        : item.required_for}
                    </span>
                  </div>
                  <span className="muted">{item.detail}</span>
                </div>
                {item.action_url && (
                  <a
                    href={item.action_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm btn-primary"
                  >
                    <ExternalLink size={13} />
                    {item.action_label ?? "Download"}
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
