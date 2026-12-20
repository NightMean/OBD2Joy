use crate::transport::isotp::{parse_isotp_uds_response, parse_raw_can_line, parse_vin_payload};
use crate::transport::{ObdTransport, TransportError};
use crate::vehicle::policy;
use crate::vehicle::schema::TransportConfig;
use log::{debug, info};
use serialport::SerialPort;
use std::io::{Read, Write};
use std::thread;
use std::time::{Duration, Instant};

const ERROR_TOKENS: &[&str] = &[
    "NO DATA",
    "ERROR",
    "UNABLE TO CONNECT",
    "STOPPED",
    "CAN ERROR",
    "?",
];

pub struct Elm327Transport {
    port_name: String,
    baud_rate: u32,
    timeout: Duration,
    port: Option<Box<dyn SerialPort>>,
    current_tx: Option<String>,
    current_rx: Option<String>,
    monitoring: bool,
    line_buf: Vec<u8>,
    last_request: Option<Instant>,
}

pub(super) fn response_lines(buf: &[u8]) -> Vec<String> {
    // ATL0 leaves carriage returns between frames without line feeds.
    buf.split(|&b| b == b'>')
        .next()
        .unwrap_or_default()
        .split(|&b| matches!(b, b'\r' | b'\n'))
        .map(|line| String::from_utf8_lossy(line).trim().to_owned())
        .filter(|line| !line.is_empty())
        .collect()
}

impl Elm327Transport {
    pub fn new(port_name: String, baud_rate: u32, timeout_ms: u64) -> Self {
        Self {
            port_name,
            baud_rate,
            timeout: Duration::from_millis(timeout_ms.max(100)),
            port: None,
            current_tx: None,
            current_rx: None,
            monitoring: false,
            line_buf: Vec::with_capacity(256),
            last_request: None,
        }
    }

    fn send_command(
        &mut self,
        cmd: &str,
        extra_wait: Duration,
    ) -> Result<Vec<String>, TransportError> {
        let port = self.port.as_mut().ok_or(TransportError::NotConnected)?;
        let _ = port.clear(serialport::ClearBuffer::Input);
        let wire = format!("{cmd}\r");
        port.write_all(wire.as_bytes())?;
        port.flush()?;

        if !extra_wait.is_zero() {
            thread::sleep(extra_wait);
        }

        let mut buf = Vec::with_capacity(256);
        let mut byte = [0u8; 64];
        let deadline = Instant::now() + self.timeout.max(extra_wait + Duration::from_millis(150));

        while Instant::now() < deadline {
            match port.read(&mut byte) {
                Ok(n) if n > 0 => {
                    buf.extend_from_slice(&byte[..n]);
                    if byte[..n].contains(&b'>') {
                        break;
                    }
                }
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(TransportError::Io(e)),
            }
        }

        Ok(response_lines(&buf))
    }

    fn drain_until_prompt(&mut self, max_wait: Duration) -> Result<(), TransportError> {
        let port = self.port.as_mut().ok_or(TransportError::NotConnected)?;
        let mut byte = [0u8; 64];
        let deadline = Instant::now() + max_wait;
        while Instant::now() < deadline {
            match port.read(&mut byte) {
                Ok(n) if n > 0 => {
                    if byte[..n].contains(&b'>') {
                        break;
                    }
                }
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(TransportError::Io(e)),
            }
        }
        let _ = port.clear(serialport::ClearBuffer::Input);
        Ok(())
    }

    fn set_headers(&mut self, tx_header: &str, rx_header: &str) -> Result<(), TransportError> {
        let tx_norm = tx_header.trim().to_ascii_uppercase();
        if self.current_tx.as_deref() != Some(tx_norm.as_str()) {
            let resp = self.send_command(&format!("ATSH{tx_norm}"), Duration::ZERO)?;
            if !resp.iter().any(|r| r.eq_ignore_ascii_case("OK")) {
                return Err(TransportError::Other(
                    "Adapter rejected the diagnostic address. Check the adapter and protocol."
                        .into(),
                ));
            }
            self.current_tx = Some(tx_norm);
        }

        let rx_norm = rx_header.trim().to_ascii_uppercase();
        if !rx_norm.is_empty() && self.current_rx.as_deref() != Some(rx_norm.as_str()) {
            let resp = self.send_command(&format!("ATCRA{rx_norm}"), Duration::ZERO)?;
            if !resp.iter().any(|r| r.eq_ignore_ascii_case("OK")) {
                return Err(TransportError::Other(
                    "Adapter rejected the diagnostic address. Check the adapter and protocol."
                        .into(),
                ));
            }
            self.current_rx = Some(rx_norm);
        }
        Ok(())
    }
}

