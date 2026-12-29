import { useEffect, useRef, useState, useCallback } from "react";
import { api } from "./api";
import { useAppUpdate } from "./appUpdate";
import { lastSetup, outputIssue, previewIssue, rememberSetup } from "./setup";
import { calibrated, loadCalibrations, saveCalibrations, type Calibration } from "./calibration";
import { frame } from "./locales/en/frame";
import { connection } from "./locales/en/connection";
import { HelpPage, type HelpSection } from "./pages/HelpPage";
import { Rail, type Page } from "./components/Rail";
import { TopBar } from "./components/TopBar";
import { DrivePage } from "./pages/DrivePage";
import { BindingsPage } from "./pages/BindingsPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { discovery } from "./locales/en/discovery";
import { DiscoveryPage, NEW_DRAFT } from "./pages/DiscoveryPage";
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

const EMPTY_TELEMETRY: TelemetrySnapshot = {
  running: false,
  live: false,
  connected: false,
  status: frame.notConnected,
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
  const [developer, setDeveloper] = useState(() => localStorage.getItem("obd2joy.developer") === "on");
  const [tab, setTab] = useState<Page>("dashboard");
  const [helpSection, setHelpSection] = useState<HelpSection>("faq");
  const [buildInfo, setBuildInfo] = useState<AppBuildInfo | null>(null);
  const [capabilities, setCapabilities] = useState<PlatformCapabilities | null>(null);
  const [prerequisites, setPrerequisites] = useState<PrerequisiteItem[]>([]);
  const [logs, setLogs] = useState<AppLogEntry[]>([]);
  const [ports, setPorts] = useState<SerialPortInfo[]>([]);
  const [selectedPort, setSelectedPort] = useState("");
  const [baudRate, setBaudRate] = useState(() => lastSetup()?.baud ?? 115200);
  const [developerDraft, setDeveloperDraft] = useState(NEW_DRAFT);
  const appUpdate = useAppUpdate();
  const [capturing, setCapturing] = useState(false);
  const [commandError, setCommandError] = useState("");

  const [profiles, setProfiles] = useState<LoadedProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [presets, setPresets] = useState<BindingPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(EMPTY_TELEMETRY);
  const [detection, setDetection] = useState<DetectionReport | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [calibrations, setCalibrations] = useState(loadCalibrations);
  // The controls the running session uses. The selection can change while the adapter connects.
  const session = useRef<{ preset?: BindingPreset; calibration?: Calibration }>({});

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
    try {
      const list = await api.listSerialPorts();
      setPorts(list);
      setSelectedPort(cur => {
        const last = lastSetup()?.port;
        return list.find(p => p.name === cur)?.name ?? list.find(p => p.name === last)?.name ??
          list.find(p => p.port_type !== "pci" && !p.description.includes("Incoming"))?.name ?? "";
      });
    } catch (e) {
      setTelemetry(prev => ({ ...prev, error: String(e) }));
    }
  }, []);

  const refreshPrereqs = useCallback(async () => {
    const list = await api.getPrerequisites();
    setPrerequisites(list);
  }, []);

  // The self-test reads this mark. It proves that the page is drawn and can call the backend.
  useEffect(() => {
    if (buildInfo) document.documentElement.dataset.version = buildInfo.version;
  }, [buildInfo]);

  useEffect(() => {
    api.getBuildInfo().then(setBuildInfo).catch(() => {});
    const profilesLoaded = loadProfiles();
    refreshPorts();
    const setupLoaded = Promise.all([api.listPresets(), api.getPlatformCapabilities(), api.getPrerequisites()])
      .then(([list, caps, required]) => {
        setCapabilities(caps);
        setPrerequisites(required);
        setPresets(list);
        const saved = lastSetup()?.preset;
        const preferred = [saved, "xbox360_default", "keyboard_wasd"];
        const usable = preferred.find(id => !outputIssue(list.find(p => p.id === id), caps, required));
        const fallback = list.find(p => p.id === (caps.supports_gamepad ? "xbox360_default" : "keyboard_wasd"));
        setSelectedPresetId(cur => cur || usable || fallback?.id || list[0]?.id || "");
      }).catch(e => setTelemetry(prev => ({ ...prev, error: String(e) })));

    let unlistenTelemetry: (() => void) | undefined;
    let unlistenLog: (() => void) | undefined;
    let disposed = false;
    api.onTelemetry((snap) => {
      if (!disposed) { setTelemetry(snap); setConnecting(false); }
    }).then((fn) => {
      if (disposed) fn(); else unlistenTelemetry = fn;
    });
    const logsReady = api.onAppLog((entry) => {
      setLogs((prev) => [...prev.slice(-299), entry]);
    }).then((fn) => {
      if (disposed) fn(); else unlistenLog = fn;
    });
    // Loading can record warnings before the listener exists. Read the stored entries afterwards.
    Promise.all([profilesLoaded, setupLoaded, logsReady])
      .then(() => api.getLogs())
      .then((stored) => {
        const last = stored[stored.length - 1]?.id ?? 0;
        if (!disposed) setLogs((prev) => [...stored, ...prev.filter((l) => l.id > last)].slice(-300));
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenTelemetry?.();
      unlistenLog?.();
    };
  }, [loadProfiles, refreshPorts, refreshPrereqs]);

  // A driver can be installed while the app is open, also during a preview.
  useEffect(() => {
    const onFocus = () => { refreshPrereqs().catch(e => console.error("Could not check drivers", e)); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshPrereqs]);

  useEffect(() => {
    if (connecting || detection || telemetry.running) return;
    const onFocus = () => { void refreshPorts(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [connecting, detection, telemetry.running, refreshPorts]);

  useEffect(() => {
    if (telemetry.connected && selectedProfileId && selectedPresetId) {
      rememberSetup(selectedPort, baudRate, selectedProfileId, selectedPresetId);
    }
  }, [telemetry.connected, selectedPort, baudRate, selectedProfileId, selectedPresetId]);

  const activeProfile =
    profiles.find((p) => p.profile.id === selectedProfileId)?.profile ?? null;
  const activePreset = presets.find((p) => p.id === selectedPresetId) ?? null;
  const calibration = calibrations[selectedProfileId];
  const blocked = telemetry.running && !telemetry.live
    ? previewIssue(activePreset, activeProfile, telemetry, capabilities, prerequisites)
    : null;
  const errorLogCount = logs.filter((l) => l.level === "error").length;

  const startPreview = async (profileId: string) => {
    const prof = profiles.find(p => p.profile.id === profileId)?.profile;
    const pres = activePreset;
    if (!prof || !pres) throw new Error("Select an available vehicle and control preset.");
    session.current = { preset: pres, calibration: calibrations[profileId] };
    await api.startSession({
      port_name: selectedPort || null,
      baud_rate: baudRate,
      serial_timeout_ms: 350,
      simulate: false,
      dry_run: true,
      profile: prof,
      preset: calibrated(pres, calibrations[profileId]),
    });
  };

  const handleScanVehicle = async () => {
    let starting = false;
    setConnecting(true);
    setTelemetry((prev) => ({ ...prev, error: undefined, status: connection.connecting }));
    try {
      const report = await api.detectConnectedVehicle({
        portName: selectedPort || undefined,
        baudRate,
        simulate: false,
      });
      setDetection(report);
      const recommended = report.recommended_profile_id ?? "";
      setSelectedProfileId(recommended);

      const saved = lastSetup();
      if (saved && saved.port === selectedPort && saved.baud === baudRate && saved.profile === recommended &&
          saved.preset === selectedPresetId && report.matches[0]?.tier === "verified") {
        starting = true;
        await handleConfirmAndStart(recommended);
        return;
      }
      setTelemetry((prev) => ({ ...prev, status: recommended ? "Vehicle data received" : "Vehicle unsupported" }));
    } catch (e) {
      setTelemetry((prev) => ({
        ...prev,
        error: String(e),
        running: false,
        status: frame.notConnected,
      }));
    } finally {
      if (!starting) setConnecting(false);
    }
  };

  const handleConfirmAndStart = async (profileId: string) => {
    if (!profileId || !selectedPresetId) return;
    setConnecting(true);
    setTelemetry((prev) => ({ ...prev, error: undefined, status: "Starting preview…" }));
    try {
      await startPreview(profileId);
    } catch (e) {
      setConnecting(false);
      setTelemetry((prev) => ({ ...prev, status: "Preview failed", error: String(e), running: false }));
    }
  };

  const runCommand = async (command: () => Promise<void>) => {
    setCommandError("");
    try {
      await command();
    } catch (e) {
      setCommandError(String(e));
    }
  };

  useEffect(() => {
    if (!telemetry.running || !activePreset ||
        (activePreset === session.current.preset && calibration === session.current.calibration)) return;
    session.current = { preset: activePreset, calibration };
    void runCommand(() => api.updateActivePreset(calibrated(activePreset, calibration)));
  }, [telemetry.running, activePreset, calibration]);

  // A message such as "wait for the connection" is obsolete when an attempt starts or ends.
  useEffect(() => setCommandError(""), [connecting]);

  const handleDisconnect = () => runCommand(async () => {
    await api.stopSession();
    setDetection(null);
  });

  const handleChangeProfile = (nextId: string) => runCommand(async () => {
    if (connecting && nextId !== selectedProfileId) throw new Error(connection.wait);
    if (telemetry.running && nextId !== selectedProfileId) {
      await api.stopSession();
      setTelemetry(EMPTY_TELEMETRY);
    }
    if (selectedPort && !connecting && (!telemetry.running || nextId !== selectedProfileId)) {
      setDetection({ matches: detection?.matches ?? [], ecu_part_numbers: detection?.ecu_part_numbers ?? {} });
      setTelemetry({ ...EMPTY_TELEMETRY, status: "Manual setup" });
    }
    setSelectedProfileId(nextId);
  });

  const handleChangePreset = (next: BindingPreset) => {
    setPresets((prev) => prev.map((p) => (p.id === next.id ? next : p)));
  };

  const handleCalibrate = (next: Calibration | undefined) => {
    const { [selectedProfileId]: _, ...others } = calibrations;
    const all = next ? { ...others, [selectedProfileId]: next } : others;
    saveCalibrations(all);
    setCalibrations(all);
  };

  const handleSavePreset = async (preset: BindingPreset) => {
    await api.saveUserPreset(preset);
  };

  const handleSyncProfiles = async () => {
    if (connecting) throw new Error(connection.wait);
    if (telemetry.running) throw new Error("Disconnect before updating vehicle profiles.");
    const rep = await api.syncGithubProfiles();
    await loadProfiles();
    return rep;
  };

  const handleImportProfileJson = async (rawJson: string) => {
    if (connecting) throw new Error(connection.wait);
    if (telemetry.running) throw new Error("Disconnect before importing a vehicle profile.");
    const id = await api.importUserProfileJson(rawJson);
    await loadProfiles();
    return id;
  };

  const handleRemoveUserProfile = async (id: string) => {
    if (connecting) throw new Error(connection.wait);
    if (telemetry.running) throw new Error("Disconnect before removing a vehicle profile.");
    const restored = await api.removeUserProfile(id);
    await loadProfiles();
    return restored;
  };

  const handleClearLogs = async () => {
    await api.clearLogs().catch(() => {});
    setLogs([]);
  };

  return (
    <div className="app-shell">
      <Rail page={tab} developer={developer} errors={errorLogCount} onOpen={setTab}/>

      <div className="main-area">
        <TopBar car={activeProfile ? `${activeProfile.meta.make} ${activeProfile.meta.model}` : frame.noCar}
          telemetry={telemetry} canEnable={!blocked && !capturing}
          onEnable={() => runCommand(() => api.setSessionDryRun(false))}
          onStop={() => runCommand(() => api.setSessionDryRun(true))}
          onDisconnect={handleDisconnect}/>

        <main className="page-scroll">
          {commandError && <div role="alert" className="alert err">{commandError}</div>}
          {telemetry.running && telemetry.error && <div role="alert" className="alert err">{telemetry.error}</div>}
          {blocked && <div role="status" className="alert warn">{blocked}</div>}
          {tab === "dashboard" && (
            <DrivePage
              ports={ports}
              selectedPort={selectedPort}
              setSelectedPort={setSelectedPort}
              baudRate={baudRate}
              setBaudRate={setBaudRate}
              profiles={profiles}
              selectedProfileId={selectedProfileId}
              presets={presets}
              selectedPresetId={selectedPresetId}
              onSelectPreset={setSelectedPresetId}
              telemetry={telemetry}
              detection={detection}
              connecting={connecting}
              capabilities={capabilities}
              prerequisites={prerequisites}
              onRefreshPorts={refreshPorts}
              onRefreshPrereqs={() => refreshPrereqs().catch(e => setTelemetry(prev => ({ ...prev, error: String(e) })))}
              onOpenVehicles={() => setTab("vehicles")}
              onDiscovery={developer ? () => setTab("developer") : undefined}
              onScanVehicle={handleScanVehicle}
              onConfirmAndStart={() => handleConfirmAndStart(selectedProfileId)}
              onCancelDetection={() => {
                setDetection(null);
                setTelemetry(EMPTY_TELEMETRY);
              }}
              calibration={calibration}
              onCalibrate={handleCalibrate}
              onTapA={() => runCommand(api.triggerTapA)}
              onOpenControls={() => setTab("controls")}
            />
          )}

          {tab === "controls" && (
            <BindingsPage
              capabilities={capabilities}
              connected={telemetry.running}
              telemetry={telemetry}
              presets={presets}
              preset={activePreset}
              profile={activeProfile}
              onSelectPreset={setSelectedPresetId}
              onChangePreset={handleChangePreset}
              onSavePreset={handleSavePreset}
              onCaptureChange={setCapturing}
              onGoToDrive={() => setTab("dashboard")}
              onOpenVehicles={() => setTab("vehicles")}
            />
          )}

          {tab === "vehicles" && (
            <ProfilesPage
              profiles={profiles}
              selectedProfileId={selectedProfileId}
              onSelectProfile={(id) => {
                handleChangeProfile(id);
                setTab("dashboard");
              }}
              onConfigureControls={(id) => {
                handleChangeProfile(id);
                setTab("controls");
              }}
              onSyncProfiles={handleSyncProfiles}
              onImportProfileJson={handleImportProfileJson}
              onRemoveUserProfile={handleRemoveUserProfile}
            />
          )}

          {tab === "help" && <HelpPage section={helpSection} onSelect={setHelpSection} />}

          {tab === "logs" && <LogsPage logs={logs} onClear={handleClearLogs} />}

          {developer && tab === "developer" && (telemetry.running || connecting ? <div className="alert warn">{discovery.busy}</div> : (
            <DiscoveryPage
              draft={developerDraft}
              onDraftChange={patch => setDeveloperDraft(prev => ({ ...prev, ...patch }))}
              selectedPort={selectedPort}
              baudRate={baudRate}
              simulate={false}
            />
          ))}

          {tab === "settings" && (
            <SettingsPage update={appUpdate} buildInfo={buildInfo} prerequisites={prerequisites}
              developer={developer} onDeveloperChange={value => {
                localStorage.setItem("obd2joy.developer", value ? "on" : "off");
                setDeveloper(value);
              }} />
          )}
        </main>
      </div>
    </div>
  );
}
