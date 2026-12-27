import { VehicleTips } from "../components/VehicleTips";
import { api } from "../api";
import { useMemo, useRef, useState } from "react";
import { CloudDownload, Download, Upload, Check, Sliders, ChevronDown, ChevronRight, RotateCcw, Trash2 } from "lucide-react";
import { TestedTransmissions } from "../components/TestedTransmissions";
import { vehicles } from "../locales/en/vehicles";
import { searchTerms } from "../search";
import type { LoadedProfile, ProfileStatus, ProfileSyncReport } from "../types";

interface Props {
  profiles: LoadedProfile[];
  selectedProfileId: string;
  onSelectProfile: (id: string) => void;
  onConfigureControls: (id: string) => void;
  onSyncProfiles: () => Promise<ProfileSyncReport>;
  onImportProfileJson: (rawJson: string) => Promise<string>;
  onRemoveUserProfile: (id: string) => Promise<boolean>;
}

export function ProfilesPage({
  profiles,
  selectedProfileId,
  onSelectProfile,
  onConfigureControls,
  onSyncProfiles,
  onImportProfileJson,
  onRemoveUserProfile,
}: Props) {
  const [query, setQuery] = useState("");
  const [make, setMakeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | ProfileStatus>("all");
  const [inspectedId, setInspectedId] = useState<string>(selectedProfileId);
  const [showTechDetails, setShowTechDetails] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [syncReport, setSyncReport] = useState<ProfileSyncReport | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; text: string; local: boolean } | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const makes = useMemo(() => {
    const set = new Set(profiles.map((lp) => lp.profile.meta.make));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [profiles]);

  // The last vehicle of the selected make can be removed.
  const makeFilter = makes.includes(make) ? make : "all";

  const filtered = useMemo(() => {
    const matches = searchTerms(query);
    return profiles.filter((lp) => {
      const p = lp.profile;
      if (makeFilter !== "all" && p.meta.make !== makeFilter) return false;
      if (statusFilter !== "all" && p.meta.status !== statusFilter) return false;
      const { make, model, platform, tested_transmissions } = p.meta;
      return matches([p.id, make, model, platform, ...(tested_transmissions ?? [])].join(" "));
    });
  }, [profiles, query, makeFilter, statusFilter]);

  const inspected =
    filtered.find((lp) => lp.profile.id === inspectedId) ??
    filtered.find((lp) => lp.profile.id === selectedProfileId) ??
    filtered[0] ??
    null;

  const enabledSignals = Object.entries(inspected?.profile.signals ?? {}).filter(([, signal]) => signal.enabled);

  const handleSync = async () => {
    setSyncReport(null);
    setConfirmRemoveId(null);
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const rep = await onSyncProfiles();
      setSyncReport(rep);
    } catch (e) {
      setError(String(e));
    } finally {
      setSyncing(false);
    }
  };

  const importFile = async (text: string) => {
    setBusy(true);
    setPending(null);
    try {
      const id = await onImportProfileJson(text);
      setQuery("");
      setMakeFilter("all");
      setStatusFilter("all");
      setInspectedId(id);
      setNotice(vehicles.imported);
    } catch (err) {
      setError(String(err));
    } finally { setBusy(false); }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setNotice(null);
    setPending(null);
    setConfirmRemoveId(null);
    setSyncReport(null);
    if (file.size > 2 * 1024 * 1024) return setError(vehicles.tooLarge);
    try {
      const text = await file.text();
      const id = JSON.parse(text)?.id;
      if (typeof id !== "string") return setError(vehicles.invalidFile);
      const old = profiles.find(p => p.profile.id === id);
      if (old) setPending({ id, text, local: old.layer === "user" });
      else await importFile(text);
    } catch {
      setError(vehicles.invalidFile);
    }
  };

  const exportFile = async () => {
    if (!inspected) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setConfirmRemoveId(null);
    setSyncReport(null);
    try {
      setNotice(vehicles.exported(await api.exportVehicleProfile(inspected.profile)));
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };

  const handleRemoveLocal = async (id: string) => {
    setBusy(true);
    setConfirmRemoveId(null);
    setError(null);
    setNotice(null);
    setSyncReport(null);
    try {
      const restored = await onRemoveUserProfile(id);
      setNotice(restored ? vehicles.resetDone(id) : vehicles.removedDone(id));
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="catalog-toolbar">
        <div className="catalog-toolbar-filters">
          <input
            type="text"
            style={{ flex: 1, minWidth: 180 }}
            aria-label={vehicles.search}
            title={vehicles.search}
            placeholder={vehicles.searchHint}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            style={{ width: 150 }}
            aria-label="Filter by make"
            value={makeFilter}
            onChange={(e) => setMakeFilter(e.target.value)}
          >
            <option value="all">All Makes</option>
            {makes.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select
            style={{ width: 140 }}
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | ProfileStatus)}
          >
            <option value="all">All Status</option>
            <option value="verified">Verified</option>
            <option value="community">Community</option>
            <option value="experimental">Experimental</option>
            <option value="base">Platform Base</option>
            <option value="generic">Generic</option>
          </select>
        </div>

        <div className="catalog-toolbar-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            onChange={handleFileChange}
          />
          <button className="btn" disabled={busy || syncing} onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} />
            Import JSON
          </button>
          <button className="btn btn-primary" disabled={syncing || busy || !!pending || (!!inspected && confirmRemoveId === inspected.profile.id)} onClick={handleSync}>
            <CloudDownload size={14} />
            {syncing ? "Syncing..." : "Sync from GitHub"}
          </button>
        </div>
      </div>

      {pending && <div className="alert warn" style={{ flexWrap: "wrap" }}>
        <span>{vehicles.existing(pending.id, pending.local)}</span>
        <button className="btn btn-sm" disabled={busy} onClick={() => setPending(null)}>{vehicles.cancel}</button>
        <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => importFile(pending.text)}>
          {pending.local ? vehicles.replace : vehicles.override}
        </button>
      </div>}

      {error && (
        <div className="alert err">
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="alert">
          <span style={{ overflowWrap: "anywhere" }}>{notice}</span>
        </div>
      )}

      {syncReport && (
        <div className="alert">
          <div>
            {vehicles.syncResult(syncReport.synced_ids.length, syncReport.retained)}
            {syncReport.requires_app_update.length > 0 && (
              <div style={{ marginTop: 4, color: "#fde047" }}>
                Requires newer OBD2Joy version: {syncReport.requires_app_update.join(", ")}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="master-detail">
        {/* Left pane: compact scalable vehicle list */}
        <div className="vehicle-list-pane">
          <div className="vehicle-list-header">
            <span>Vehicles</span>
            <span className="mono">
              {filtered.length} / {profiles.length}
            </span>
          </div>
          <div className="vehicle-list-scroll">
            {filtered.length === 0 ? (
              <div className="muted" style={{ padding: 14 }}>
                No matching vehicles.
              </div>
            ) : (
              filtered.map((lp) => {
                const p = lp.profile;
                const isInspected = inspected?.profile.id === p.id;
                const isActive = selectedProfileId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`vehicle-list-item ${isInspected ? "selected" : ""}`}
                    onClick={() => {
                      setInspectedId(p.id);
                      setConfirmRemoveId(null);
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {p.meta.make} {p.meta.model}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {p.meta.platform ?? p.id}
                        {p.meta.years ? ` • ${p.meta.years[0]}–${p.meta.years[1]}` : ""}
                      </div>
                    </div>
                    <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                      {isActive && <span className="badge verified">Active</span>}
                      {!isActive && (
                        <span
                          className={`badge ${
                            p.meta.status === "verified"
                              ? "verified"
                              : p.meta.status === "base"
                              ? "compatible"
                              : "generic"
                          }`}
                        >
                          {p.meta.status === "base" ? "base" : p.meta.status}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right pane: rich vehicle inspector */}
        <div className="vehicle-detail-pane">
          {!inspected ? (
            <div className="muted" style={{ margin: "auto" }}>
              Select a vehicle from the list to inspect its supported sensors and details.
            </div>
          ) : (
            <>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <h2 style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.02em" }}>
                    {inspected.profile.meta.make} {inspected.profile.meta.model}
                  </h2>
                  <div className="muted" style={{ marginTop: 3 }}>
                    {inspected.profile.meta.platform ?? "Standard"}
                    {inspected.profile.meta.years
                      ? ` • ${inspected.profile.meta.years[0]}–${inspected.profile.meta.years[1]}`
                      : ""}
                    {` • Source: ${inspected.layer}`}
                  </div>
                </div>
                <span
                  className={`badge ${
                    inspected.profile.meta.status === "verified"
                      ? "verified"
                      : inspected.profile.meta.status === "base"
                      ? "compatible"
                      : "generic"
                  }`}
                >
                  {inspected.profile.meta.status === "base"
                    ? "Platform Base"
                    : inspected.profile.meta.status}
                </span>
              </div>

              {inspected.layer === "retained" && <div className="alert">{vehicles.retained}</div>}
              {inspected.layer === "user" && inspected.overrides_catalog && (
                confirmRemoveId === inspected.profile.id ? (
                  <div className="alert warn">
                    <span>{vehicles.confirmReset(inspected.profile.id)}</span>
                    <div className="row" style={{ gap: 8 }}>
                      <button className="btn btn-sm" disabled={busy} onClick={() => setConfirmRemoveId(null)}>
                        {vehicles.cancel}
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        disabled={busy || syncing}
                        onClick={() => handleRemoveLocal(inspected.profile.id)}
                      >
                        <RotateCcw size={13} /> {vehicles.resetToCatalog}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="alert warn">
                    <span>{vehicles.userOverride}</span>
                    <button
                      className="btn btn-sm"
                      disabled={busy || syncing}
                      onClick={() => setConfirmRemoveId(inspected.profile.id)}
                    >
                      <RotateCcw size={13} /> {vehicles.resetToCatalog}
                    </button>
                  </div>
                )
              )}
              {inspected.layer === "user" && !inspected.overrides_catalog && confirmRemoveId === inspected.profile.id && (
                <div className="alert warn">
                  <span>{vehicles.confirmRemove(inspected.profile.id)}</span>
                  <div className="row" style={{ gap: 8 }}>
                    <button className="btn btn-sm" disabled={busy} onClick={() => setConfirmRemoveId(null)}>
                      {vehicles.cancel}
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      disabled={busy || syncing}
                      onClick={() => handleRemoveLocal(inspected.profile.id)}
                    >
                      <Trash2 size={13} /> {vehicles.removeLocal}
                    </button>
                  </div>
                </div>
              )}
              {inspected.profile.meta.notes && (
                <p className="muted" style={{ lineHeight: 1.55, fontSize: 13 }}>
                  {inspected.profile.meta.notes}
                </p>
              )}

              <div>
                <div className="detail-section-label">
                  Enabled controls ({enabledSignals.length})
                </div>
                <div className="chip-grid">
                  {enabledSignals.length === 0 && <span className="muted">This profile has no enabled inputs.</span>}
                  {enabledSignals.map(([key, sig]) => (
                    <span key={key} className="chip on">
                      {sig.label ?? key}
                    </span>
                  ))}
                </div>
              </div>

              <VehicleTips key={inspected.profile.id} tips={inspected.profile.meta.tips} />
              <div>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ padding: "0 6px" }}
                  onClick={() => setShowTechDetails((v) => !v)}
                >
                  {showTechDetails ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  Technical details
                </button>
                {showTechDetails && (
                  <div className="kv-grid" style={{ marginTop: 8 }}>
                    <TestedTransmissions meta={inspected.profile.meta}/>
                    <div className="kv-item">
                      <span className="kv-label">Profile ID</span>
                      <span className="kv-value mono">{inspected.profile.id}</span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">Connection Method</span>
                      <span className="kv-value mono">{inspected.profile.transport.mode}</span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">Base Profile</span>
                      <span className="kv-value mono">
                        {inspected.profile.extends ?? "None (Standalone)"}
                      </span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">Auto-Detect Rules</span>
                      <span className="kv-value mono">
                        {inspected.profile.identification.ecu_fingerprints.length} ECU check(s)
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div
                className="row"
                style={{
                  marginTop: "auto",
                  flexWrap: "wrap",
                  paddingTop: 14,
                  borderTop: "1px solid var(--border)",
                  justifyContent: "flex-end",
                }}
              >
                {inspected.layer === "user" && !inspected.overrides_catalog && (
                  <button
                    className="btn btn-sm btn-danger"
                    disabled={busy || syncing}
                    onClick={() => setConfirmRemoveId(inspected.profile.id)}
                  >
                    <Trash2 size={14} /> {vehicles.removeLocal}
                  </button>
                )}
                <button className="btn btn-sm" disabled={busy || syncing} onClick={exportFile}>
                  <Download size={14} /> {vehicles.exportFile}
                </button>
                <button
                  className="btn"
                  onClick={() => onConfigureControls(inspected.profile.id)}
                >
                  <Sliders size={14} />
                  Configure Controls
                </button>
                <button
                  className={`btn ${
                    selectedProfileId === inspected.profile.id ? "" : "btn-primary"
                  }`}
                  onClick={() => onSelectProfile(inspected.profile.id)}
                >
                  {selectedProfileId === inspected.profile.id ? (
                    <>
                      <Check size={14} /> Active Vehicle
                    </>
                  ) : (
                    "Use This Vehicle"
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