impl ObdTransport for Elm327Transport {
    fn initialize(&mut self, cfg: &TransportConfig) -> Result<(), TransportError> {
        policy::transport(cfg).map_err(TransportError::InvalidRequest)?;
        info!(
            "Opening serial port {} at {} baud",
            self.port_name, self.baud_rate
        );
        let port = serialport::new(&self.port_name, self.baud_rate)
            .timeout(Duration::from_millis(50))
            .open()?;
        self.port = Some(port);
        self.current_tx = None;
        self.current_rx = None;
        self.monitoring = false;
        self.line_buf.clear();

        let protocol_cmd = cfg.protocol.elm327_atsp();
        let st_cmd = format!("ATST{}", cfg.st_timeout_hex.trim().to_ascii_uppercase());
        let init_cmds = [
            ("ATZ", 1000u64),
            ("ATE0", 80),
            ("ATL0", 80),
            ("ATS0", 80),
            ("ATH1", 80),
            (protocol_cmd, 80),
            ("ATCAF1", 80),
            (cfg.adaptive_timing.as_str(), 80),
            (st_cmd.as_str(), 80),
        ];

        for (cmd, wait_ms) in init_cmds {
            let resp = self.send_command(cmd, Duration::from_millis(wait_ms))?;
            debug!("{cmd} -> {resp:?}");
            if cmd != "ATZ" && !resp.iter().any(|r| r.eq_ignore_ascii_case("OK")) {
                return Err(TransportError::Other(format!("Expected an ELM327 acknowledgement for {cmd}. Check the adapter and baud rate.")));
            }
        }

        info!("ELM327 initialized ({protocol_cmd})");
        Ok(())
    }

    fn read_uds(
        &mut self,
        tx_header: &str,
        rx_header: &str,
        service: &str,
        id: &str,
        expected_frames: u8,
    ) -> Result<Option<Vec<u8>>, TransportError> {
        // Only the fixed VIN request may use the functional broadcast address.
        if !(service == "09"
            && id == "02"
            && expected_frames == 0
            && matches!(tx_header, "7DF" | "7E0")
            && rx_header == "7E8")
        {
            policy::read(tx_header, rx_header, service, id, expected_frames)
                .map_err(TransportError::InvalidRequest)?;
        }
        if self.monitoring {
            self.stop_passive_monitor()?;
        }
        self.set_headers(tx_header, rx_header)?;

        let svc = service.trim().to_ascii_uppercase();
        let id_clean = id.trim().replace(' ', "").to_ascii_uppercase();
        let suffix = if expected_frames > 0 {
            format!("{expected_frames:X}")
        } else {
            String::new()
        };
        let cmd = format!("{svc}{id_clean}{suffix}");
        // Bound diagnostic traffic even with a fast adapter and many enabled signals.
        if let Some(last) = self.last_request {
            thread::sleep(Duration::from_millis(6).saturating_sub(last.elapsed()));
        }
        self.last_request = Some(Instant::now());
        let lines = self.send_command(&cmd, Duration::ZERO)?;
        if lines.is_empty() {
            return Ok(None);
        }
        if lines.iter().any(|l| {
            let u = l.to_ascii_uppercase();
            ERROR_TOKENS.iter().any(|tok| u.contains(tok))
        }) {
            return Ok(None);
        }

        let svc_byte = u8::from_str_radix(&svc, 16)
            .map_err(|_| TransportError::InvalidRequest(format!("Bad service hex: {svc}")))?;
        let pos_sid = svc_byte.wrapping_add(0x40);
        Ok(parse_isotp_uds_response(
            &lines, rx_header, &id_clean, pos_sid,
        ))
    }

    fn read_vin(&mut self) -> Result<Option<String>, TransportError> {
        // Standard OBD-II Mode 09 PID 02 (multi-frame, so expected_frames = 0)
        let payload = self.read_uds("7DF", "7E8", "09", "02", 0)?;
        if let Some(bytes) = payload {
            if let Some(vin) = parse_vin_payload(&bytes) {
                return Ok(Some(vin));
            }
        }
        // Fallback: direct physical request to primary Engine ECU 7E0
        let payload = self.read_uds("7E0", "7E8", "09", "02", 0)?;
        Ok(payload.and_then(|b| parse_vin_payload(&b)))
    }

