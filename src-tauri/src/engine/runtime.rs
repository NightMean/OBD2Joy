use crate::mapping::engine::{MappingEngine, OutputFrame};
use crate::mapping::schema::BindingPreset;
use crate::output::create_output_backend;
use crate::transport::elm327::Elm327Transport;
use crate::transport::simulator::SimulatorTransport;
use crate::transport::ObdTransport;
use crate::vehicle::decoder::{decode_signal, DecodedValue};
use crate::vehicle::schema::{SignalPriority, SignalSource, TransportMode, VehicleProfile};
use log::{info, warn};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Deserialize)]
pub struct SessionConfig {
    pub port_name: Option<String>,
    pub baud_rate: u32,
    pub serial_timeout_ms: u64,
    pub simulate: bool,
    pub dry_run: bool,
    pub profile: VehicleProfile,
    pub preset: BindingPreset,
}

#[derive(Debug, Clone, Serialize)]
pub struct TelemetrySnapshot {
    pub running: bool,
    pub connected: bool,
    pub status: String,
    pub error: Option<String>,
    pub hz: f64,
    pub signals: BTreeMap<String, f64>,
    pub digital_signals: BTreeMap<String, bool>,
    pub output: OutputFrame,
}

pub struct ControllerRuntime {
    stop_flag: Arc<AtomicBool>,
    dry_run: Arc<AtomicBool>,
    engine: Arc<Mutex<MappingEngine>>,
    handle: Option<JoinHandle<()>>,
}

