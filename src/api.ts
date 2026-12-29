import { Channel, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppBuildInfo,
  AppLogEntry,
  BindingPreset,
  DetectionReport,
  DiscoveredDid,
  LoadedProfile,
  PlatformCapabilities,
  PrerequisiteItem,
  ProfileSyncReport,
  SerialPortInfo,
  SnifferDiffEvent,
  StartupSettings,
  TelemetrySnapshot,
  VehicleProfile,
} from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// The adapter port has one owner. Run the commands that open or close it in order, so a new
// connection waits until the previous owner has released the port.
let adapterQueue: Promise<unknown> = Promise.resolve();
function invokeAdapter<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const result = adapterQueue.then(() => invoke<T>(command, args));
  adapterQueue = result.catch(() => {});
  return result;
}

export const api = {
  getBuildInfo: () => invoke<AppBuildInfo>("get_build_info"),
  getPlatformCapabilities: () => invoke<PlatformCapabilities>("get_platform_capabilities"),
  getPrerequisites: () => invoke<PrerequisiteItem[]>("get_prerequisites"),
  getStartup: () => invoke<StartupSettings>("get_startup"),
  setStartAtSignIn: (on: boolean) => invoke<void>("set_start_at_sign_in", { on }),
  setStartMinimized: (on: boolean) => invoke<void>("set_start_minimized", { on }),
  setInterfaceSize: (percent: number) => invoke<void>("set_interface_size", { percent }),
  getLogs: () => invoke<AppLogEntry[]>("get_logs"),
  clearLogs: () => invoke<void>("clear_logs"),
  listProfiles: () => invoke<LoadedProfile[]>("list_profiles"),
  listLayouts: () => invoke<BindingPreset[]>("list_layouts"),
  createLayout: (name: string, source?: BindingPreset) =>
    invoke<BindingPreset>("create_layout", { name, source: source ?? null }),
  saveLayout: (layout: BindingPreset) => invoke<void>("save_layout", { layout }),
  deleteLayout: (id: string) => invoke<void>("delete_layout", { id }),
  setVerboseLogging: (on: boolean) => invoke<void>("set_verbose_logging", { on }),
  /** Open the file that the app saved last, or show it in its folder. */
  openSavedFile: (folder: boolean) => invoke<void>("open_saved_file", { folder }),
  exportLogs: (name: string, text: string) => invoke<string | null>("export_logs", { name, text }),
  exportVehicleProfile: (profile: VehicleProfile) => invoke<string | null>("export_vehicle_profile", { profile }),
  importUserProfileJson: (rawJson: string) =>
    invoke<string>("import_user_profile_json", { rawJson }),
  removeUserProfile: (id: string) =>
    invoke<boolean>("remove_user_profile", { id }),
  openBluetoothSettings: () => invoke<void>("open_bluetooth_settings"),
  listSerialPorts: () => invoke<SerialPortInfo[]>("list_serial_ports"),

  detectConnectedVehicle: (params: {
    portName?: string;
    baudRate: number;
    simulate: boolean;
  }) =>
    invokeAdapter<DetectionReport>("detect_connected_vehicle", {
      portName: params.portName ?? null,
      baudRate: params.baudRate,
      simulate: params.simulate,
    }),

  startSession: (config: {
    port_name: string | null;
    baud_rate: number;
    serial_timeout_ms: number;
    simulate: boolean;
    dry_run: boolean;
    profile: VehicleProfile;
    preset: BindingPreset;
  }) => invokeAdapter<void>("start_session", { config }),

  stopSession: () => invokeAdapter<void>("stop_session"),
  setSessionDryRun: (dryRun: boolean) => invoke<void>("set_session_dry_run", { dryRun }),
  updateActivePreset: (preset: BindingPreset) => invoke<void>("update_active_preset", { preset }),
  triggerTapA: () => invoke<void>("trigger_tap_a"),

  scanUdsDids: (request: {
    port_name: string | null;
    baud_rate: number;
    simulate: boolean;
    tx_header: string;
    rx_header: string;
    did_spec: string;
  }) => invokeAdapter<DiscoveredDid[]>("scan_uds_dids", { request }),

  startSniffer: (request: {
    port_name: string | null;
    baud_rate: number;
    simulate: boolean;
    passive_can: boolean;
    tx_header: string;
    rx_header: string;
    did_spec: string;
    can_filter: string;
    can_mask: string;
  }, onFailure: () => void) => {
    const onError = new Channel<void>();
    onError.onmessage = onFailure;
    return invokeAdapter<void>("start_sniffer", { request, onError });
  },

  stopSniffer: () => invokeAdapter<void>("stop_sniffer"),

  syncGithubProfiles: () => invoke<ProfileSyncReport>("sync_github_profiles"),

  onTelemetry: (cb: (snap: TelemetrySnapshot) => void): Promise<UnlistenFn> => {
    if (!isTauriRuntime()) return Promise.resolve(() => {});
    return listen<TelemetrySnapshot>("telemetry", (e) => cb(e.payload));
  },

  onDiscoveryDiff: (cb: (ev: SnifferDiffEvent) => void): Promise<UnlistenFn> => {
    if (!isTauriRuntime()) return Promise.resolve(() => {});
    return listen<SnifferDiffEvent>("discovery_diff", (e) => cb(e.payload));
  },

  onAppLog: (cb: (entry: AppLogEntry) => void): Promise<UnlistenFn> => {
    if (!isTauriRuntime()) return Promise.resolve(() => {});
    return listen<AppLogEntry>("app_log", (e) => cb(e.payload));
  },
};
