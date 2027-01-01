use crate::transport::isotp::{parse_isotp_uds_response, parse_raw_can_line, parse_vin_payload, split_values};
use crate::transport::trace::Trace;
use crate::transport::{list_serial_ports, ObdTransport, TransportError};
use crate::vehicle::address::Address;
use crate::vehicle::policy;
use crate::vehicle::schema::{CanProtocol, CombinedRead, TransportConfig};
use log::{debug, info};
use serialport::SerialPort;
use std::collections::{HashMap, HashSet};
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
    protocol: CanProtocol,
    headers: HeaderState,
    flow: FlowControl,
    /// Requests for one frame that got the start of a longer reply.
    cut_replies: HashSet<String>,
    /// Addresses outside the diagnostic ranges that the car does not use for its own messages, with
    /// the time of the last check or reply.
    unused: HashMap<u32, Instant>,
    /// The state of each combined request.
    combined: HashMap<String, Combined>,
    monitoring: bool,
    line_buf: Vec<u8>,
    last_request: Option<Instant>,
    /// Commands in a row that got no byte back, not even a prompt.
    unanswered: u8,
    /// A module replied since setup, so the protocol is known.
    protocol_found: bool,
    /// Echo stayed on after setup, as on some copies of the adapter.
    echoes: bool,
    /// The version text that the adapter prints after a reset.
    version: String,
    trace: Trace,
}

const MAX_UNANSWERED: u8 = 3;

/// Cars repeat almost all of their own messages at least once per second.
const LISTEN: Duration = Duration::from_millis(if cfg!(test) { 50 } else { 1500 });

/// Without a reply for this time, the car can be asleep. It sends its messages again when it wakes up,
/// so the app must listen again.
const LISTEN_AGAIN: Duration = Duration::from_millis(if cfg!(test) { 200 } else { 10_000 });

/// An automatic protocol search can test every protocol. A new command would cancel it.
const SEARCH_LIMIT: Duration = Duration::from_secs(8);

/// The adapter prints one of these after a loss of power. Its settings are then lost.
fn restarted(line: &str) -> bool {
    ["ELM327", "LV RESET", "ERR94"].iter().any(|text| line.contains(text))
}

fn restart_error() -> TransportError {
    TransportError::Other("The adapter restarted. Check its power supply.".into())
}

#[derive(Default)]
struct HeaderState {
    cp: Option<String>,
    tx: Option<String>,
    rx: Option<String>,
    /// The numbers of the module and of the tester, for cars that put them in the data.
    unit: Option<(u8, u8)>,
    /// The address of the present module, for the log.
    target: Option<String>,
    /// Reply addresses that all pass the present filter of the adapter.
    shared: Vec<String>,
}

/// Each free bit of the mask doubles the accepted addresses, so this limits them to 64 of 2048.
const MAX_FREE_BITS: u32 = 6;

/// One filter and mask that accept every reply address, for 11-bit addresses only. `None` if the
/// filter would be too wide to be useful.
fn shared_filter(routes: &[(String, String)]) -> Option<(String, String)> {
    let replies: Vec<u32> = routes.iter()
        .map(|(_, rx)| Address::parse(rx).filter(|rx| !rx.is_29bit).map(|rx| rx.id))
        .collect::<Option<_>>()?;
    let ones = replies.iter().copied().reduce(|a, b| a & b)?;
    let any = replies.iter().fold(0, |a, b| a | b);
    let mask = 0x7FF & !(ones ^ any);
    let filter = ones & mask;
    ((!mask & 0x7FF).count_ones() <= MAX_FREE_BITS).then(|| (format!("{filter:03X}"), format!("{mask:03X}")))
}

/// The number of the tester in a reply, unless the app sets another one.
const TESTER: u8 = 0xF1;

impl HeaderState {
    // 29-bit CAN headers split into ATCP <2-hex priority> + ATSH <6-hex header> for broad
    // ELM327 v1.2+/v1.4/v1.5/v2.x and STN compatibility; ATCRA accepts both 3- and 8-hex IDs.
    fn select(
        &mut self,
        to: Address,
        from: Option<Address>,
        mut send_ok: impl FnMut(&str) -> Result<(), TransportError>,
    ) -> Result<(), TransportError> {
        let tx = to.can_id();
        if self.tx.as_ref() != Some(&tx) {
            if to.is_29bit {
                let (cp, sh) = tx.split_at(2);
                if self.cp.as_deref() != Some(cp) {
                    send_ok(&format!("ATCP{cp}"))?;
                    self.cp = Some(cp.to_owned());
                }
                send_ok(&format!("ATSH{sh}"))?;
            } else {
                send_ok(&format!("ATSH{tx}"))?;
            }
            self.tx = Some(tx);
        }
        self.select_unit(to.unit.zip(from.and_then(|from| from.unit)), &mut send_ok)?;

        if let Some(rx) = from.map(Address::can_id) {
            if self.rx.as_ref() != Some(&rx) && !self.shared.contains(&rx) {
                self.shared.clear();
                send_ok(&format!("ATCRA{rx}"))?;
                self.rx = Some(rx);
            }
        }
        Ok(())
    }

