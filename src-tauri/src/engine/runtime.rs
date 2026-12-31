use super::answers::{Answers, Reading};
use super::first_gear::{FirstGear, GEAR};
use super::flashing::Flashing;
use super::game_output::GameOutput;
use super::logs::LogLevel;
use crate::mapping::engine::{MappingEngine, OutputFrame};
use crate::mapping::schema::BindingPreset;
use crate::record;
use crate::transport::elm327::Elm327Transport;
use crate::transport::simulator::SimulatorTransport;
use crate::transport::{ObdTransport, TransportError};
use crate::vehicle::decoder::{decode_signal, DecodedValue};
use crate::vehicle::schema::{CombinedRead, SignalPriority, SignalSource, TransportMode, VehicleProfile};
use log::{debug, info, warn};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// How long game output stays on while no mapped input responds.
const INPUT_GRACE: Duration = Duration::from_secs(2);

/// The wait before each new attempt after a lost connection. A Bluetooth adapter can need some time.
const RECONNECT_WAITS: [Duration; 5] =
    [Duration::from_secs(1), Duration::from_secs(2), Duration::from_secs(4), Duration::from_secs(8), Duration::from_secs(15)];

/// Try again until one attempt works or `stop` is set. The last error explains why all failed.
fn reconnect(
    stop: &AtomicBool,
    waits: &[Duration],
    mut attempt: impl FnMut() -> Result<(), TransportError>,
) -> Result<(), TransportError> {
    let mut result = Err(TransportError::NotConnected);
    for wait in waits {
        let end = Instant::now() + *wait;
        while Instant::now() < end && !stop.load(Ordering::Relaxed) {
            thread::sleep(Duration::from_millis(50).min(*wait));
        }
        if stop.load(Ordering::Relaxed) {
            break;
        }
        result = attempt();
        match &result {
            Ok(()) => break,
            Err(e) => debug!("Reconnect attempt failed. {e}"),
        }
    }
    result
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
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
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
pub struct TelemetrySnapshot {
    pub live: bool,
    pub running: bool,
    pub connected: bool,
    pub status: String,
    pub error: Option<String>,
    pub hz: f64,
    pub signals: BTreeMap<String, f64>,
    pub digital_signals: BTreeMap<String, bool>,
    pub output: OutputFrame,
}

type Replies = BTreeMap<(String, String, String, String, u8), Option<Vec<u8>>>;

/// Send each identical request once per cycle. A missing reply is kept as well, because every
/// unanswered request costs a full adapter timeout.
fn read_shared(
    transport: &mut dyn ObdTransport,
    replies: &mut Replies,
    source: &SignalSource,
) -> Result<Option<Vec<u8>>, TransportError> {
    let SignalSource::Uds { tx, rx, service, id, expected_frames } = source else {
        return Ok(None);
    };
    let key = (
        tx.to_ascii_uppercase(),
        rx.to_ascii_uppercase(),
        service.to_ascii_uppercase(),
        id.to_ascii_uppercase(),
        *expected_frames,
    );
    if let Some(reply) = replies.get(&key) {
        return Ok(reply.clone());
    }
    let reply = transport.read_uds(tx, rx, service, id, *expected_frames)?;
    replies.insert(key, reply.clone());
    Ok(reply)
}

/// Read the inputs that share a request first. An input without a reply gets its own read later in
/// the same cycle.
fn read_combined(
    transport: &mut dyn ObdTransport,
    replies: &mut Replies,
    tx: &str,
    reads: &[CombinedRead],
) -> Result<(), TransportError> {
    for (read, reply) in reads.iter().zip(transport.read_combined(tx, reads)?) {
        if reply.is_some() {
            let key = (read.tx.clone(), read.rx.clone(), "22".to_owned(), read.id.clone(), read.expected_frames);
            replies.insert(key, reply);
        }
    }
    Ok(())
}

/// A request for several inputs. One with only low priority inputs has a turn, so that the slow
/// requests do not delay the steering all in the same cycle.
struct CombinedGroup {
    turn: Option<u64>,
    tx: String,
    reads: Vec<CombinedRead>,
}

/// The combined reads for the inputs that are on. An input with a low priority never joins a
/// request of each cycle.
fn combined_reads(profile: &VehicleProfile, low_every: u64) -> Vec<CombinedGroup> {
    let Some(combined) = &profile.combined_reads else { return Vec::new() };
    let mut turns = (0..low_every).cycle();
    combined.requests.iter()
        .filter_map(|names| {
            let signals: Vec<_> = names.iter().filter_map(|name| profile.signals.get(name)).collect();
            // Other modules can delay a request that is not for them by seconds.
            let modules: Vec<_> = signals.iter().filter_map(|s| CombinedRead::new(&s.source)).map(|r| r.tx).collect();
            let tx = match modules.first() {
                Some(first) if modules.iter().all(|tx| tx == first) => first,
                _ => &combined.tx,
            };
            let signals: Vec<_> = signals.into_iter().filter(|s| s.enabled).collect();
            let slow = signals.iter().all(|s| s.priority == SignalPriority::Low);
            let reads: Vec<_> = signals.iter()
                .filter(|s| slow || s.priority == SignalPriority::High)
                .filter_map(|s| CombinedRead::new(&s.source))
                .collect();
            if reads.is_empty() {
                return None;
            }
            Some(CombinedGroup { turn: if slow { turns.next() } else { None }, tx: tx.clone(), reads })
        })
        .collect()
}

/// How many turns an input without a key waits during a game.
const TURNS_WITHOUT_KEY: u64 = 5;

/// Whether the low priority inputs of this cycle are read. Each read delays the steering, so during
/// a game an input without a key is read less often.
fn low_due(cycle: u64, low_every: u64, live: bool, has_key: bool) -> bool {
    !live || has_key || (cycle / low_every).is_multiple_of(TURNS_WITHOUT_KEY)
}

/// The turn of an input with a low priority: the one of the request that already has its reply.
fn low_turn(source: &SignalSource, groups: &[CombinedGroup]) -> u64 {
    let Some(read) = CombinedRead::new(source) else { return 0 };
    groups.iter()
        .find(|group| group.reads.iter().any(|r| r.rx == read.rx && r.id == read.id))
        .and_then(|group| group.turn)
        .unwrap_or(0)
}

pub struct ControllerRuntime {
    stop_flag: Arc<AtomicBool>,
    dry_run: Arc<AtomicBool>,
    engine: Arc<Mutex<MappingEngine>>,
    handle: Option<JoinHandle<()>>,
}

impl ControllerRuntime {
    /// Start a session. The new thread waits for `previous` to close the port, so the caller
    /// (the UI thread) never blocks on a slow adapter.
    ///
    /// The thread holds `active` until it has released game output and closed the adapter.
    pub fn start(
        app: AppHandle,
        cfg: SessionConfig,
        previous: Option<Self>,
        active: Arc<()>,
    ) -> Result<Self, String> {
        crate::vehicle::policy::profile(&cfg.profile)?;
        let adapter_config = cfg.profile.transport.clone().ok_or("Resolve the vehicle profile before starting preview.")?;
        let stop_flag = Arc::new(AtomicBool::new(false));
        let dry_run = Arc::new(AtomicBool::new(cfg.dry_run));
        let engine = Arc::new(Mutex::new(MappingEngine::new(cfg.preset.clone())));

        if !cfg.dry_run {
            return Err("Start in preview before enabling game output.".into());
        }
        let mut output = GameOutput::default();
        let stop_clone = Arc::clone(&stop_flag);
        let dry_run_clone = Arc::clone(&dry_run);
        let engine_clone = Arc::clone(&engine);

        let handle = thread::Builder::new()
            .name("obd-controller-loop".to_string())
            .spawn(move || {
                let _active = active;
                drop(previous);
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

                let passive_mode = adapter_config.mode == TransportMode::PassiveCan;
                let routes: Vec<(String, String)> = cfg.profile.signals.values()
                    .filter(|s| s.enabled && !passive_mode)
                    .filter_map(|s| match &s.source {
                        SignalSource::Uds { tx, rx, .. } => Some((tx.clone(), rx.clone())),
                        SignalSource::PassiveCan { .. } | SignalSource::Lamps { .. } => None,
                    })
                    .collect();
                if let Err(err) = transport.initialize(&adapter_config).and_then(|_| transport.share_filter(&routes)) {
                    record(&app, LogLevel::Error, "connection", format!("Connection failed. {err}"));
                    let _ = app.emit(
                        "telemetry",
                        TelemetrySnapshot {
                            live: false,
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
                    return;
                }

                record(&app, LogLevel::Info, "connection", format!("Adapter connected: {}.", transport.adapter()));
                if passive_mode {
                    if let Err(err) = transport.start_passive_monitor(
                        &adapter_config.passive_can_filter,
                        &adapter_config.passive_can_mask,
                    ) {
                        record(&app, LogLevel::Error, "connection", format!("Passive CAN failed. {err}"));
                        let _ = app.emit(
                            "telemetry",
                            TelemetrySnapshot {
                                live: false,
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
                        return;
                    }
                }

                info!("Controller preview started (profile={})", cfg.profile.id);
                let mut last_seen = BTreeMap::new();
                let mut decoded: BTreeMap<String, DecodedValue> = BTreeMap::new();
                let mut cycle: u64 = 0;
                let mut hz_cycles: u64 = 0;
                let mut hz_start = Instant::now();
                let mut last_hz = 0.0;
                let mut last_emit = Instant::now();
                let mut last_input = Instant::now();
                let mut answers = Answers::default();
                let mut first_gear = FirstGear::default();
                let mut flashing: BTreeMap<String, Flashing> = BTreeMap::new();
                let controls = cfg.profile.signals.values()
                    .filter(|s| s.enabled && !matches!(s.source, SignalSource::Lamps { .. })).count();
                let mut was_live = false;
                let mut last_speed = Instant::now();
                let low_every = adapter_config.low_priority_every_n.max(1) as u64;
                let combined = combined_reads(&cfg.profile, low_every);
                let low_turns: BTreeMap<&String, u64> = cfg.profile.signals.iter()
                    .filter(|(_, s)| s.enabled && s.priority == SignalPriority::Low)
                    .map(|(name, s)| (name, low_turn(&s.source, &combined)))
                    .collect();

                while !stop_clone.load(Ordering::Relaxed) {
                    let now = Instant::now();
                    let mut read_error: Option<String> = None;

                    if passive_mode {
                        decoded.retain(|name, _| {
                            last_seen
                                .get(name)
                                .is_some_and(|t| now.duration_since(*t) < Duration::from_secs(1))
                        });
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
                                                last_seen.insert(sig_name.clone(), now);
                                            } else {
                                                // A new invalid frame must release the previous position immediately.
                                                decoded.remove(sig_name);
                                                last_seen.remove(sig_name);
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
                        let turn = cycle % low_every;
                        let has_key = {
                            let eng = engine_clone.lock().expect("engine mutex poisoned");
                            low_turns.iter().any(|(name, t)| *t == turn && eng.uses(name, &cfg.profile))
                        };
                        let low_due = low_due(cycle, low_every, output.live(), has_key);
                        let mut replies = Replies::new();
                        for group in combined.iter().filter(|group| group.turn.is_none_or(|t| low_due && t == turn)) {
                            if let Err(e) = read_combined(transport.as_mut(), &mut replies, &group.tx, &group.reads) {
                                read_error = Some(e.to_string());
                                break;
                            }
                        }

                        for (sig_name, sig_def) in &cfg.profile.signals {
                            if stop_clone.load(Ordering::Relaxed) || read_error.is_some() {
                                break;
                            }
                            if dry_run_clone.load(Ordering::Relaxed) {
                                output.stop();
                            }
                            // A cycle can take longer than a short press. A late release would look like a held key.
                            if output.live() {
                                let mut eng = engine_clone.lock().expect("engine mutex poisoned");
                                let now = Instant::now();
                                if eng.press_ended(now) {
                                    let (targets, _) = eng.input_status(&cfg.profile, &decoded);
                                    let frame = eng.evaluate(&decoded, &cfg.profile, now);
                                    drop(eng);
                                    if let Err(e) = output.send(targets, &frame) {
                                        dry_run_clone.store(true, Ordering::Relaxed);
                                        record(&app, LogLevel::Error, "output", format!("Game output stopped. {e}"));
                                    }
                                }
                            }
                            if !sig_def.enabled {
                                continue;
                            }
                            if low_turns.get(sig_name).is_some_and(|t| !low_due || *t != turn) {
                                continue;
                            }
                            if let SignalSource::Uds { .. } = &sig_def.source {
                                let payload = match read_shared(
                                    transport.as_mut(),
                                    &mut replies,
                                    &sig_def.source,
                                ) {
                                    Ok(payload) => payload,
                                    Err(e) => {
                                        read_error = Some(e.to_string());
                                        break;
                                    }
                                };
                                decoded.remove(sig_name);
                                let mut value = payload.as_deref().and_then(|bytes| decode_signal(bytes, &sig_def.decode));
                                let reading = match (&payload, value) {
                                    (None, _) => Reading::Missing,
                                    (_, None) => Reading::Unknown,
                                    _ => Reading::Value,
                                };
                                if sig_name == GEAR {
                                    value = first_gear.check(value);
                                }
                                if let Some(value) = value {
                                    decoded.insert(sig_name.clone(), value);
                                }
                                answers.add(sig_def.label.as_deref().unwrap_or(sig_name), reading, Instant::now());
                            }
                        }
                    }

                    if stop_clone.load(Ordering::Relaxed) {
                        break;
                    }
                    if let Some(err_msg) = read_error {
                        output.stop();
                        dry_run_clone.store(true, Ordering::Relaxed);
                        decoded.clear();
                        last_seen.clear();
                        engine_clone.lock().expect("engine mutex poisoned").reset_inputs();
                        record(&app, LogLevel::Warn, "connection",
                            format!("Connection lost. Reconnecting. {err_msg}"));
                        let _ = app.emit(
                            "telemetry",
                            TelemetrySnapshot {
                                live: false,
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
                        let retry = reconnect(&stop_clone, &RECONNECT_WAITS, || {
                            let result = transport.initialize(&adapter_config).and_then(|_| {
                                if passive_mode {
                                    transport.start_passive_monitor(
                                        &adapter_config.passive_can_filter,
                                        &adapter_config.passive_can_mask,
                                    )
                                } else {
                                    transport.share_filter(&routes)
                                }
                            });
                            if result.is_err() {
                                transport.close();
                            }
                            result
                        });
                        if stop_clone.load(Ordering::Relaxed) {
                            break;
                        }
                        if let Err(e) = retry {
                            let message = format!("Reconnect failed. Check the adapter and try again. {e}");
                            record(&app, LogLevel::Error, "connection", message.as_str());
                            output.error = Some(message);
                            break;
                        }
                        record(&app, LogLevel::Info, "connection", "Connected again.");
                        answers = Answers::default();
                        first_gear = FirstGear::default();
                        flashing.clear();
                        dry_run_clone.store(true, Ordering::Relaxed);
                        continue;
                    }

                    for (name, signal) in cfg.profile.signals.iter().filter(|(_, s)| s.enabled) {
                        let SignalSource::Lamps { signals, off_after_ms } = &signal.source else { continue };
                        let lamps = signals.iter().enumerate().try_fold(0u8, |code, (bit, lamp)| match decoded.get(lamp) {
                            Some(DecodedValue::Digital(on)) => Some(code | u8::from(*on) << bit),
                            _ => None,
                        });
                        let value = lamps.and_then(|lamps| {
                            let state = flashing.entry(name.clone()).or_default();
                            let code = state.check(lamps, Duration::from_millis(*off_after_ms), Instant::now());
                            decode_signal(&[code], &signal.decode)
                        });
                        match value {
                            Some(value) => decoded.insert(name.clone(), value),
                            None => decoded.remove(name),
                        };
                    }

                    if passive_mode {
                        for (name, signal) in cfg.profile.signals.iter()
                            .filter(|(_, s)| s.enabled && !matches!(s.source, SignalSource::Lamps { .. }))
                        {
                            let reading = if decoded.contains_key(name) { Reading::Value } else { Reading::Missing };
                            answers.add(signal.label.as_deref().unwrap_or(name), reading, now);
                        }
                    }
                    for (level, text) in answers.report(controls) {
                        record(&app, level, "connection", text);
                    }

                    let (frame, targets, has_input) = {
                        let mut eng = engine_clone.lock().expect("engine mutex poisoned");
                        let (targets, has_input) = eng.input_status(&cfg.profile, &decoded);
                        (
                            // The replies can take longer than a short press, so it must start now and not with the cycle.
                            eng.evaluate(&decoded, &cfg.profile, Instant::now()),
                            targets,
                            has_input,
                        )
                    };
                    if has_input {
                        last_input = now;
                    }
                    // A healthy vehicle can miss a reply. The frame then releases the controls, so
                    // output can stay on for a short time.
                    if dry_run_clone.load(Ordering::Relaxed) {
                        if let Err(e) = output.rest(targets.0) {
                            record(&app, LogLevel::Warn, "output", format!("The game cannot see a controller yet. {e}"));
                        }
                    } else if !has_input && last_input.elapsed() >= INPUT_GRACE {
                        output.stop();
                        let message = "Game output stopped because no control with a key or button answers. Check that the ignition is on, then enable it again.";
                        record(&app, LogLevel::Warn, "output", message);
                        output.error = Some(message.into());
                        dry_run_clone.store(true, Ordering::Relaxed);
                    } else if let Err(e) = output.send(targets, &frame) {
                        dry_run_clone.store(true, Ordering::Relaxed);
                        record(&app, LogLevel::Error, "output", format!("Game output stopped. {e}"));
                    }

                    if output.live() != was_live {
                        was_live = output.live();
                        record(&app, LogLevel::Info, "output", if was_live { "Game output is on." } else { "Game output is off." });
                    }

                    cycle += 1;
                    hz_cycles += 1;
                    let hz_elapsed = hz_start.elapsed().as_secs_f64();
                    if hz_elapsed >= 0.5 {
                        last_hz = hz_cycles as f64 / hz_elapsed;
                        hz_cycles = 0;
                        hz_start = Instant::now();
                    }
                    if last_speed.elapsed() >= Duration::from_secs(10) {
                        last_speed = Instant::now();
                        debug!("{last_hz:.1} updates per second");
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
                                DecodedValue::Selector(r) => {
                                    analog_map.insert(k.clone(), f64::from(r));
                                }
                                DecodedValue::RotaryRaw(r) => {
                                    analog_map.insert(k.clone(), f64::from(r));
                                }
                            }
                        }

                        let _ = app.emit(
                            "telemetry",
                            TelemetrySnapshot {
                                running: true,
                                connected: true,
                                live: output.live(),
                                status: if output.live() {
                                    "Game output on"
                                } else {
                                    "Input preview"
                                }
                                .into(),
                                error: output.error.clone(),
                                hz: last_hz,
                                signals: analog_map,
                                digital_signals: digital_map,
                                output: frame,
                            },
                        );
                        last_emit = Instant::now();
                    }
                }

                output.close();
                transport.close();
                let _ = app.emit(
                    "telemetry",
                    TelemetrySnapshot {
                        live: false,
                        running: false,
                        connected: false,
                        status: "Disconnected".to_string(),
                        error: if stop_clone.load(Ordering::Relaxed) {
                            None
                        } else {
                            output.error
                        },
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

    /// Ask the session to stop without waiting for it.
    pub fn request_stop(mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        self.handle = None;
    }
}

/// Wait on app exit until every session thread has ended, including one that Disconnect is still
/// closing. A port that is slow to open or close may be abandoned after `limit`.
pub fn wait_until_idle(active: &Arc<()>, limit: Duration) {
    let deadline = Instant::now() + limit;
    while Arc::strong_count(active) > 1 {
        if Instant::now() >= deadline {
            warn!("Controller runtime still closing at exit");
            return;
        }
        thread::sleep(Duration::from_millis(5));
    }
}

impl Drop for ControllerRuntime {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconnect_tries_again_until_it_works_or_the_user_stops() {
        let (stop, waits) = (AtomicBool::new(false), [Duration::from_millis(1); 5]);
        let mut attempts = 0;
        let mut fail_until = |last: u32, stop_at: u32| {
            attempts = 0;
            let result = reconnect(&stop, &waits, || {
                attempts += 1;
                stop.store(attempts == stop_at, Ordering::Relaxed);
                if attempts < last { Err(TransportError::NotConnected) } else { Ok(()) }
            });
            (result.is_ok(), attempts)
        };
        assert_eq!(fail_until(4, 0), (true, 4));
        assert_eq!(fail_until(9, 0), (false, 5));
        assert_eq!(fail_until(9, 2), (false, 2));
    }

    #[test]
    fn slow_requests_take_turns_and_go_only_to_their_own_module() {
        let uds = |tx: &str, rx: &str, id: &str, priority: &str| serde_json::json!({
            "kind": "digital", "priority": priority, "decode": { "type": "bitmask", "byte_index": 0, "bit_mask": 1 },
            "source": { "type": "uds", "tx": tx, "rx": rx, "service": "22", "id": id, "expected_frames": 1 }
        });
        let profile: VehicleProfile = serde_json::from_value(serde_json::json!({
            "schema_version": 1, "min_app_version": "0.1.0", "id": "test/car",
            "meta": { "make": "Test", "model": "Car", "status": "community" },
            "combined_reads": { "tx": "700", "requests": [["a", "b"], ["c"], ["d", "e"]] },
            "signals": {
                "a": uds("712", "77C", "1001", "high"), "b": uds("713", "77D", "1002", "high"),
                "c": uds("70E", "778", "1003", "low"),
                "d": uds("746", "7B0", "1004", "low"), "e": uds("746", "7B0", "1005", "low"),
                "same_reply_as_e": uds("746", "7B0", "1005", "low"), "alone": uds("746", "7B0", "1006", "low")
            }
        })).unwrap();
        let groups = combined_reads(&profile, 5);
        let sent: Vec<_> = groups.iter().map(|g| (g.tx.as_str(), g.turn)).collect();
        assert_eq!(sent, [("700", None), ("70E", Some(0)), ("746", Some(1))]);
        let turn = |name: &str| low_turn(&profile.signals[name].source, &groups);
        assert_eq!((turn("same_reply_as_e"), turn("alone")), (1, 0));
        assert_eq!(combined_reads(&profile, 1)[2].turn, Some(0));

        let reads = |live, has_key| (0..25).filter(|cycle| cycle % 5 == 1 && low_due(*cycle, 5, live, has_key)).count();
        assert_eq!((reads(false, false), reads(true, true), reads(true, false)), (5, 5, 1));
    }
}