    fn start_passive_monitor(
        &mut self,
        can_filter: &str,
        can_mask: &str,
    ) -> Result<(), TransportError> {
        policy::filters(can_filter, can_mask).map_err(TransportError::InvalidRequest)?;
        self.send_command("ATCAF0", Duration::from_millis(50))?;
        self.send_command("ATAL", Duration::from_millis(50))?;
        if !can_mask.trim().is_empty() {
            self.send_command(
                &format!("ATCM{}", can_mask.trim().to_ascii_uppercase()),
                Duration::from_millis(50),
            )?;
        }
        if !can_filter.trim().is_empty() {
            self.send_command(
                &format!("ATCF{}", can_filter.trim().to_ascii_uppercase()),
                Duration::from_millis(50),
            )?;
        }
        let port = self.port.as_mut().ok_or(TransportError::NotConnected)?;
        let _ = port.clear(serialport::ClearBuffer::Input);
        port.write_all(b"ATMA\r")?;
        port.flush()?;
        self.monitoring = true;
        self.line_buf.clear();
        info!("Started passive CAN monitor (ATMA)");
        Ok(())
    }

    fn read_passive_frame(&mut self) -> Result<Option<(String, Vec<u8>)>, TransportError> {
        let port = self.port.as_mut().ok_or(TransportError::NotConnected)?;
        let mut chunk = [0u8; 64];
        match port.read(&mut chunk) {
            Ok(n) if n > 0 => {
                self.line_buf.extend_from_slice(&chunk[..n]);
            }
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
            Err(e) => return Err(TransportError::Io(e)),
        }

        let Some(pos) = self.line_buf.iter().position(|&b| b == b'\r' || b == b'\n') else {
            return Ok(None);
        };
        let raw_line: Vec<u8> = self.line_buf.drain(..=pos).collect();
        let line = String::from_utf8_lossy(&raw_line).trim().to_string();
        if line.is_empty() {
            return Ok(None);
        }

        let upper = line.to_ascii_uppercase();
        if upper.contains("BUFFER FULL") || upper.contains("STOPPED") || upper.contains('>') {
            debug!("ATMA interrupted ({line}); draining prompt before restart");
            if !upper.contains('>') {
                self.drain_until_prompt(Duration::from_millis(250))?;
            }
            self.line_buf.clear();
            if let Some(p) = self.port.as_mut() {
                p.write_all(b"ATMA\r")?;
                p.flush()?;
            }
            return Ok(None);
        }

        Ok(parse_raw_can_line(&line))
    }

    fn stop_passive_monitor(&mut self) -> Result<(), TransportError> {
        if !self.monitoring {
            return Ok(());
        }
        if let Some(port) = self.port.as_mut() {
            let _ = port.write_all(b"\r");
            let _ = port.flush();
        }
        thread::sleep(Duration::from_millis(80));
        let _ = self.drain_until_prompt(Duration::from_millis(300));
        self.monitoring = false;
        self.line_buf.clear();
        let _ = self.send_command("ATCAF1", Duration::from_millis(50));
        Ok(())
    }

    fn close(&mut self) {
        if self.port.is_some() {
            let _ = self.stop_passive_monitor();
            let _ = self.send_command("ATPC", Duration::from_millis(50));
            self.port = None;
            info!("Closed serial port {}", self.port_name);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_untrusted_fields_before_opening_or_writing_the_port() {
        let mut adapter = Elm327Transport::new(String::new(), 115200, 350);
        let cfg = TransportConfig {
            adaptive_timing: "other".into(),
            ..Default::default()
        };
        assert!(matches!(
            adapter.initialize(&cfg),
            Err(TransportError::InvalidRequest(_))
        ));
        assert!(matches!(
            adapter.read_uds("712", "77C", "00", "180B", 1),
            Err(TransportError::InvalidRequest(_))
        ));
        assert!(matches!(
            adapter.start_passive_monitor("123\r", ""),
            Err(TransportError::InvalidRequest(_))
        ));
        assert!(matches!(
            adapter.read_uds("712", "77C", "22", "180B", 1),
            Err(TransportError::NotConnected)
        ));
    }
}