    /// Set the number of the module in each request and of the tester in each reply.
    fn select_unit(
        &mut self,
        unit: Option<(u8, u8)>,
        mut send_ok: impl FnMut(&str) -> Result<(), TransportError>,
    ) -> Result<(), TransportError> {
        let Some((module, tester)) = unit else {
            if self.unit.is_some() {
                send_ok("ATCEA")?;
                self.unit = None;
            }
            return Ok(());
        };
        let known = self.unit.map_or(TESTER, |(_, tester)| tester);
        if self.unit.is_none_or(|(known, _)| known != module) {
            send_ok(&format!("ATCEA{module:02X}"))?;
            self.unit = Some((module, known));
        }
        if known != tester {
            send_ok(&format!("ATCER{tester:02X}"))?;
            self.unit = Some((module, tester));
        }
        Ok(())
    }
}

#[derive(Default)]
struct FlowControl {
    data: Option<String>,
    header: Option<String>,
    enabled: bool,
    unsupported: bool,
}

impl FlowControl {
    // On MQB the response ID does not imply the request ID. The adapter must
    // acknowledge the first ISO-TP frame on the same physical route as the read.
    fn select(
        &mut self,
        to: Option<Address>,
        mut send: impl FnMut(&str) -> Result<bool, TransportError>,
    ) -> Result<(), TransportError> {
        if self.unsupported {
            return Ok(());
        }
        if self.enabled && !to.is_some_and(|to| self.points_to(to)) {
            if let Some(to) = to {
                if self.point_to(to, &mut send)? {
                    return Ok(());
                }
            }
            if !send("ATFCSM0")? {
                return Err(TransportError::Other(
                    "Could not restore automatic flow control. Reconnect the adapter.".into(),
                ));
            }
            self.enabled = false;
        }
        let Some(to) = to else { return Ok(()) };
        if self.enabled {
            return Ok(());
        }
        if !self.point_to(to, &mut send)? || !send("ATFCSM1")? {
            log::warn!("Adapter lacks manual ISO-TP flow control. Multi-frame readings may be intermittent.");
            self.unsupported = true;
        } else {
            self.enabled = true;
        }
        Ok(())
    }

    /// Clear to send, without a limit or a pause. The number of the module comes first.
    fn data_for(to: Address) -> String {
        to.unit.map(|unit| format!("{unit:02X}")).unwrap_or_default() + "300000"
    }

    fn points_to(&self, to: Address) -> bool {
        self.data == Some(Self::data_for(to)) && self.header == Some(to.can_id())
    }

    fn point_to(
        &mut self,
        to: Address,
        mut send: impl FnMut(&str) -> Result<bool, TransportError>,
    ) -> Result<bool, TransportError> {
        for (known, command, value) in [
            (&mut self.data, "ATFCSD", Self::data_for(to)),
            (&mut self.header, "ATFCSH", to.can_id()),
        ] {
            if known.as_ref() != Some(&value) {
                if !send(&format!("{command}{value}"))? {
                    return Ok(false);
                }
                *known = Some(value);
            }
        }
        Ok(true)
    }
}

const MAX_MISSES: u8 = 3;
const COMBINED_PAUSE: Duration = Duration::from_secs(10);

/// What the app learned about one combined request. With the number of frames, the adapter does
/// not wait for its timeout after the last reply.
#[derive(Debug, Default, PartialEq)]
struct Combined {
    frames: Option<usize>,
    /// Requests in a row that were incomplete or had another number of frames.
    misses: u8,
    paused_until: Option<Instant>,
}

impl Combined {
    fn update(&mut self, complete: bool, frames: usize, now: Instant) {
        // The adapter accepts one hex digit for the number.
        let usable = complete && frames <= 15;
        if usable && self.frames.is_none_or(|known| known == frames) {
            *self = Self { frames: Some(frames), ..Default::default() };
            return;
        }
        self.misses += 1;
        if self.misses >= MAX_MISSES {
            // The car can be off, so try again later.
            *self = Self { paused_until: (!usable).then(|| now + COMBINED_PAUSE), ..Default::default() };
        }
    }
}

