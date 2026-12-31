use crate::transport::trace::Trace;
use crate::transport::{ObdTransport, TransportError};
use crate::vehicle::schema::TransportConfig;
use std::thread;
use std::time::{Duration, Instant};

/// The name that selects the simulator in the list of ports.
pub const PORT: &str = "SIMULATOR";

/// Deterministic software vehicle simulator (simulates a Škoda Octavia Mk3 MQB).
/// It runs the app without a car in development builds. The released app does not contain it.
pub struct SimulatorTransport {
    started_at: Instant,
    monitoring: bool,
    trace: Trace,
}

impl SimulatorTransport {
    pub fn new() -> Self {
        Self {
            started_at: Instant::now(),
            monitoring: false,
            trace: Trace::default(),
        }
    }
}

impl SimulatorTransport {
    fn simulate(&self, tx_header: &str, service: &str, id: &str) -> Option<Vec<u8>> {
        // Keep simulated loop around ~45 Hz
        thread::sleep(Duration::from_millis(6));
        let t = self.started_at.elapsed().as_secs_f64();
        let tx = tx_header.to_ascii_uppercase();
        let svc = service.to_ascii_uppercase();
        let id = id.to_ascii_uppercase();

        // ECU Part Numbers (UDS 22 F1 87) for Auto-Detection testing
        if svc == "22" && id == "F187" {
            return match tx.as_str() {
                "712" => Some(b"5Q0909144R ".to_vec()),
                "713" => Some(b"5Q0907379CK".to_vec()),
                "714" => Some(b"5E0920781B ".to_vec()),
                "710" => Some(b"5Q0907530AM".to_vec()),
                _ => None,
            };
        }

        // MQB steering position (712 / 1812). The observed third byte stays at 01.
        if tx == "712" && svc == "22" && id == "1812" {
            let deg = 145.0 * (t * 1.1).sin();
            let raw = (-deg / 0.1).round() as i16;
            let [hi, lo] = raw.to_be_bytes();
            return Some(vec![hi, lo, 0x01]);
        }

        // OBD-II Accelerator Pedal (7E0 / 01 49, also 22 F449): 14.1% idle -> 85% full
        if tx == "7E0" && matches!((svc.as_str(), id.as_str()), ("01", "49") | ("22", "F449")) {
            let wave = (t * 0.8).sin().max(0.0);
            let pct = 14.1 + wave * 70.9;
            let raw = ((pct / 100.0) * 255.0).round().clamp(0.0, 255.0) as u8;
            return Some(vec![raw]);
        }

        // MQB ABS Brake Pressure (713 / 1810): [00, hi, lo] * 0.01 bar
        if tx == "713" && svc == "22" && id == "1810" {
            let wave = (-(t * 0.8).sin()).max(0.0);
            let bar = 0.2 + wave * 32.0;
            let raw = (bar / 0.01).round().clamp(0.0, 65535.0) as u16;
            let be = raw.to_be_bytes();
            return Some(vec![0x00, be[0], be[1]]);
        }

        // Simulated Climatronic buttons (746 / 2010)
        if tx == "746" && svc == "22" && id == "2010" {
            let sec = t as u64;
            let b0 = if sec.is_multiple_of(6) {
                0x01
            } else if sec % 6 == 3 {
                0x02
            } else {
                0x00
            };
            return Some(vec![b0, 0x00, 0x00, 0x00]);
        }

        None
    }
}

impl Default for SimulatorTransport {
    fn default() -> Self {
        Self::new()
    }
}

impl ObdTransport for SimulatorTransport {
    fn initialize(&mut self, _cfg: &TransportConfig) -> Result<(), TransportError> {
        self.started_at = Instant::now();
        Ok(())
    }

    fn adapter(&self) -> String {
        "Simulator, with steering, brake and accelerator only".into()
    }

    fn read_uds(
        &mut self,
        tx_header: &str,
        rx_header: &str,
        service: &str,
        id: &str,
        _expected_frames: u8,
    ) -> Result<Option<Vec<u8>>, TransportError> {
        let start = Instant::now();
        let reply = self.simulate(tx_header, service, id);
        // The same form as a reply from a real adapter: address, length, service + 40 hex, ID, data.
        let text = reply.as_ref().map_or("NO DATA".into(), |data| {
            let service = u8::from_str_radix(service, 16).unwrap_or_default() + 0x40;
            format!("{rx_header}{:02X}{service:02X}{id}{}", 1 + id.len() / 2 + data.len(), hex::encode_upper(data))
        });
        self.trace.command(&format!("{service}{id}"), Some(tx_header), &[text], start.elapsed());
        Ok(reply)
    }

    fn read_vin(&mut self) -> Result<Option<String>, TransportError> {
        Ok(Some("TMBJG7NE0F0000001".to_string()))
    }

    fn start_passive_monitor(
        &mut self,
        _can_filter: &str,
        _can_mask: &str,
    ) -> Result<(), TransportError> {
        self.monitoring = true;
        Ok(())
    }

    fn read_passive_frame(&mut self) -> Result<Option<(String, Vec<u8>)>, TransportError> {
        thread::sleep(Duration::from_millis(20));
        let t = self.started_at.elapsed().as_secs_f64();
        let raw = ((120.0 * (t * 1.1).sin()) / 0.1).round() as i16;
        let b = raw.to_be_bytes();
        Ok(Some(("086".to_string(), vec![b[0], b[1], 0, 0, 0, 0, 0, 0])))
    }

    fn stop_passive_monitor(&mut self) -> Result<(), TransportError> {
        self.monitoring = false;
        Ok(())
    }

    fn close(&mut self) {
        self.monitoring = false;
    }
}
