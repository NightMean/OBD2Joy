use crate::engine::logs::LogLevel;
use crate::record;
use crate::transport::elm327::Elm327Transport;
use crate::transport::simulator::SimulatorTransport;
use crate::transport::ObdTransport;
use crate::vehicle::policy;
use crate::vehicle::schema::{CanProtocol, TransportConfig};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Deserialize)]
pub struct UdsScanRequest {
    pub port_name: Option<String>,
    pub baud_rate: u32,
    pub simulate: bool,
    pub tx_header: String,
    pub rx_header: String,
    pub did_spec: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiscoveredDid {
    pub did: String,
    pub length: usize,
    pub hex: String,
    pub u16_be: Option<u16>,
    pub i16_be: Option<i16>,
    pub ascii: String,
    /// The value identifies the car or its owner, so the other fields are empty.
    pub hidden: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SnifferRequest {
    pub port_name: Option<String>,
    pub baud_rate: u32,
    pub simulate: bool,
    pub passive_can: bool,
    pub tx_header: String,
    pub rx_header: String,
    pub did_spec: String,
    pub can_filter: String,
    pub can_mask: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SnifferDiffEvent {
    pub source_id: String,
    pub hex: String,
    pub bytes: Vec<u8>,
    pub changed_indices: Vec<usize>,
}

/// Parse comma-separated DIDs or hex ranges like `1800-1820,F187`.
fn approved_dids(tx: &str, rx: &str, spec: &str) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    for part in spec.split(',') {
        let p = part.trim().to_ascii_uppercase();
        if p.is_empty() {
            continue;
        }
        if let Some((a, b)) = p.split_once('-') {
            let start = u16::from_str_radix(a.trim(), 16)
                .map_err(|_| format!("Invalid hex DID start: {a}"))?;
            let end = u16::from_str_radix(b.trim(), 16)
                .map_err(|_| format!("Invalid hex DID end: {b}"))?;
            if end < start {
                return Err(format!("DID range end {b} < start {a}"));
            }
            if (end - start) > 256 {
                return Err(
                    "Keep a single DID scan range <= 256 entries to avoid long stalls.".to_string(),
                );
            }
            for v in start..=end {
                out.push(format!("{v:04X}"));
            }
        } else {
            let v = u16::from_str_radix(&p, 16).map_err(|_| format!("Invalid hex DID: {p}"))?;
            out.push(format!("{v:04X}"));
        }
    }
    if out.is_empty() || out.len() > 256 {
        return Err("Choose between 1 and 256 DIDs.".into());
    }
    for did in &out {
        policy::read(tx, rx, "22", did, 0)?;
    }
    Ok(out)
}

/// True for a VIN, a serial number or a workshop code. People share scans to add a car, and a
/// control never uses these values.
fn identifies_car(did: &str, payload: &[u8]) -> bool {
    // Tester fingerprint, VW Group production ID, ECU serial number, VIN and workshop code.
    const PRIVATE_DIDS: [&str; 6] = ["F15A", "F15B", "F17C", "F18C", "F190", "F198"];
    let vin_character =
        |b: &u8| (b.is_ascii_uppercase() || b.is_ascii_digit()) && !b"IOQ".contains(b);
    PRIVATE_DIDS.contains(&did) || payload.windows(17).any(|w| w.iter().all(vin_character))
}

pub fn run_uds_scan(req: UdsScanRequest) -> Result<Vec<DiscoveredDid>, String> {
    let dids = approved_dids(&req.tx_header, &req.rx_header, &req.did_spec)?;
    let mut transport: Box<dyn ObdTransport> = if req.simulate {
        Box::new(SimulatorTransport::new())
    } else {
        Box::new(Elm327Transport::new(
            req.port_name.unwrap_or_default(),
            req.baud_rate,
            350,
        ))
    };

    let protocol = if req.tx_header.trim().len() == 8 {
        CanProtocol::Iso1576529bit500k
    } else {
        CanProtocol::Iso1576511bit500k
    };
    transport
        .initialize(&TransportConfig {
            protocol,
            ..TransportConfig::default()
        })
        .map_err(|e| e.to_string())?;

    let mut found = Vec::new();
    for did in dids {
        if let Some(payload) = transport
            .read_uds(&req.tx_header, &req.rx_header, "22", &did, 0)
            .map_err(|e| format!("Scan stopped. Check the adapter connection and try again. {e}"))?
        {
            if identifies_car(&did, &payload) {
                found.push(DiscoveredDid {
                    did,
                    length: payload.len(),
                    hex: String::new(),
                    u16_be: None,
                    i16_be: None,
                    ascii: String::new(),
                    hidden: true,
                });
                continue;
            }
            let u16_be = if payload.len() >= 2 {
                Some(u16::from_be_bytes([payload[0], payload[1]]))
            } else {
                None
            };
            let i16_be = if payload.len() >= 2 {
                Some(i16::from_be_bytes([payload[0], payload[1]]))
            } else {
                None
            };
            let ascii: String = payload
                .iter()
                .map(|&b| if b.is_ascii_graphic() { b as char } else { '.' })
                .collect();
            found.push(DiscoveredDid {
                did,
                length: payload.len(),
                hex: hex::encode_upper(&payload),
                u16_be,
                i16_be,
                ascii,
                hidden: false,
            });
        }
    }
    transport.close();
    Ok(found)
}

pub struct SnifferHandle {
    stop_flag: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl SnifferHandle {
    /// Start Live Watch. The new thread waits for `previous` to close the port, so the caller
    /// (the UI thread) never blocks on a slow adapter.
    pub fn start(
        app: AppHandle,
        req: SnifferRequest,
        on_error: tauri::ipc::Channel<()>,
        previous: Option<Self>,
    ) -> Result<Self, String> {
        let dids = if req.passive_can {
            policy::filters(&req.can_filter, &req.can_mask)?;
            Vec::new()
        } else {
            approved_dids(&req.tx_header, &req.rx_header, &req.did_spec)?
        };
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_clone = Arc::clone(&stop_flag);

        let handle = thread::Builder::new()
            .name("obd-sniffer".to_string())
            .spawn(move || {
                drop(previous);
                let mut transport: Box<dyn ObdTransport> = if req.simulate {
                    Box::new(SimulatorTransport::new())
                } else {
                    Box::new(Elm327Transport::new(
                        req.port_name.unwrap_or_default(),
                        req.baud_rate,
                        350,
                    ))
                };

                let result = (|| -> Result<(), crate::transport::TransportError> {
                    let is_29bit = if req.passive_can {
                        req.can_filter.trim().len() == 8 || req.can_mask.trim().len() == 8
                    } else {
                        req.tx_header.trim().len() == 8
                    };
                    transport.initialize(&TransportConfig {
                        protocol: if is_29bit {
                            CanProtocol::Iso1576529bit500k
                        } else {
                            CanProtocol::Iso1576511bit500k
                        },
                        ..TransportConfig::default()
                    })?;
                    let mut prev = HashMap::new();
                    if req.passive_can {
                        transport.start_passive_monitor(&req.can_filter, &req.can_mask)?;
                        while !stop_clone.load(Ordering::Relaxed) {
                            if let Some((can_id, data)) = transport.read_passive_frame()? {
                                emit_if_changed(&app, &mut prev, format!("CAN 0x{can_id}"), data);
                            }
                        }
                    } else {
                        let mut single_frame = HashSet::new();
                        while !stop_clone.load(Ordering::Relaxed) {
                            for did in &dids {
                                if stop_clone.load(Ordering::Relaxed) {
                                    break;
                                }
                                // Ask for one frame, which is faster, after a reply that fits in it.
                                // Three bytes can also be a long reply that lost its other frames.
                                let frames = u8::from(single_frame.contains(did));
                                let reply = transport.read_uds(
                                    &req.tx_header,
                                    &req.rx_header,
                                    "22",
                                    did,
                                    frames,
                                )?;
                                if reply.as_ref().is_some_and(|data| matches!(data.len(), 0..=2 | 4)) {
                                    single_frame.insert(did);
                                } else {
                                    single_frame.remove(did);
                                }
                                if let Some(data) = reply.filter(|data| !identifies_car(did, data)) {
                                    emit_if_changed(
                                        &app,
                                        &mut prev,
                                        format!("{} 0x{did}", req.tx_header.to_ascii_uppercase()),
                                        data,
                                    );
                                }
                            }
                            thread::sleep(Duration::from_millis(40));
                        }
                    }
                    Ok(())
                })();
                transport.close();
                if let (Err(e), false) = (result, stop_clone.load(Ordering::Relaxed)) {
                    record(&app, LogLevel::Error, "developer tools",
                        format!("Live Watch stopped after an adapter error. {e}"));
                    if on_error.send(()).is_err() {
                        log::warn!("Developer Tools no longer available");
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn sniffer thread: {e}"))?;

        Ok(Self {
            stop_flag,
            handle: Some(handle),
        })
    }

    pub fn stop(&mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

impl Drop for SnifferHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

fn emit_if_changed(
    app: &AppHandle,
    prev: &mut HashMap<String, Vec<u8>>,
    source_id: String,
    data: Vec<u8>,
) {
    let old = prev.get(&source_id);
    if old.map(|o| o.as_slice()) == Some(data.as_slice()) {
        return;
    }
    let max_len = data.len().max(old.map(|o| o.len()).unwrap_or(0));
    let changed_indices: Vec<usize> = (0..max_len)
        .filter(|&i| old.and_then(|o| o.get(i)) != data.get(i))
        .collect();
    let ev = SnifferDiffEvent {
        source_id: source_id.clone(),
        hex: hex::encode_upper(&data),
        bytes: data.clone(),
        changed_indices,
    };
    prev.insert(source_id, data);
    let _ = app.emit("discovery_diff", ev);
}

#[cfg(test)]
mod tests {
    use super::identifies_car;

    #[test]
    fn hides_values_that_identify_the_car_and_keeps_readings() {
        assert!(identifies_car("F190", &[1, 2]));
        assert!(identifies_car("0600", b"\x01TMBJG7NE0F0000001\x00"));
        assert!(!identifies_car("F187", b"5Q0937084  "));
        assert!(!identifies_car("1810", &[0x00, 0x00, 0x14]));
        assert!(!identifies_car("1000", &[0; 40]));
    }
}