/// The frames that the adapter counts. It does not count a message that a reply comes later.
fn counted_frames(lines: &[String]) -> usize {
    lines.iter().filter(|line| {
        let line: String = line.chars().filter(|c| !c.is_whitespace()).collect();
        let pending = line.get(5..7) == Some("7F") && line.get(9..11) == Some("78");
        line.len() > 5 && line.bytes().all(|b| b.is_ascii_hexdigit()) && !pending
    }).count()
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

/// The module at this address sent the first frame of a longer reply.
fn starts_long_reply(lines: &[String], rx: Address) -> bool {
    let rx = rx.can_id() + &rx.unit.map(|unit| format!("{unit:02X}")).unwrap_or_default();
    lines.iter().any(|line| {
        let line: String = line.chars().filter(|c| !c.is_whitespace()).collect();
        line.to_ascii_uppercase().strip_prefix(&rx).is_some_and(|data| data.starts_with('1'))
    })
}

fn drain_until_prompt(port: &mut impl Read, max_wait: Duration) -> Result<(), TransportError> {
    let mut chunk = [0u8; 64];
    let deadline = Instant::now() + max_wait;
    while Instant::now() < deadline {
        match port.read(&mut chunk) {
            Ok(n) if chunk[..n].contains(&b'>') => return Ok(()),
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
            Err(e) => return Err(TransportError::Io(e)),
        }
    }
    Err(TransportError::Other(
        "No prompt after passive CAN stopped. Reconnect the adapter.".into(),
    ))
}

fn read_monitor(
    port: &mut (impl Read + Write),
    buf: &mut Vec<u8>,
) -> Result<Option<(String, Vec<u8>)>, TransportError> {
    // One serial read can contain several frames. Consume them before blocking again.
    let delimiter = |b: &u8| matches!(*b, b'\r' | b'\n' | b'>');
    if !buf.iter().any(delimiter) {
        let mut chunk = [0u8; 64];
        match port.read(&mut chunk) {
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(e) if e.kind() == std::io::ErrorKind::TimedOut => return Ok(None),
            Err(e) => return Err(TransportError::Io(e)),
        }
    }
    let Some(pos) = buf.iter().position(delimiter) else {
        if buf.len() > 256 {
            return Err(TransportError::Other(
                "The app cannot read a frame from the adapter. Reconnect the adapter and try again.".into(),
            ));
        }
        return Ok(None);
    };
    let raw: Vec<u8> = buf.drain(..=pos).collect();
    let line = String::from_utf8_lossy(&raw);
    let upper = line.to_ascii_uppercase();
    if restarted(&upper) {
        return Err(restart_error());
    }
    if upper.contains("CAN ERROR") || upper.contains("UNABLE TO CONNECT") {
        return Err(TransportError::Other(
            "The adapter cannot read this CAN bus. Check the protocol and speed.".into(),
        ));
    }
    let prompt = raw[pos] == b'>';
    if prompt || upper.contains("BUFFER FULL") || upper.contains("STOPPED") {
        debug!("ATMA interrupted; waiting for adapter prompt");
        if !prompt && !buf.contains(&b'>') {
            drain_until_prompt(port, Duration::from_millis(250))?;
        }
        buf.clear();
        port.write_all(b"ATMA\r")?;
        port.flush()?;
        return Ok(None);
    }
    Ok(parse_raw_can_line(&line))
}

impl Elm327Transport {
    pub fn new(port_name: String, baud_rate: u32, timeout_ms: u64) -> Self {
        Self {
            port_name,
            baud_rate,
            timeout: Duration::from_millis(timeout_ms.max(100)),
            port: None,
            protocol: CanProtocol::Iso1576511bit500k,
            headers: HeaderState::default(),
            flow: FlowControl::default(),
            cut_replies: HashSet::new(),
            unused: HashMap::new(),
            combined: HashMap::new(),
            monitoring: false,
            line_buf: Vec::with_capacity(256),
            last_request: None,
            unanswered: 0,
            protocol_found: false,
            echoes: false,
            version: String::new(),
            trace: Trace::default(),
        }
    }

    fn open_port(&self) -> Result<Box<dyn SerialPort>, TransportError> {
        info!(
            "Opening serial port {} at {} baud",
            self.port_name, self.baud_rate
        );
        let builder =
            serialport::new(&self.port_name, self.baud_rate).timeout(Duration::from_millis(50));
        #[cfg(windows)]
        let port =
            super::windows_open::open(&self.port_name, Duration::from_secs(20), move || {
                builder.open().map_err(open_error)
            })?;
        #[cfg(not(windows))]
        let port = builder.open().map_err(open_error)?;
        Ok(port)
    }

    fn send_command(
        &mut self,
        cmd: &str,
        extra_wait: Duration,
    ) -> Result<Vec<String>, TransportError> {
        let start = Instant::now();
        let reply = self.exchange(cmd, extra_wait);
        match &reply {
            Ok(lines) => self.trace.command(cmd, self.headers.target.as_deref(), lines, start.elapsed()),
            Err(e) => debug!("{cmd} failed. {e}"),
        }
        reply
    }

    fn exchange(&mut self, cmd: &str, extra_wait: Duration) -> Result<Vec<String>, TransportError> {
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
        let start = Instant::now();
        let mut limit = self.timeout.max(extra_wait + Duration::from_millis(150));

        while start.elapsed() < limit {
            match port.read(&mut byte) {
                Ok(n) if n > 0 => {
                    buf.extend_from_slice(&byte[..n]);
                    if byte[..n].contains(&b'>') {
                        break;
                    }
                    // Later searches use the normal limit, because game output waits for the reply.
                    if !self.protocol_found && buf.windows(9).any(|w| w == b"SEARCHING") {
                        limit = SEARCH_LIMIT;
                    }
                }
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(TransportError::Io(e)),
            }
        }

        self.unanswered = if buf.is_empty() { self.unanswered.saturating_add(1) } else { 0 };
        Ok(response_lines(&buf))
    }

    /// Send one request to the car. `None` means that no module gave a usable reply.
    fn request(&mut self, cmd: &str) -> Result<Option<Vec<String>>, TransportError> {
        // Bound diagnostic traffic even with a fast adapter and many enabled signals.
        if let Some(last) = self.last_request {
            thread::sleep(Duration::from_millis(6).saturating_sub(last.elapsed()));
        }
        self.last_request = Some(Instant::now());
        let lines = self.send_command(cmd, Duration::ZERO)?;
        // A module without data still gives a prompt or "NO DATA". An adapter that lost power sends
        // nothing at all, while a USB port can stay open.
        if self.unanswered >= MAX_UNANSWERED {
            return Err(TransportError::Other(
                "The adapter stopped responding. Check its connection to the car.".into(),
            ));
        }
        if lines.is_empty() {
            return Ok(None);
        }
        // After a restart, echo is on again and the replies have no address.
        if lines.iter().any(|l| {
            restarted(&l.to_ascii_uppercase()) || (!self.echoes && l.eq_ignore_ascii_case(cmd))
        }) {
            return Err(restart_error());
        }
        if lines.iter().any(|l| {
            let u = l.to_ascii_uppercase();
            ERROR_TOKENS.iter().any(|tok| u.contains(tok))
        }) {
            return Ok(None);
        }
        Ok(Some(lines))
    }

    fn select_flow(&mut self, to: Option<Address>) -> Result<(), TransportError> {
        let mut flow = std::mem::take(&mut self.flow);
        let result = flow.select(to, |cmd| {
            let reply = self.send_command(cmd, Duration::ZERO)?;
            match reply.as_slice() {
                [s] if s.eq_ignore_ascii_case("OK") => Ok(true),
                [s] if s == "?" => Ok(false),
                _ => Err(TransportError::Other(
                    "No flow control acknowledgement. Reconnect the adapter.".into(),
                )),
            }
        });
        self.flow = flow;
        result
    }

    fn set_headers(&mut self, tx_header: &str, rx_header: &str) -> Result<Address, TransportError> {
        let to = address(tx_header)?;
        let from = if rx_header.is_empty() { None } else { Some(address(rx_header)?) };
        self.check_unused(to)?;
        self.with_headers(|headers, send_ok| headers.select(to, from, send_ok))?;
        self.headers.target = Some(tx_header.to_ascii_uppercase());
        Ok(to)
    }

    fn with_headers(
        &mut self,
        change: impl FnOnce(&mut HeaderState, &mut dyn FnMut(&str) -> Result<(), TransportError>) -> Result<(), TransportError>,
    ) -> Result<(), TransportError> {
        let mut headers = std::mem::take(&mut self.headers);
        let result = change(&mut headers, &mut |cmd| {
            let resp = self.send_command(cmd, Duration::ZERO)?;
            if cmd.starts_with("ATCE") && resp.iter().any(|r| r == "?") {
                return Err(TransportError::Address(
                    "This adapter cannot read cars that use module numbers. Help lists the tested adapters.".into(),
                ));
            }
            if !resp.iter().any(|r| r.eq_ignore_ascii_case("OK")) {
                return Err(TransportError::Other(
                    "The adapter did not accept the address of a control unit. Reconnect the adapter and try again."
                        .into(),
                ));
            }
            Ok(())
        });
        self.headers = headers;
        result
    }

    /// Listen before the first request to an address that is not reserved for diagnosis. A message of
    /// the car itself has the same form as a request, so a control unit could take one for the other.
    fn check_unused(&mut self, to: Address) -> Result<(), TransportError> {
        if to.is_diagnostic() || self.unused.get(&to.id).is_some_and(|checked| checked.elapsed() < LISTEN_AGAIN) {
            return Ok(());
        }
        self.unused.remove(&to.id);
        let id = to.can_id();
        if self.protocol == CanProtocol::Auto {
            return Err(TransportError::Address(format!("The address {id} needs a vehicle profile with a fixed protocol.")));
        }
        // With a module number, the adapter would hide messages that start with another byte.
        self.with_headers(|headers, send_ok| headers.select_unit(None, send_ok))?;
        let listening = self.begin_monitor(&id, if to.is_29bit { "1FFFFFFF" } else { "7FF" })?;
        let start = Instant::now();
        while listening && self.line_buf.is_empty() && start.elapsed() < LISTEN {
            let port = self.port.as_mut().ok_or(TransportError::NotConnected)?;
            let mut chunk = [0u8; 64];
            match port.read(&mut chunk) {
                Ok(n) => self.line_buf.extend_from_slice(&chunk[..n]),
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(TransportError::Io(e)),
            }
        }
        // Only silence means that the address is free. A message or an error of the adapter does not.
        let silent = self.line_buf.is_empty();
        self.stop_passive_monitor()?;
        if !listening || !silent {
            return Err(TransportError::Address(format!(
                "The car uses the address {id} for its own messages, or the adapter cannot check it. The app does not send requests to this address."
            )));
        }
        // The adapter starts a connection with a standard request, which these modules can ignore.
        if !self.protocol_found {
            self.send_command("ATBI", Duration::ZERO)?;
        }
        self.unused.insert(to.id, Instant::now());
        Ok(())
    }

    /// Show all messages that pass the filter. `false` if the adapter refused a setting for it.
    fn begin_monitor(&mut self, can_filter: &str, can_mask: &str) -> Result<bool, TransportError> {
        self.select_flow(None)?;
        // The filter below replaces the one for a module.
        self.headers.shared.clear();
        self.headers.rx = None;
        // Short messages need no ATAL, so its reply does not matter.
        self.send_command("ATAL", Duration::from_millis(50))?;
        let mut accepted = true;
        for (command, value) in [("ATCAF", "0"), ("ATCM", can_mask.trim()), ("ATCF", can_filter.trim())] {
            if !value.is_empty() {
                let reply = self.send_command(&format!("{command}{}", value.to_ascii_uppercase()), Duration::from_millis(50))?;
                accepted &= reply.iter().any(|r| r.eq_ignore_ascii_case("OK"));
            }
        }
        let port = self.port.as_mut().ok_or(TransportError::NotConnected)?;
        let _ = port.clear(serialport::ClearBuffer::Input);
        port.write_all(b"ATMA\r")?;
        port.flush()?;
        self.monitoring = true;
        self.line_buf.clear();
        Ok(accepted)
    }
}

fn address(text: &str) -> Result<Address, TransportError> {
    Address::parse(text).ok_or_else(|| TransportError::InvalidRequest(format!("{text} is not an address.")))
}

/// The advice for a port that does not open. The adapter itself did not answer yet.
fn open_error(error: serialport::Error) -> TransportError {
    let denied = error.kind() == serialport::ErrorKind::Io(std::io::ErrorKind::PermissionDenied);
    let advice = if cfg!(target_os = "linux") && denied {
        "Add your user to the dialout group, then sign out and sign in again."
    } else {
        "Check that the adapter has power and that no other app uses it, then try again."
    };
    TransportError::Other(format!("The port did not open. {advice} ({})", error.to_string().trim()))
}

/// The advice for a setup command without an OK.
fn refused(cmd: &str, reply: &[String]) -> TransportError {
    TransportError::Other(if reply.is_empty() {
        "The adapter does not answer. Check that it has power and that you chose the correct port. For a USB adapter, also try a different adapter speed.".into()
    } else if reply.iter().any(|line| line == "?") {
        format!("This adapter does not support the command {cmd}. Help lists the tested adapters.")
    } else {
        format!("The app cannot read the answer of the adapter to {cmd}. Reconnect the adapter or try a different adapter speed.")
    })
}

impl ObdTransport for Elm327Transport {
    fn initialize(&mut self, cfg: &TransportConfig) -> Result<(), TransportError> {
        policy::transport(cfg).map_err(TransportError::InvalidRequest)?;
        // Detection initializes again to try another protocol. Ports open exclusively, so keep the
        // handle. The ATZ below resets the adapter.
        if self.port.is_some() {
            self.stop_passive_monitor()?;
        } else {
            self.port = Some(self.open_port()?);
        }
        self.protocol = cfg.protocol;
        self.headers = HeaderState::default();
        self.flow = FlowControl::default();
        self.cut_replies.clear();
        self.unused.clear();
        self.combined.clear();
        self.monitoring = false;
        self.line_buf.clear();
        self.unanswered = 0;
        self.protocol_found = false;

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
            if cmd == "ATZ" {
                self.version = resp.iter().rfind(|r| !r.eq_ignore_ascii_case(cmd)).cloned().unwrap_or_default();
            }
            self.echoes = resp.iter().any(|r| r.eq_ignore_ascii_case(cmd));
            if cmd != "ATZ" && !resp.iter().any(|r| r.eq_ignore_ascii_case("OK")) {
                return Err(refused(cmd, &resp));
            }
        }

        info!("ELM327 initialized ({protocol_cmd})");
        Ok(())
    }

    fn share_filter(&mut self, routes: &[(String, String)]) -> Result<(), TransportError> {
        // Listening replaces the filter, so do it first.
        for (tx, _) in routes {
            self.check_unused(address(tx)?)?;
        }
        let Some((filter, mask)) = shared_filter(routes) else {
            debug!("These modules need a separate filter each.");
            return Ok(());
        };
        for cmd in ["ATAR".to_owned(), format!("ATCF{filter}"), format!("ATCM{mask}")] {
            let reply = self.send_command(&cmd, Duration::ZERO)?;
            if !reply.iter().any(|r| r.eq_ignore_ascii_case("OK")) {
                // The next read sends ATCRA, which replaces the filter and the mask.
                log::warn!("The adapter does not support a shared filter. Each module uses its own filter.");
                return Ok(());
            }
        }
        self.headers.shared = routes.iter().filter_map(|(_, rx)| Address::parse(rx)).map(Address::can_id).collect();
        Ok(())
    }

    fn adapter(&self) -> String {
        let name = list_serial_ports().into_iter().find(|p| p.name == self.port_name).map(|p| p.description);
        let version = if self.version.is_empty() { "unknown version" } else { &self.version };
        format!("{} on {} at {} baud, {version}", name.as_deref().unwrap_or("Unknown device"), self.port_name, self.baud_rate)
    }

    fn read_uds(
        &mut self,
        tx_header: &str,
        rx_header: &str,
        service: &str,
        id: &str,
        expected_frames: u8,
    ) -> Result<Option<Vec<u8>>, TransportError> {
        // Only the fixed VIN request may use the functional broadcast address (11-bit or 29-bit).
        let is_vin_query = service == "09"
            && id == "02"
            && expected_frames == 0
            && (matches!((tx_header, rx_header), ("7DF" | "7E0", "7E8"))
                || matches!(
                    (tx_header, rx_header),
                    ("18DB33F1" | "18DA10F1", "18DAF110")
                ));
        if !is_vin_query {
            policy::read(tx_header, rx_header, service, id, expected_frames)
                .map_err(TransportError::InvalidRequest)?;
        }
        if self.monitoring {
            self.stop_passive_monitor()?;
        }
        let to = self.set_headers(tx_header, rx_header)?;
        let tx = tx_header.to_ascii_uppercase();
        let svc = service.trim().to_ascii_uppercase();
        let id_clean = id.trim().replace(' ', "").to_ascii_uppercase();
        let suffix = if expected_frames > 0 {
            format!("{expected_frames:X}")
        } else {
            String::new()
        };
        let cmd = format!("{svc}{id_clean}{suffix}");
        let request = format!("{tx} {cmd}");
        // A reply of one frame needs no flow control. Leave the setting for the module that uses it.
        let keep_flow = expected_frames == 1 && !self.headers.shared.is_empty() && !self.cut_replies.contains(&request);
        if !keep_flow {
            let physical = expected_frames != 1 && !to.is_broadcast();
            self.select_flow(physical.then_some(to))?;
        }
        let Some(lines) = self.request(&cmd)? else {
            return Ok(None);
        };
        // An error reply also proves that the module is at this address.
        let from = address(rx_header)?.can_id();
        if let Some(checked) = self.unused.get_mut(&to.id).filter(|_| lines.iter().any(|line| line.starts_with(&from))) {
            *checked = Instant::now();
        }
        if keep_flow && starts_long_reply(&lines, address(rx_header)?) {
            self.cut_replies.insert(request);
        }

        let svc_byte = u8::from_str_radix(&svc, 16)
            .map_err(|_| TransportError::InvalidRequest(format!("Bad service hex: {svc}")))?;
        let pos_sid = svc_byte.wrapping_add(0x40);
        let data = parse_isotp_uds_response(&lines, rx_header, &id_clean, pos_sid);
        self.protocol_found |= data.is_some();
        Ok(data)
    }

    fn read_combined(
        &mut self,
        tx: &str,
        reads: &[CombinedRead],
    ) -> Result<Vec<Option<Vec<u8>>>, TransportError> {
        policy::combined(tx, reads).map_err(TransportError::InvalidRequest)?;
        let missing = vec![None; reads.len()];
        if self.monitoring || !reads.iter().all(|r| self.headers.shared.contains(&r.rx)) {
            return Ok(missing);
        }
        // Two modules can have the same ID, such as the left and the right door.
        let mut unique: Vec<&str> = Vec::new();
        for r in reads {
            if !unique.contains(&r.id.as_str()) {
                unique.push(&r.id);
            }
        }
        let ids = unique.concat();
        let known = self.combined.entry(ids.clone()).or_default();
        if known.paused_until.is_some_and(|until| Instant::now() < until) {
            return Ok(missing);
        }
        let count = known.frames.map(|n| format!("{n:X}")).unwrap_or_default();
        self.set_headers(tx, "")?;
        // Several values of one module do not fit in one frame.
        let one_module = reads.len() > 1 && reads.iter().all(|r| r.rx == reads[0].rx);
        if let Some(long) = reads.iter().find(|r| one_module || r.expected_frames != 1) {
            self.select_flow(Some(address(&long.tx)?))?;
        }
        let lines = self.request(&format!("22{ids}{count}"))?.unwrap_or_default();
        let value = |r: &CombinedRead| parse_isotp_uds_response(&lines, &r.rx, &r.id, 0x62);
        let replies: Vec<_> = if one_module {
            let later: Vec<_> = reads[1..].iter().map(|r| r.id.as_str()).collect();
            let values = value(&reads[0]).and_then(|data| split_values(&data, &later));
            values.map_or(missing, |values| values.into_iter().map(Some).collect())
        } else {
            reads.iter().map(value).collect()
        };
        self.combined.entry(ids).or_default().update(
            replies.iter().all(Option::is_some), counted_frames(&lines), Instant::now());
        Ok(replies)
    }

    fn read_vin(&mut self) -> Result<Option<String>, TransportError> {
        let attempts: &[(&str, &str)] = match self.protocol.is_29bit() {
            Some(true) => &[("18DB33F1", "18DAF110"), ("18DA10F1", "18DAF110")],
            Some(false) => &[("7DF", "7E8"), ("7E0", "7E8")],
            None => &[
                ("7DF", "7E8"),
                ("7E0", "7E8"),
                ("18DB33F1", "18DAF110"),
                ("18DA10F1", "18DAF110"),
            ],
        };
        for &(tx, rx) in attempts {
            if let Some(bytes) = self.read_uds(tx, rx, "09", "02", 0)? {
                if let Some(vin) = parse_vin_payload(&bytes) {
                    return Ok(Some(vin));
                }
            }
        }
        Ok(None)
    }

    fn start_passive_monitor(
        &mut self,
        can_filter: &str,
        can_mask: &str,
    ) -> Result<(), TransportError> {
        policy::filters(can_filter, can_mask).map_err(TransportError::InvalidRequest)?;
        self.begin_monitor(can_filter, can_mask)?;
        info!("Started passive CAN monitor (ATMA)");
        Ok(())
    }

    fn read_passive_frame(&mut self) -> Result<Option<(String, Vec<u8>)>, TransportError> {
        let port = self.port.as_mut().ok_or(TransportError::NotConnected)?;
        let frame = read_monitor(port, &mut self.line_buf)?;
        if let Some((can_id, _)) = &frame {
            self.trace.frame(can_id);
        }
        Ok(frame)
    }

    fn stop_passive_monitor(&mut self) -> Result<(), TransportError> {
        if !self.monitoring {
            return Ok(());
        }
        if !self.line_buf.contains(&b'>') {
            let port = self.port.as_mut().ok_or(TransportError::NotConnected)?;
            port.write_all(b"\r")?;
            port.flush()?;
            drain_until_prompt(port, Duration::from_millis(380))?;
        }
        self.line_buf.clear();
        // Without this setting, requests have the wrong form. `monitoring` stays on after an error, so
        // the next read tries this again before it sends anything.
        let reply = self.send_command("ATCAF1", Duration::from_millis(50))?;
        if !reply.iter().any(|r| r.eq_ignore_ascii_case("OK")) {
            return Err(TransportError::Other("The adapter did not stop listening. Reconnect the adapter.".into()));
        }
        self.monitoring = false;
        Ok(())
    }

    fn close(&mut self) {
        if self.port.is_some() {
            if self.stop_passive_monitor().is_ok() {
                if let Err(e) = self.select_flow(None) {
                    log::warn!("Failed to reset flow control on close: {e}");
                }
                let _ = self.send_command("ATPC", Duration::from_millis(50));
            }
            self.port = None;
            info!("Closed serial port {}", self.port_name);
        }
    }
}

