import { useEffect, useRef, useState, useCallback } from "react";
import { api } from "./api";
import { useAppUpdate } from "./appUpdate";
import { useLayouts } from "./layouts";
import { LayoutMenu } from "./components/LayoutControls";
import { layouts as layoutText } from "./locales/en/layouts";
import { bindingAvailable } from "./bindings";
import { lastSetup, previewIssue, rememberSetup } from "./setup";
import { calibrated, loadCalibrations, saveCalibrations, type Calibration } from "./calibration";
import { frame } from "./locales/en/frame";
import { connection } from "./locales/en/connection";
import { HelpPage } from "./pages/HelpPage";
import { Rail, type Page } from "./components/Rail";
import { SlideAlert } from "./components/SlideAlert";
import { TopBar } from "./components/TopBar";
import { DashboardPage } from "./pages/DashboardPage";
import type { CalibrationTarget } from "./components/Calibrate";
import { VehicleSetup } from "./components/VehicleSetup";
import { PressAButton } from "./components/PressAButton";
import { usePressA } from "./pressA";
import { usePreferences } from "./preferences";
import { usePlayTime } from "./playTime";
import { SupportPrompt } from "./components/SupportPrompt";
import { ControlsPage } from "./pages/ControlsPage";
import { VehiclesPage } from "./pages/VehiclesPage";
import { discovery } from "./locales/en/discovery";
import { vehicles } from "./locales/en/vehicles";
import { DiscoveryPage, NEW_DRAFT } from "./pages/DiscoveryPage";
import { newest } from "./logs";
import { LogsPage, SHOWN_LOGS } from "./pages/LogsPage";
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
  const [preferences, changePreferences] = usePreferences();
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Page>("dashboard");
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
  const [calibrating, setCalibrating] = useState<CalibrationTarget>();

  const [profiles, setProfiles] = useState<LoadedProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const layouts = useLayouts();
  const { current: activePreset, load: loadLayouts } = layouts;
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(EMPTY_TELEMETRY);
  const [detection, setDetection] = useState<(DetectionReport & { profiles: LoadedProfile[] }) | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [attempt, setAttempt] = useState<{ port: string; baud: number; profile?: string }>();
  const [calibrations, setCalibrations] = useState(loadCalibrations);
  // The controls the running session uses. The selection can change while the adapter connects.
  const session = useRef<{ preset?: BindingPreset; calibration?: Calibration }>({});

  const loadProfiles = useCallback(async () => {
    try {
      setProfiles(await api.listProfiles());
    } catch (err) {
      setTelemetry((prev) => ({
        ...prev,
        error: vehicles.loadFailed(String(err)),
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

  const { verboseLogging } = preferences;
  useEffect(() => { void api.setVerboseLogging(verboseLogging).catch(() => {}); }, [verboseLogging]);
  const changeVerboseLogging = useCallback((on: boolean) => changePreferences({ verboseLogging: on }), [changePreferences]);

  useEffect(() => {
    api.getBuildInfo().then(setBuildInfo).catch(() => {});
    const profilesLoaded = loadProfiles();
    const portsLoaded = refreshPorts();
    const setupLoaded = Promise.all([loadLayouts(), api.getPlatformCapabilities(), api.getPrerequisites()])
      .then(([, caps, required]) => {
        setCapabilities(caps);
        setPrerequisites(required);
      }).catch(e => setTelemetry(prev => ({ ...prev, error: String(e) })));

    if (preferences.checkForUpdates) void appUpdate.checkQuietly();
    void Promise.all([profilesLoaded, portsLoaded, setupLoaded]).then(() => setLoaded(true));

    let unlistenTelemetry: (() => void) | undefined;
    let unlistenLog: (() => void) | undefined;
    let disposed = false;
    api.onTelemetry((snap) => {
      if (!disposed) { setTelemetry(snap); setConnecting(false); }
    }).then((fn) => {
      if (disposed) fn(); else unlistenTelemetry = fn;
    });
    const logsReady = api.onAppLog((entry) => {
      setLogs((prev) => newest([...prev, entry], SHOWN_LOGS));
    }).then((fn) => {
      if (disposed) fn(); else unlistenLog = fn;
    });
    // Loading can record warnings before the listener exists. Read the stored entries afterwards.
    Promise.all([profilesLoaded, setupLoaded, logsReady])
      .then(() => api.getLogs())
      .then((stored) => {
        const last = stored[stored.length - 1]?.id ?? 0;
        if (!disposed) setLogs((prev) => newest([...stored, ...prev.filter((l) => l.id > last)], SHOWN_LOGS));
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenTelemetry?.();
      unlistenLog?.();
    };
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- This is the start of the app. A later change of a setting must not load everything again.
  }, [loadProfiles, loadLayouts, refreshPorts]);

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

  // A refresh can change the port or remove the profile while the error is on screen.
  useEffect(() => {
    if (!attempt || connecting) return;
    if (telemetry.running || detection) setAttempt(undefined);
    else if (attempt.port !== selectedPort || attempt.baud !== baudRate ||
      (attempt.profile && attempt.profile !== selectedProfileId)) {
      setAttempt(undefined);
      setTelemetry(EMPTY_TELEMETRY);
    }
  }, [attempt, connecting, telemetry.running, detection, selectedPort, baudRate, selectedProfileId]);

  useEffect(() => {
    if (telemetry.connected && selectedProfileId) {
      rememberSetup(selectedPort, baudRate, selectedProfileId);
    }
  }, [telemetry.connected, selectedPort, baudRate, selectedProfileId]);

  const activeProfile =
    profiles.find((p) => p.profile.id === selectedProfileId)?.profile ?? null;
  const cancelDetection = () => {
    setDetection(null);
    if (!connecting && !telemetry.running) setTelemetry(EMPTY_TELEMETRY);
  };

  // A profile update can finish while the scan is still running. Check before showing its result.
  if (detection && detection.profiles !== profiles) {
    const ids = new Set(detection.matches.map(m => m.profile_id));
    if (selectedProfileId) ids.add(selectedProfileId);
    const tested = detection.profiles.filter(p => ids.has(p.profile.id));
    const current = new Map(profiles.map(p => [p.profile.id, p.profile]));
    // Rust returns the resolved profile with ordered signal keys. Its file and layer can change.
    const changed = tested.length !== ids.size || tested.some(({ profile }) =>
      JSON.stringify(profile) !== JSON.stringify(current.get(profile.id)));
    if (changed) cancelDetection();
    else setDetection({ ...detection, profiles });
  }
  if (selectedProfileId && !activeProfile) setSelectedProfileId("");

  const calibration = calibrations[selectedProfileId];
  const blocked = telemetry.running && !telemetry.live
    ? previewIssue(activePreset, activeProfile, telemetry, capabilities, prerequisites)
    : null;
  const errorLogCount = logs.filter((l) => l.level === "error" && !l.earlier).length;

  const startPreview = async (profileId: string) => {
    const prof = profiles.find(p => p.profile.id === profileId)?.profile;
    const pres = activePreset;
    if (!prof || !pres) throw new Error(connection.notReady);
    session.current = { preset: pres, calibration: calibrations[profileId] };
    await api.startSession({
      port_name: selectedPort || null,
      baud_rate: baudRate,
      serial_timeout_ms: 350,
      dry_run: true,
      profile: prof,
      preset: calibrated(pres, calibrations[profileId]),
    });
  };

  // A failed scan has its own attempt and must never fall back to the saved car.
  const previous = telemetry.error ? attempt ?? lastSetup() : undefined;
  const canRetry = previous?.port === selectedPort && previous.baud === baudRate &&
    (previous.profile === undefined ||
      ((!selectedProfileId || selectedProfileId === previous.profile) &&
        profiles.some(p => p.profile.id === previous.profile)));

  const handleConnect = async () => {
    if (canRetry && previous.profile) return handleConfirmAndStart(previous.profile);

    let starting = false;
    setAttempt({ port: selectedPort, baud: baudRate });
    setConnecting(true);
    setTelemetry((prev) => ({ ...prev, error: undefined, status: connection.connecting }));
    try {
      const report = await api.detectConnectedVehicle({
        portName: selectedPort || undefined,
        baudRate,
      });
      setDetection({ ...report, profiles });
      const recommended = report.recommended_profile_id ?? "";
      setSelectedProfileId(recommended);

      const saved = lastSetup();
      if (saved && saved.port === selectedPort && saved.baud === baudRate && saved.profile === recommended && activePreset && report.matches[0]?.tier === "verified") {
        starting = true;
        await handleConfirmAndStart(recommended);
        return;
      }
      setTelemetry((prev) => ({ ...prev, status: recommended ? connection.dataReceived : connection.unsupported }));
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
    if (!profileId) return;
    setSelectedProfileId(profileId);
    // The engine can report a failed start through telemetry after the command returns.
    setAttempt({ port: selectedPort, baud: baudRate, profile: profileId });
    setConnecting(true);
    setTelemetry((prev) => ({ ...prev, error: undefined, status: connection.startingPreview }));
    try {
      await startPreview(profileId);
    } catch (e) {
      setConnecting(false);
      setTelemetry((prev) => ({ ...prev, status: connection.previewFailed, error: String(e), running: false }));
    }
  };

  // Starts only a preview. The user turns on game output.
  useEffect(() => {
    const saved = lastSetup();
    if (!loaded || !preferences.connect || !saved || connecting || detection || telemetry.running) return;
    if (!ports.some(p => p.name === saved.port)) {
      setTelemetry(prev => ({ ...prev, error: connection.lastAdapterMissing(saved.port) }));
    } else if (saved.port === selectedPort && saved.baud === baudRate &&
      profiles.some(p => p.profile.id === saved.profile)) {
      void handleConfirmAndStart(saved.profile);
    }
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- The app connects by itself only once, after the start.
  }, [loaded]);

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

  const usesController = !!activeProfile && !!activePreset?.bindings.some(b =>
    b.enabled && b.target.type !== "keyboard_key" && bindingAvailable(activeProfile, b));
  const playTime = usePlayTime(telemetry.live);
  const pressA = usePressA(telemetry.live && usesController, preferences.pressADelay, () => void runCommand(api.triggerTapA));

  // The window belongs to one page.
  useEffect(() => setCalibrating(undefined), [tab]);

  // A message such as "wait for the connection" is obsolete when an attempt starts or ends.
  useEffect(() => setCommandError(""), [connecting]);

  const handleDisconnect = () => runCommand(async () => {
    playTime.userStops();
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
      setDetection({ profiles, matches: detection?.matches ?? [], ecu_part_numbers: detection?.ecu_part_numbers ?? {} });
      setTelemetry({ ...EMPTY_TELEMETRY, status: connection.manualSetup });
    }
    setSelectedProfileId(nextId);
  });

  const handleCalibrate = (next: Calibration | undefined) => {
    const { [selectedProfileId]: _, ...others } = calibrations;
    const all = next ? { ...others, [selectedProfileId]: next } : others;
    saveCalibrations(all);
    setCalibrations(all);
  };

  const handleSyncProfiles = async () => {
    if (connecting) throw new Error(connection.wait);
    if (telemetry.running) throw new Error(vehicles.disconnectToUpdate);
    const rep = await api.syncGithubProfiles();
    await loadProfiles();
    return rep;
  };

  const handleImportProfileJson = async (rawJson: string) => {
    if (connecting) throw new Error(connection.wait);
    if (telemetry.running) throw new Error(vehicles.disconnectToImport);
    const id = await api.importUserProfileJson(rawJson);
    await loadProfiles();
    return id;
  };

  const handleRemoveUserProfile = async (id: string) => {
    if (connecting) throw new Error(connection.wait);
    if (telemetry.running) throw new Error(vehicles.disconnectToRemove);
    const restored = await api.removeUserProfile(id);
    await loadProfiles();
    return restored;
  };

  const handleClearLogs = useCallback(async () => {
    await api.clearLogs();
    setLogs([]);
  }, []);

  return (
    <div className="app-shell">
      <Rail page={tab} developer={developer} errors={errorLogCount} update={appUpdate.available} onOpen={setTab}/>

      <div className="main-area">
        <TopBar car={activeProfile ? `${activeProfile.meta.make} ${activeProfile.meta.model}` : frame.noCar}
          telemetry={telemetry} notice={pressA.notice} canEnable={!blocked && !capturing}
          onEnable={() => runCommand(() => api.setSessionDryRun(false))}
          onStop={() => { playTime.userStops(); void runCommand(() => api.setSessionDryRun(true)); }}
          onDisconnect={handleDisconnect}>
          {tab === "dashboard" && (telemetry.running || (detection && activeProfile)) && <LayoutMenu layouts={layouts}/>}
          {telemetry.live && usesController && <PressAButton disabled={pressA.waiting} onClick={pressA.start}/>}
        </TopBar>

        <main className={`page-scroll${(tab === "dashboard" && telemetry.running) || ["controls", "vehicles", "settings", "logs", "help"].includes(tab) ? " wide" : ""}`}>
          {commandError && <div role="alert" className="alert err">{commandError}</div>}
          <SlideAlert tone="err" text={telemetry.running ? telemetry.error : null}/>
          {layouts.saveFailed && <div role="alert" className="alert err">{layoutText.saveFailed(layouts.saveFailed)}
            <button type="button" className="btn btn-sm" onClick={layouts.retrySave}>{layoutText.retry}</button>
          </div>}
          <SlideAlert tone="warn" text={blocked}/>
          {tab === "dashboard" && (telemetry.running && activeProfile && activePreset
            ? <DashboardPage profile={activeProfile} layout={activePreset} telemetry={telemetry} capabilities={capabilities}
                calibration={calibration} calibrating={calibrating} onCalibrating={setCalibrating} onCalibrate={handleCalibrate}
                onChangeLayout={layouts.change} onCapture={setCapturing}/>
            : <VehicleSetup
                ports={ports}
                selectedPort={selectedPort}
                setSelectedPort={setSelectedPort}
                baudRate={baudRate}
                setBaudRate={setBaudRate}
                profile={activeProfile}
                preset={activePreset}
                detection={detection}
                connecting={connecting}
                canRetry={canRetry}
                error={telemetry.error}
                capabilities={capabilities}
                prerequisites={prerequisites}
                onRefreshPorts={refreshPorts}
                onRefreshPrereqs={() => refreshPrereqs().catch(e => setTelemetry(prev => ({ ...prev, error: String(e) })))}
                onOpenVehicles={() => setTab("vehicles")}
                onOpenControls={() => setTab("controls")}
                onDiscovery={developer ? () => setTab("developer") : undefined}
                onScanVehicle={handleConnect}
                onConfirmAndStart={() => handleConfirmAndStart(selectedProfileId)}
                onCancelDetection={cancelDetection}
              />
          )}

          {tab === "controls" && (
            <ControlsPage profile={activeProfile} layouts={layouts} telemetry={telemetry} capabilities={capabilities}
              calibration={calibration} calibrating={calibrating} onCalibrating={setCalibrating} onCalibrate={handleCalibrate}
              onCapture={setCapturing} onOpenDashboard={() => setTab("dashboard")} onOpenVehicles={() => setTab("vehicles")}/>
          )}

          {tab === "vehicles" && (
            <VehiclesPage profiles={profiles} selectedProfileId={selectedProfileId}
              selectionInUse={connecting || telemetry.running || detection !== null}
              onUse={id => { void handleChangeProfile(id); setTab("dashboard"); }}
              onSetUp={id => { void handleChangeProfile(id); setTab("controls"); }}
              onUpdate={handleSyncProfiles} onAdd={handleImportProfileJson} onRemove={handleRemoveUserProfile}/>
          )}

          {tab === "help" && <HelpPage onOpen={setTab}/>}

          {tab === "logs" && <LogsPage logs={logs} verbose={verboseLogging} onVerbose={changeVerboseLogging} onClear={handleClearLogs} />}

          {developer && tab === "developer" && (telemetry.running || connecting ? <div className="alert warn">{discovery.busy}</div> : (
            <DiscoveryPage
              draft={developerDraft}
              onDraftChange={patch => setDeveloperDraft(prev => ({ ...prev, ...patch }))}
              selectedPort={selectedPort}
              baudRate={baudRate}
            />
          ))}

          {tab === "settings" && (
            <SettingsPage update={appUpdate} buildInfo={buildInfo} prerequisites={prerequisites} capabilities={capabilities}
              preferences={preferences} onPreferences={changePreferences}
              developer={developer} onDeveloper={value => {
                localStorage.setItem("obd2joy.developer", value ? "on" : "off");
                setDeveloper(value);
              }}/>
          )}
        </main>
      </div>
      {playTime.hours !== undefined && <SupportPrompt hours={playTime.hours} onLater={playTime.close} onNever={playTime.never}/>}
    </div>
  );
}
