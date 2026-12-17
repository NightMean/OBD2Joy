import { useEffect, useState, useCallback } from "react";
import { Gauge, Sliders, Car, Radar, Settings, ScrollText } from "lucide-react";
import appIcon from "../assets/icon.svg";
import { api } from "./api";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { HelpPopover } from "./components/HelpPopover";
import { DrivePage } from "./pages/DrivePage";
import { BindingsPage } from "./pages/BindingsPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { DiscoveryPage } from "./pages/DiscoveryPage";
import { LogsPage } from "./pages/LogsPage";
import { SettingsPage } from "./pages/SettingsPage";
import type {
  AppBuildInfo,
  AppLogEntry,
  BindingPreset,
  DetectionReport,
  LoadedProfile,
  PlatformCapabilities,
  PrerequisiteItem,
  SerialPortInfo,
  TelemetrySnapshot,
} from "./types";

type Tab = "drive" | "bindings" | "profiles" | "logs" | "settings" | "discovery";

const ONBOARD_KEY = "obd2joy_onboarded_v2";

const EMPTY_TELEMETRY: TelemetrySnapshot = {
  running: false,
  connected: false,
  status: "Not Connected",
  hz: 0,
  signals: {},
  digital_signals: {},
  output: {
    left_stick_x: 0,
    left_stick_y: 0,
    right_stick_x: 0,
    right_stick_y: 0,
    left_trigger: 0,
    right_trigger: 0,
    gamepad_buttons: [],
    keyboard_keys: [],
  },
};