#[cfg(test)]
#[path = "elm327_addresses_test.rs"]
mod addresses_test;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn headers_split_29bit_priority_and_cache_changes() {
        let mut headers = HeaderState::default();
        let mut commands = Vec::new();
        for (tx, rx) in [
            ("18da10f1", "18daf110"),
            ("18DA28F1", "18DAF128"),
            ("14DA10F1", "18DAF110"),
            ("712", "77c"),
        ] {
            headers
                .select(address(tx).unwrap(), Some(address(rx).unwrap()), |cmd| {
                    commands.push(cmd.to_owned());
                    Ok(())
                })
                .unwrap();
        }
        assert_eq!(
            commands,
            [
                "ATCP18",
                "ATSHDA10F1",
                "ATCRA18DAF110",
                "ATSHDA28F1",
                "ATCRA18DAF128",
                "ATCP14",
                "ATSHDA10F1",
                "ATCRA18DAF110",
                "ATSH712",
                "ATCRA77C",
            ]
        );
    }

    #[test]
    fn one_filter_serves_all_modules_until_another_address_replaces_it() {
        let routes = |list: &[(&str, &str)]| -> Vec<(String, String)> {
            list.iter().map(|(tx, rx)| (tx.to_string(), rx.to_string())).collect()
        };
        let octavia = routes(&[("712", "77C"), ("7E0", "7e8"), ("713", "77D"), ("7E1", "7E9"), ("70E", "778")]);
        assert_eq!(shared_filter(&octavia), Some(("768".into(), "76A".into())));
        let doors = [octavia.clone(), routes(&[("74A", "7B4"), ("74B", "7B5")])].concat();
        assert_eq!(shared_filter(&doors), Some(("720".into(), "722".into())));
        // Too wide, 29-bit, mixed and empty sets keep a filter for each module.
        for list in [
            &[("712", "77C"), ("7E0", "7E8"), ("700", "703")][..],
            &[("18DA10F1", "18DAF110")],
            &[("712", "77C"), ("18DA10F1", "18DAF110")],
            &[],
        ] {
            assert_eq!(shared_filter(&routes(list)), None, "{list:?}");
        }

        let mut headers = HeaderState { shared: vec!["77C".into(), "7E8".into()], ..Default::default() };
        let mut commands = Vec::new();
        for (tx, rx) in [("712", "77C"), ("7E0", "7e8"), ("714", "77E"), ("712", "77C")] {
            headers.select(address(tx).unwrap(), Some(address(rx).unwrap()), |cmd| {
                commands.push(cmd.to_owned());
                Ok(())
            }).unwrap();
        }
        assert_eq!(commands, ["ATSH712", "ATSH7E0", "ATSH714", "ATCRA77E", "ATSH712", "ATCRA77C"]);
    }

    #[test]
    fn values_of_one_module_are_split_only_when_the_split_is_certain() {
        let lines = ["7781012621958301970", "7782100EEEEEE000019", "778224301000000AAAA"].map(String::from);
        let data = parse_isotp_uds_response(&lines, "778", "1958", 0x62).unwrap();
        assert_eq!(split_values(&data, &["1970", "1943"]).unwrap(),
            [vec![0x30], vec![0x00, 0xEE, 0xEE, 0xEE, 0x00, 0x00], vec![0x01, 0x00, 0x00, 0x00]]);
        // The last part is lost, or the first value contains the next ID.
        let part = parse_isotp_uds_response(&lines[..2], "778", "1958", 0x62).unwrap();
        assert_eq!(split_values(&part, &["1970", "1943"]), None);
        assert_eq!(split_values(&[0x30, 0x19, 0x70, 0x19, 0x70, 0x01], &["1970"]), None);
    }

    #[test]
    fn a_combined_request_learns_its_frames_and_pauses_when_the_car_stops_answering() {
        let lines: Vec<String> = ["77C06621812005401", "77D100F621810000014", "77D217FFF7FFFFFFF18", "7E8037F2278",
            "77D221200AAAAAAAAAA", "7E80462F44924"].map(String::from).to_vec();
        assert_eq!(counted_frames(&lines), 5);
        let value = |rx, id| parse_isotp_uds_response(&lines, rx, id, 0x62).unwrap();
        assert_eq!(value("77C", "1812"), [0x00, 0x54, 0x01]);
        assert_eq!(value("77D", "1810")[..3], [0x00, 0x00, 0x14]);
        assert_eq!(value("7E8", "F449"), [0x24]);

        let (mut state, now) = (Combined::default(), Instant::now());
        state.update(true, 5, now);
        for complete in [false, false, true] {
            state.update(complete, 5, now);
        }
        assert_eq!(state, Combined { frames: Some(5), misses: 0, paused_until: None });
        (0..3).for_each(|_| state.update(true, 4, now));
        assert_eq!(state, Combined::default(), "learn a wrong number again without a pause");
        (0..3).for_each(|_| state.update(false, 0, now));
        assert_eq!(state.paused_until, Some(now + COMBINED_PAUSE));
    }

    #[test]
    fn multi_frame_reads_do_not_leave_flow_control_on_another_module() {
        let mut flow = FlowControl::default();
        let mut commands = Vec::new();
        for header in [
            Some("712"),
            Some("713"),
            Some("713"),
            None,
            Some("18DA10F1"),
        ] {
            flow.select(header.map(|text| address(text).unwrap()), |cmd| {
                commands.push(cmd.to_owned());
                Ok(true)
            })
            .unwrap();
        }
        assert_eq!(
            commands,
            [
                "ATFCSD300000",
                "ATFCSH712",
                "ATFCSM1",
                "ATFCSH713",
                "ATFCSM0",
                "ATFCSH18DA10F1",
                "ATFCSM1"
            ]
        );
        assert!(flow.select(None, |_| Ok(false)).is_err());
        assert!(flow.enabled);
    }
    #[test]
    fn monitor_consumes_buffered_frames_before_reading_more_and_waits_for_prompt() {
        use std::io::Cursor;
        let mut port = Cursor::new(b"12301\r12302\rBUFFER FULL\r>".to_vec());
        let mut buf = Vec::new();
        assert_eq!(read_monitor(&mut port, &mut buf).unwrap().unwrap().1, [1]);
        let end = port.position();
        port.get_mut().extend_from_slice(b"12303\r");
        assert_eq!(read_monitor(&mut port, &mut buf).unwrap().unwrap().1, [2]);
        assert_eq!(port.position(), end);
        assert!(read_monitor(&mut port, &mut buf).unwrap().is_none());
        assert_eq!(&port.get_ref()[end as usize..end as usize + 5], b"ATMA\r");
        assert!(buf.is_empty());
        let mut late = Cursor::new(b"\r>".to_vec());
        buf.extend_from_slice(b"STOPPED\r");
        assert!(read_monitor(&mut late, &mut buf).unwrap().is_none());
        assert_eq!(late.into_inner(), b"\r>ATMA\r");
        assert!(drain_until_prompt(&mut std::io::empty(), Duration::ZERO).is_err());
    }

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