impl ControllerRuntime {
    pub fn start(app: AppHandle, cfg: SessionConfig) -> Result<Self, String> {
        crate::vehicle::policy::profile(&cfg.profile)?;
        let stop_flag = Arc::new(AtomicBool::new(false));
        let dry_run = Arc::new(AtomicBool::new(cfg.dry_run));
        let engine = Arc::new(Mutex::new(MappingEngine::new(cfg.preset.clone())));

        let enable_gamepad = engine
            .lock()
            .map(|e| e.preset_uses_gamepad())
            .unwrap_or(false);
        let enable_keyboard = engine
            .lock()
            .map(|e| e.preset_uses_keyboard())
            .unwrap_or(false);

        let mut output = create_output_backend(enable_gamepad, enable_keyboard, cfg.dry_run)
            .map_err(|e| e.to_string())?;

        let stop_clone = Arc::clone(&stop_flag);
        let dry_run_clone = Arc::clone(&dry_run);
        let engine_clone = Arc::clone(&engine);

        let handle = thread::Builder::new()
            .name("obd-controller-loop".to_string())
            .spawn(move || {
                let mut transport: Box<dyn ObdTransport> = if cfg.simulate {
                    Box::new(SimulatorTransport::new())
                } else {
                    let port = cfg.port_name.clone().unwrap_or_default();
                    Box::new(Elm327Transport::new(
                        port,
                        cfg.baud_rate,
                        cfg.serial_timeout_ms,
                    ))
                };

                let mode_label = if cfg.simulate {
                    "Simulation"
                } else if cfg.dry_run {
                    "Preview (Dry-Run)"
                } else {
                    "Live"
                };

                if let Err(err) = transport.initialize(&cfg.profile.transport) {
                    let _ = app.emit(
                        "telemetry",
                        TelemetrySnapshot {
                            running: false,
                            connected: false,
                            status: "Connection failed".to_string(),
                            error: Some(err.to_string()),
                            hz: 0.0,
                            signals: BTreeMap::new(),
                            digital_signals: BTreeMap::new(),
                            output: OutputFrame::default(),
                        },
                    );
                    output.reset();
                    return;
                }

                let passive_mode = cfg.profile.transport.mode == TransportMode::PassiveCan;
                if passive_mode {
                    if let Err(err) = transport.start_passive_monitor(
                        &cfg.profile.transport.passive_can_filter,
                        &cfg.profile.transport.passive_can_mask,
                    ) {
                        let _ = app.emit(
                            "telemetry",
                            TelemetrySnapshot {
                                running: false,
                                connected: false,
                                status: "Passive CAN failed".to_string(),
                                error: Some(err.to_string()),
                                hz: 0.0,
                                signals: BTreeMap::new(),
                                digital_signals: BTreeMap::new(),
                                output: OutputFrame::default(),
                            },
                        );
                        transport.close();
                        output.reset();
                        return;
                    }
                }

                info!(
                    "Controller runtime started (profile={}, mode={mode_label})",
                    cfg.profile.id
                );

                let mut last_dry_run = cfg.dry_run;
                let mut decoded: BTreeMap<String, DecodedValue> = BTreeMap::new();
                let mut cycle: u64 = 0;
                let mut hz_cycles: u64 = 0;
                let mut hz_start = Instant::now();
                let mut last_hz = 0.0;
                let mut last_emit = Instant::now();
                let low_every = cfg.profile.transport.low_priority_every_n.max(1) as u64;

                while !stop_clone.load(Ordering::Relaxed) {
                    let now = Instant::now();
                    let mut read_error: Option<String> = None;

                    if passive_mode {
                        match transport.read_passive_frame() {
                            Ok(Some((can_id, data))) => {
                                for (sig_name, sig_def) in &cfg.profile.signals {
                                    if !sig_def.enabled {
                                        continue;
                                    }
                                    if let SignalSource::PassiveCan { can_id: target_id } =
                                        &sig_def.source
                                    {
                                        if target_id.eq_ignore_ascii_case(&can_id) {
                                            if let Some(val) = decode_signal(&data, &sig_def.decode)
                                            {
                                                decoded.insert(sig_name.clone(), val);
                                            }
                                        }
                                    }
                                }
                            }
                            Ok(None) => {}
                            Err(e) => {
                                read_error = Some(e.to_string());
                            }
                        }
                    } else {
                        let poll_low = cycle % low_every == 0;
                        // Group identical UDS requests in this cycle to avoid polling the same DID twice
                        let mut uds_cache: BTreeMap<(String, String, String, String), Vec<u8>> =
                            BTreeMap::new();

                        for (sig_name, sig_def) in &cfg.profile.signals {
                            if !sig_def.enabled {
                                continue;
                            }
                            if sig_def.priority == SignalPriority::Low && !poll_low {
                                continue;
                            }
                            if let SignalSource::Uds {
                                tx,
                                rx,
                                service,
                                id,
                                expected_frames,
                            } = &sig_def.source
                            {
                                let key = (
                                    tx.to_ascii_uppercase(),
                                    rx.to_ascii_uppercase(),
                                    service.to_ascii_uppercase(),
                                    id.to_ascii_uppercase(),
                                );
                                let payload = if let Some(cached) = uds_cache.get(&key) {
                                    Some(cached.clone())
                                } else {
                                    match transport.read_uds(tx, rx, service, id, *expected_frames)
                                    {
                                        Ok(Some(bytes)) => {
                                            uds_cache.insert(key, bytes.clone());
                                            Some(bytes)
                                        }
                                        Ok(None) => None,
                                        Err(e) => {
                                            read_error = Some(e.to_string());
                                            break;
                                        }
                                    }
                                };
                                if let Some(bytes) = payload {
                                    if let Some(val) = decode_signal(&bytes, &sig_def.decode) {
                                        decoded.insert(sig_name.clone(), val);
                                    }
                                }
                            }
                        }
                    }

                    if let Some(err_msg) = read_error {
                        warn!("Transport error ({err_msg}); attempting reconnect in 1s...");
                        let _ = app.emit(
                            "telemetry",
                            TelemetrySnapshot {
                                running: true,
                                connected: false,
                                status: "Reconnecting...".to_string(),
                                error: Some(err_msg),
                                hz: 0.0,
                                signals: BTreeMap::new(),
                                digital_signals: BTreeMap::new(),
                                output: OutputFrame::default(),
                            },
                        );
                        transport.close();
                        thread::sleep(Duration::from_secs(1));
                        let _ = transport.initialize(&cfg.profile.transport);
                        if passive_mode {
                            let _ = transport.start_passive_monitor(
                                &cfg.profile.transport.passive_can_filter,
                                &cfg.profile.transport.passive_can_mask,
                            );
                        }
                        continue;
                    }

                    let current_dry_run = dry_run_clone.load(Ordering::Relaxed);
                    if current_dry_run != last_dry_run {
                        output.reset();
                        let (use_gp, use_kb) = engine_clone
                            .lock()
                            .map(|e| (e.preset_uses_gamepad(), e.preset_uses_keyboard()))
                            .unwrap_or((false, false));
                        match create_output_backend(use_gp, use_kb, current_dry_run) {
                            Ok(next_out) => {
                                output = next_out;
                                last_dry_run = current_dry_run;
                            }
                            Err(err) => {
                                dry_run_clone.store(true, Ordering::Relaxed);
                                last_dry_run = true;
                                warn!("Cannot enable live output: {err}");
                            }
                        }
                    }

                    let frame = {
                        let mut eng = engine_clone.lock().expect("engine mutex poisoned");
                        eng.evaluate(&decoded, &cfg.profile, now)
                    };
                    if !last_dry_run {
                        if let Err(e) = output.apply(&frame) {
                            warn!("Output apply error: {e}");
                        }
                    }

                    cycle += 1;
                    hz_cycles += 1;
                    let hz_elapsed = hz_start.elapsed().as_secs_f64();
                    if hz_elapsed >= 0.5 {
                        last_hz = hz_cycles as f64 / hz_elapsed;
                        hz_cycles = 0;
                        hz_start = Instant::now();
                    }

                    // Emit throttled UI snapshot at ~30 Hz
                    if last_emit.elapsed() >= Duration::from_millis(33) {
                        let mut analog_map = BTreeMap::new();
                        let mut digital_map = BTreeMap::new();
                        for (k, v) in &decoded {
                            match *v {
                                DecodedValue::Analog(n) => {
                                    analog_map.insert(k.clone(), n);
                                }
                                DecodedValue::Digital(b) => {
                                    digital_map.insert(k.clone(), b);
                                }
                                DecodedValue::RotaryRaw(r) => {
                                    analog_map.insert(k.clone(), r as f64);
                                }
                            }
                        }

                        let _ = app.emit(
                            "telemetry",
                            TelemetrySnapshot {
                                running: true,
                                connected: true,
                                status: format!(
                                    "{mode_label} • {} {}",
                                    cfg.profile.meta.make, cfg.profile.meta.model
                                ),
                                error: None,
                                hz: last_hz,
                                signals: analog_map,
                                digital_signals: digital_map,
                                output: frame,
                            },
                        );
                        last_emit = Instant::now();
                    }
                }

                output.reset();
                transport.close();
                let _ = app.emit(
                    "telemetry",
                    TelemetrySnapshot {
                        running: false,
                        connected: false,
                        status: "Disconnected".to_string(),
                        error: None,
                        hz: 0.0,
                        signals: BTreeMap::new(),
                        digital_signals: BTreeMap::new(),
                        output: OutputFrame::default(),
                    },
                );
                info!("Controller runtime stopped.");
            })
            .map_err(|e| format!("Failed to spawn runtime thread: {e}"))?;

        Ok(Self {
            stop_flag,
            dry_run,
            engine,
            handle: Some(handle),
        })
    }

    pub fn set_dry_run(&self, dry_run: bool) {
        self.dry_run.store(dry_run, Ordering::Relaxed);
    }

    pub fn update_preset(&self, preset: BindingPreset) {
        if let Ok(mut eng) = self.engine.lock() {
            eng.set_preset(preset);
        }
    }

    pub fn trigger_tap_a(&self) {
        if let Ok(mut eng) = self.engine.lock() {
            eng.trigger_tap_a(250);
        }
    }

    pub fn stop(&mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for ControllerRuntime {
    fn drop(&mut self) {
        self.stop();
    }
}