export default function App() {
  const [tab, setTab] = useState<Tab>("drive");
  const [showWelcome, setShowWelcome] = useState<boolean>(
    () => localStorage.getItem(ONBOARD_KEY) !== "1"
  );
  const [buildInfo, setBuildInfo] = useState<AppBuildInfo | null>(null);
  const [capabilities, setCapabilities] = useState<PlatformCapabilities | null>(null);
  const [prerequisites, setPrerequisites] = useState<PrerequisiteItem[]>([]);
  const [logs, setLogs] = useState<AppLogEntry[]>([]);
  const [ports, setPorts] = useState<SerialPortInfo[]>([]);
  const [selectedPort, setSelectedPort] = useState("");
  const [baudRate, setBaudRate] = useState(115200);
  const [dryRun, setDryRun] = useState(true);

  const [profiles, setProfiles] = useState<LoadedProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [isManualOverride, setIsManualOverride] = useState(false);
  const [presets, setPresets] = useState<BindingPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(EMPTY_TELEMETRY);
  const [detection, setDetection] = useState<DetectionReport | null>(null);
  const [connecting, setConnecting] = useState(false);

  const loadProfiles = useCallback(async () => {
    try {
      const list = await api.listProfiles();
      setProfiles(list);
      setSelectedProfileId((cur) =>
        cur && list.some((p) => p.profile.id === cur) ? cur : ""
      );
    } catch (err) {
      setTelemetry((prev) => ({
        ...prev,
        error: `Failed to load vehicle profiles: ${String(err)}`,
      }));
    }
  }, []);

  const refreshPorts = useCallback(async () => {
    const list = await api.listSerialPorts();
    setPorts(list);
    if (list.length > 0) {
      setSelectedPort((cur) => cur || list[0].name);
    }
  }, []);

  const refreshPrereqs = useCallback(async () => {
    const list = await api.getPrerequisites();
    setPrerequisites(list);
  }, []);

  useEffect(() => {
    api.getBuildInfo().then(setBuildInfo).catch(() => {});
    api.getPlatformCapabilities().then(setCapabilities).catch(() => {});
    api.getLogs().then(setLogs).catch(() => {});
    refreshPrereqs().catch(() => {});
    loadProfiles().catch(() => {});
    refreshPorts().catch(() => {});
    api.listPresets().then((list) => {
      setPresets(list);
      setSelectedPresetId((cur) => cur || list[0]?.id || "");
    }).catch(() => {});

    let unlistenTelemetry: (() => void) | undefined;
    let unlistenLog: (() => void) | undefined;
    api.onTelemetry((snap) => setTelemetry(snap)).then((fn) => {
      unlistenTelemetry = fn;
    });
    api.onAppLog((entry) => {
      setLogs((prev) => [...prev.slice(-299), entry]);
    }).then((fn) => {
      unlistenLog = fn;
    });
    return () => {
      unlistenTelemetry?.();
      unlistenLog?.();
    };
  }, [loadProfiles, refreshPorts, refreshPrereqs]);

  const activeProfile =
    profiles.find((p) => p.profile.id === selectedProfileId)?.profile ?? null;
  const activePreset = presets.find((p) => p.id === selectedPresetId) ?? null;
  const errorLogCount = logs.filter((l) => l.level === "error").length;

  const startSessionWith = async (opts: {
    profileId: string;
    presetId: string;
    preview: boolean;
  }) => {
    const prof = profiles.find((p) => p.profile.id === opts.profileId)?.profile;
    const pres = presets.find((p) => p.id === opts.presetId);
    if (!prof || !pres) return;
    await api.startSession({
      port_name: selectedPort || null,
      baud_rate: baudRate,
      serial_timeout_ms: 350,
      simulate: false,
      dry_run: opts.preview,
      profile: prof,
      preset: pres,
    });
  };

  const handleScanVehicle = async () => {
    setConnecting(true);
    setTelemetry((prev) => ({ ...prev, error: undefined, status: "Scanning vehicle..." }));
    try {
      const report = await api.detectConnectedVehicle({
        portName: selectedPort || undefined,
        baudRate,
        simulate: false,
      });
      setDetection(report);
      if (report.recommended_profile_id) {
        setSelectedProfileId(report.recommended_profile_id);
        setIsManualOverride(false);
      }
      setTelemetry((prev) => ({ ...prev, status: "Vehicle scanned — confirm model" }));
    } catch (e) {
      setTelemetry((prev) => ({
        ...prev,
        error: String(e),
        running: false,
        status: "Not Connected",
      }));
    } finally {
      setConnecting(false);
    }
  };

  const handleConfirmAndStart = async () => {
    if (!selectedProfileId || !selectedPresetId) return;
    setTelemetry((prev) => ({ ...prev, error: undefined, status: "Connecting..." }));
    try {
      await startSessionWith({
        profileId: selectedProfileId,
        presetId: selectedPresetId,
        preview: dryRun,
      });
    } catch (e) {
      setTelemetry((prev) => ({ ...prev, error: String(e), running: false }));
    }
  };

  const handleDisconnect = async () => {
    await api.stopSession();
    setDetection(null);
  };

  const handleSetDryRun = async (nextPreview: boolean) => {
    setDryRun(nextPreview);
    if (telemetry.running) {
      try {
        await api.setSessionDryRun(nextPreview);
      } catch (e) {
        setTelemetry((prev) => ({ ...prev, error: String(e) }));
      }
    }
  };

  const handleChangeProfile = async (nextId: string) => {
    setSelectedProfileId(nextId);
    const matchesRecommended = detection?.recommended_profile_id === nextId;
    setIsManualOverride(!matchesRecommended);
    if (telemetry.running && selectedPresetId) {
      try {
        await startSessionWith({
          profileId: nextId,
          presetId: selectedPresetId,
          preview: dryRun,
        });
      } catch (e) {
        setTelemetry((prev) => ({ ...prev, error: String(e) }));
      }
    }
  };

  const handleSelectPreset = (id: string) => {
    setSelectedPresetId(id);
    const found = presets.find((p) => p.id === id);
    if (found && telemetry.running) {
      api.updateActivePreset(found).catch(() => {});
    }
  };

  const handleChangePreset = (next: BindingPreset) => {
    setPresets((prev) => prev.map((p) => (p.id === next.id ? next : p)));
    if (telemetry.running) {
      api.updateActivePreset(next).catch(() => {});
    }
  };

  const handleSavePreset = async (preset: BindingPreset) => {
    await api.saveUserPreset(preset);
  };

  const handleSyncProfiles = async () => {
    const rep = await api.syncGithubProfiles();
    await loadProfiles();
    return rep;
  };

  const handleImportProfileJson = async (rawJson: string) => {
    const id = await api.importUserProfileJson(rawJson);
    await loadProfiles();
    return id;
  };

  const handleClearLogs = async () => {
    await api.clearLogs().catch(() => {});
    setLogs([]);
  };

  if (showWelcome) {
    return (
      <WelcomeScreen
        prerequisites={prerequisites}
        onRefresh={() => refreshPrereqs().catch(() => {})}
        onFinish={() => {
          localStorage.setItem(ONBOARD_KEY, "1");
          setShowWelcome(false);
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img src={appIcon} alt="OBD2Joy" className="brand-icon" />
          <div className="brand-title">OBD2Joy</div>
        </div>

        <button className={`nav-btn ${tab === "drive" ? "active" : ""}`} onClick={() => setTab("drive")}>
          <Gauge size={16} /> Drive
        </button>
        <button
          className={`nav-btn ${tab === "bindings" ? "active" : ""}`}
          onClick={() => setTab("bindings")}
        >
          <Sliders size={16} /> Controls
        </button>
        <button className={`nav-btn ${tab === "profiles" ? "active" : ""}`} onClick={() => setTab("profiles")}>
          <Car size={16} /> Vehicles
        </button>
        <button className={`nav-btn ${tab === "logs" ? "active" : ""}`} onClick={() => setTab("logs")}>
          <ScrollText size={16} />
          <span style={{ flex: 1 }}>Logs</span>
          {errorLogCount > 0 && <span className="badge missing">{errorLogCount}</span>}
        </button>
        <button className={`nav-btn ${tab === "settings" ? "active" : ""}`} onClick={() => setTab("settings")}>
          <Settings size={16} /> Settings
        </button>

        <div className="nav-divider">Advanced</div>
        <button className={`nav-btn ${tab === "discovery" ? "active" : ""}`} onClick={() => setTab("discovery")}>
          <Radar size={16} /> Discovery
        </button>

        <div className="sidebar-footer">
          <span className="mono">{buildInfo ? `v${buildInfo.version}` : "v0.1.0"}</span>
          <span>{capabilities ? capabilities.os : ""}</span>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="status-pill">
            <span
              className={`dot ${
                telemetry.error ? "err" : telemetry.connected ? "ok" : ""
              }`}
            />
            <span>{telemetry.status}</span>
          </div>
          <div className="row" style={{ gap: 10 }}>
            {activeProfile && isManualOverride && (
              <span
                className="badge compatible"
                title="Manually selected vehicle profile — sensors may not match your car unless verified"
              >
                Manual Override: {activeProfile.meta.make} {activeProfile.meta.model}
              </span>
            )}
            {telemetry.running && (
              <>
                <span className="mono muted" title="Sensor reads per second from your car">
                  {telemetry.hz.toFixed(1)} Hz
                </span>
                <HelpPopover
                  title="Update Rate (Hz)"
                  body="How many times per second OBD2Joy reads steering and pedal data from your vehicle. Higher Hz gives smoother, lower-latency game controls."
                />
              </>
            )}
          </div>
        </header>

        <main className="page-scroll">
          {tab === "drive" && (
            <DrivePage
              ports={ports}
              selectedPort={selectedPort}
              setSelectedPort={setSelectedPort}
              baudRate={baudRate}
              setBaudRate={setBaudRate}
              dryRun={dryRun}
              onSetDryRun={handleSetDryRun}
              profiles={profiles}
              selectedProfileId={selectedProfileId}
              onChangeProfile={handleChangeProfile}
              presets={presets}
              selectedPresetId={selectedPresetId}
              onSelectPreset={handleSelectPreset}
              telemetry={telemetry}
              detection={detection}
              connecting={connecting}
              capabilities={capabilities}
              prerequisites={prerequisites}
              onRefreshPorts={refreshPorts}
              onRefreshPrereqs={() => refreshPrereqs().catch(() => {})}
              onScanVehicle={handleScanVehicle}
              onConfirmAndStart={handleConfirmAndStart}
              onCancelDetection={() => {
                setDetection(null);
                setTelemetry((prev) => ({ ...prev, status: "Not Connected" }));
              }}
              onDisconnect={handleDisconnect}
              onTapA={() => api.triggerTapA().catch(() => {})}
              onOpenControls={() => setTab("bindings")}
            />
          )}

          {tab === "bindings" && (
            <BindingsPage
              connected={telemetry.running}
              telemetry={telemetry}
              presets={presets}
              preset={activePreset}
              profile={activeProfile}
              onSelectPreset={handleSelectPreset}
              onChangePreset={handleChangePreset}
              onSavePreset={handleSavePreset}
              onGoToDrive={() => setTab("drive")}
              onOpenVehicles={() => setTab("profiles")}
            />
          )}

          {tab === "profiles" && (
            <ProfilesPage
              profiles={profiles}
              selectedProfileId={selectedProfileId}
              onSelectProfile={(id) => {
                handleChangeProfile(id);
                setTab("drive");
              }}
              onConfigureControls={(id) => {
                handleChangeProfile(id);
                setTab("bindings");
              }}
              onSyncProfiles={handleSyncProfiles}
              onImportProfileJson={handleImportProfileJson}
            />
          )}

          {tab === "logs" && <LogsPage logs={logs} onClear={handleClearLogs} />}

          {tab === "discovery" && (
            <DiscoveryPage
              selectedPort={selectedPort}
              baudRate={baudRate}
              simulate={false}
              onProfileSaved={() => loadProfiles().catch(() => {})}
            />
          )}

          {tab === "settings" && (
            <SettingsPage buildInfo={buildInfo} prerequisites={prerequisites} />
          )}
        </main>
      </div>
    </div>
  );
}
