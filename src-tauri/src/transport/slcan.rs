//! A USB CAN adapter with the `slcan` firmware, such as the CANable. It only carries CAN frames, so
//! this file does what an ELM327 does itself: long replies, flow control and filters.
//!
//! The firmware confirms no command and ignores settings while the channel is open.
use super::isotp::parse_isotp_uds_response;
use super::rules::{self, address, FreeAddresses, LISTEN};
use super::trace::Trace;
use super::{ObdTransport, TransportError};
use crate::vehicle::address::Address;
use crate::vehicle::policy;
use crate::vehicle::schema::{CanProtocol, CombinedRead, TransportConfig};
use log::info;
use serialport::SerialPort;
use std::time::{Duration, Instant};

/// The time for the next answer of the adapter itself, and for the next frame of a long reply.
const ANSWER: Duration = Duration::from_millis(150);
/// A closed channel sends its last frames in this time.
const QUIET: Duration = Duration::from_millis(30);
/// Closing the channel clears the three mailboxes of the chip, but not the queue of the firmware.
const MAILBOXES: u64 = 3;
/// Both command buffers (30 and 155 bytes) wrap to the start. Replace any unfinished command
/// with one that the firmware ignores.
const CLEAR_COMMAND: [u8; 157] = {
    let mut bytes = [b'x'; 157];
    bytes[156] = b'\r';
    bytes
};
/// A module can ask for more time. The whole request ends after the second value.
const PENDING: Duration = Duration::from_millis(1000);
const LONGEST: Duration = Duration::from_millis(2000);
/// Bound diagnostic traffic even with a fast adapter and many enabled signals.
const PAUSE: Duration = Duration::from_millis(6);

#[derive(Debug, Clone, PartialEq)]
struct Frame {
    id: u32,
    is_29bit: bool,
    data: Vec<u8>,
}

impl Frame {
    /// `t7E8803410D2800000000`: the kind, the CAN ID with 3 or 8 digits, the byte count and the data.
    fn parse(line: &str) -> Option<Self> {
        let is_29bit = match line.as_bytes().first()? {
            b't' => false,
            b'T' => true,
            _ => return None,
        };
        let data_at = if is_29bit { 10 } else { 5 };
        let id = Address::parse(line.get(1..data_at - 1)?)?;
        let length = line.get(data_at - 1..data_at)?.parse::<usize>().ok().filter(|n| *n <= 8)?;
        let data = hex::decode(line.get(data_at..)?).ok().filter(|data| data.len() == length)?;
        Some(Self { id: id.id, is_29bit, data })
    }

    fn is_from(&self, from: Address) -> bool {
        (self.id, self.is_29bit) == (from.id, from.is_29bit)
    }

    fn can_id(&self) -> String {
        Address { id: self.id, is_29bit: self.is_29bit, unit: None }.can_id()
    }
}

/// The CAN ID of any message: `t` data, `r` remote, `d` and `b` CAN FD. Capital letters
/// stand for 29 bits.
fn message_address(line: &str) -> Option<Address> {
    let line = line.trim_start_matches(|c: char| c.is_control() || c == ' ');
    let digits = match line.as_bytes().first()? {
        b't' | b'r' | b'd' | b'b' => 3,
        b'T' | b'R' | b'D' | b'B' => 8,
        _ => return None,
    };
    Address::parse(line.get(1..=digits)?)
}

/// The version text of an slcan adapter, such as `V1013` or the source of the firmware.
fn is_version(line: &str) -> bool {
    let lawicel = line.len() == 5 && line.starts_with('V') && line[1..].bytes().all(|b| b.is_ascii_hexdigit());
    let text = line.to_ascii_lowercase();
    lawicel || (text.contains("can") && !text.contains("error"))
}

/// Find out whether an slcan adapter is at this port. `None` for every other adapter.
pub(super) fn identify(port: &mut dyn SerialPort, canable: bool) -> Result<Option<String>, TransportError> {
    let mut lines = Lines::default();
    if canable {
        port.write_all(&CLEAR_COMMAND)?;
    }
    // The last app can have left the channel open. The firmware reads only the first letter, and an
    // ELM327 refuses this word. It could take a single `C` for a request to the car.
    if !close_channel(port, &mut lines, "CLOSE\r", ANSWER)? {
        return Ok(None);
    }
    ask_version(port, &mut lines, canable)
}

/// Send a command and give each line to `done` until it has what it needs. `false` if an ELM327
/// answers. It sends a prompt after each answer, and a late prompt would end its next command too
/// early, so wait until it is silent.
fn command(port: &mut dyn SerialPort, lines: &mut Lines, text: &str, wait: Duration, mut done: impl FnMut(&str) -> bool) -> Result<bool, TransportError> {
    lines.write(port, text)?;
    let (mut until, mut elm327) = (Instant::now() + wait, false);
    let latest = until + QUIET;
    while let Some(line) = lines.next(port, until)? {
        if line.contains('>') {
            until = (Instant::now() + QUIET).min(latest);
        }
        elm327 |= line.contains(['?', '>']);
        if (done(&line) && !elm327) || Instant::now() >= latest {
            break;
        }
    }
    Ok(!elm327)
}

/// Close the channel and read its last lines. `false` if this is an ELM327.
fn close_channel(port: &mut dyn SerialPort, lines: &mut Lines, text: &str, wait: Duration) -> Result<bool, TransportError> {
    // The first command can be lost, because it joins with the start of an unfinished one.
    for _ in 0..2 {
        if !command(port, lines, text, wait, |_| false)? {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Ask for the version. The channel must be closed: version 1 of the CANable firmware stops forever
/// if it gets this command while it sends a frame to the computer.
fn ask_version(port: &mut dyn SerialPort, lines: &mut Lines, known: bool) -> Result<Option<String>, TransportError> {
    lines.pending(port)?;
    // A cut-off frame can hide the address of the sender.
    if lines.incomplete() {
        lines.free.invalidate_permissions();
    }
    lines.buffer.clear();
    for _ in 0..2 {
        let mut version = None;
        // The channel is closed. A version such as b61aaa7 can look like a frame from 61A.
        let free = std::mem::take(&mut lines.free);
        let slcan = command(port, lines, "V\r", ANSWER, |line| {
            version = (known || is_version(line)).then(|| line.to_owned());
            version.is_some()
        });
        lines.free = free;
        if !slcan? {
            return Ok(None);
        }
        if version.is_some() {
            return Ok(version);
        }
    }
    Ok(None)
}

#[derive(Default)]
struct Lines {
    buffer: Vec<u8>,
    unfinished: bool,
    free: FreeAddresses,
}

impl Lines {
    fn write(&mut self, port: &mut dyn SerialPort, text: &str) -> Result<(), TransportError> {
        // After a partial write even the C at disconnect could finish a request.
        if self.unfinished {
            port.write_all(&CLEAR_COMMAND)?;
        }
        self.unfinished = true;
        port.write_all(text.as_bytes())?;
        port.flush()?;
        self.unfinished = false;
        Ok(())
    }

    fn incomplete(&self) -> bool {
        self.buffer.iter().any(|b| !b.is_ascii_control())
    }

    fn last_line(&self) -> usize {
        self.buffer.iter().rposition(|b| matches!(b, b'\r' | b'>')).map_or(0, |i| i + 1)
    }

    /// Check the whole packet, also the start of a message after a reply.
    fn read(&mut self, port: &mut dyn SerialPort, limit: usize) -> std::io::Result<usize> {
        let mut chunk = [0u8; 4096];
        let size = limit.min(chunk.len());
        let n = port.read(&mut chunk[..size])?;
        if n == 0 {
            return Err(std::io::ErrorKind::UnexpectedEof.into());
        }
        let start = self.last_line();
        self.buffer.extend_from_slice(&chunk[..n]);
        let lines = String::from_utf8_lossy(&self.buffer[start..]);
        for line in lines.split_inclusive(['\r', '>']) {
            if let Some(id) = message_address(line) {
                self.free.revoke(id, line.ends_with('\r'));
            }
        }
        Ok(n)
    }

    /// Take only the bytes already in the port. A busy bus may never go quiet.
    fn pending(&mut self, port: &mut dyn SerialPort) -> Result<(), TransportError> {
        let mut left = port.bytes_to_read()? as usize;
        while left > 0 {
            left -= self.read(port, left)?;
        }
        Ok(())
    }

    /// The next line before `until`. `None` if there was no line in this time.
    fn next(&mut self, port: &mut dyn SerialPort, until: Instant) -> Result<Option<String>, TransportError> {
        loop {
            if let Some(end) = self.buffer.iter().position(|b| matches!(b, b'\r' | b'>')) {
                let line: Vec<u8> = self.buffer.drain(..=end).collect();
                // Some firmware confirms a command with a line feed or reports an error with a bell.
                let line = String::from_utf8_lossy(&line);
                return Ok(Some(line.trim_matches(|c: char| c.is_control() || c == ' ').to_owned()));
            }
            if Instant::now() >= until {
                return Ok(None);
            }
            match self.read(port, usize::MAX) {
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(TransportError::Io(e)),
            }
        }
    }
}

struct Request<'a> {
    tx: &'a str,
    rx: &'a str,
    service: u8,
    id: &'a str,
}

/// One request that waits for its reply.
struct Waiting<'a> {
    request: &'a Request<'a>,
    /// The module that sends the reply. It also gets the flow control.
    module: Address,
    from: Address,
    /// The number of the request frame, then of its flow control.
    last_sent: u64,
    until: Instant,
    /// The frames of the reply, in the form that the reply parser and the log use.
    lines: Vec<String>,
    /// The bytes of a long reply that are still missing.
    missing: usize,
    done: bool,
}

enum Step {
    Ignore,
    Wait,
    Continue,
}

impl Waiting<'_> {
    /// Take one frame of the bus. `Continue` asks the module for the other frames of a long reply.
    fn take(&mut self, frame: &Frame, now: Instant) -> Step {
        let data = match (self.from.unit, frame.data.split_first()) {
            (Some(unit), Some((first, rest))) if *first == unit => rest,
            (None, _) => &frame.data[..],
            _ => return Step::Ignore,
        };
        if self.done || !frame.is_from(self.from) || data.len() < 2 {
            return Step::Ignore;
        }
        let id = hex::decode(self.request.id).unwrap_or_default();
        let answers = |message: &[u8]| {
            message.first() == Some(&self.request.service.wrapping_add(0x40)) && message[1..].starts_with(&id)
        };
        let (kind, mut step) = (data[0] >> 4, Step::Wait);
        // A late reply to an earlier request is not for this one.
        match kind {
            0 if data[1] == 0x7F && data.get(2) == Some(&self.request.service) => {
                if data.get(3) == Some(&0x78) {
                    self.until = now + PENDING;
                } else {
                    self.done = true;
                }
            }
            0 if answers(&data[1..]) => self.done = true,
            1 if self.missing == 0 && answers(&data[2..]) => {
                let total = usize::from(data[0] & 0x0F) << 8 | usize::from(data[1]);
                self.missing = total.saturating_sub(data.len() - 2);
                self.done = self.missing == 0;
                if !self.done {
                    step = Step::Continue;
                }
            }
            2 if self.missing > 0 => {
                self.missing = self.missing.saturating_sub(data.len() - 1);
                self.done = self.missing == 0;
            }
            _ => return Step::Ignore,
        }
        if kind != 0 {
            self.until = now + ANSWER;
        }
        self.lines.push(frame.can_id() + &hex::encode_upper(&frame.data));
        step
    }

    fn value(&self) -> Option<Vec<u8>> {
        // The parser also refuses a reply with a lost frame.
        (self.done && self.missing == 0)
            .then(|| parse_isotp_uds_response(&self.lines, self.request.rx, self.request.id, self.request.service.wrapping_add(0x40)))?
    }
}

/// The address of one module, for a request to all of them.
fn module(to: Address, from: Address) -> Address {
    match (to.is_broadcast(), to.is_29bit) {
        (true, false) => Address { id: from.id - 8, ..to },
        (true, true) => Address { id: 0x18DA_00F1 | (from.id & 0xFF) << 8, ..to },
        _ => to,
    }
}

fn channel_speed(protocol: CanProtocol) -> Option<u8> {
    match protocol {
        CanProtocol::Iso1576511bit500k | CanProtocol::Iso1576529bit500k => Some(6),
        CanProtocol::Iso1576511bit250k | CanProtocol::Iso1576529bit250k => Some(5),
        // A wrong speed disturbs the bus, so do not try one after the other.
        CanProtocol::Auto => None,
    }
}

pub struct SlcanTransport {
    port_name: String,
    port: Box<dyn SerialPort>,
    version: String,
    protocol: CanProtocol,
    lines: Lines,
    /// The time for the first frame of a reply.
    reply_time: Duration,
    /// The filter and mask of the passive monitor.
    monitor: Option<(Option<Address>, u32)>,
    last_request: Option<Instant>,
    sent: u64,
    confirmed: u64,
    trace: Trace,
}

impl SlcanTransport {
    pub(super) fn new(port_name: String, port: Box<dyn SerialPort>, version: String) -> Self {
        Self {
            port_name, port, version,
            protocol: CanProtocol::Iso1576511bit500k,
            lines: Lines::default(),
            reply_time: ANSWER,
            monitor: None,
            last_request: None,
            sent: 0,
            confirmed: 0,
            trace: Trace::default(),
        }
    }

    fn write(&mut self, text: &str) -> Result<(), TransportError> {
        self.lines.write(self.port.as_mut(), text)
    }

    /// Open the CAN channel again, also after a bus error that stopped it. The adapter must answer
    /// first, so it did not hang before this either.
    fn open_channel(&mut self, silent: bool) -> Result<(), TransportError> {
        let speed = channel_speed(self.protocol).ok_or_else(|| TransportError::Other(
            "This adapter needs a vehicle profile with a fixed protocol.".into(),
        ))?;
        close_channel(self.port.as_mut(), &mut self.lines, "C\r", QUIET)?;
        if ask_version(self.port.as_mut(), &mut self.lines, true)?.is_none() {
            return Err(TransportError::Other("The CAN adapter does not answer. Unplug it, then connect it again.".into()));
        }
        // The CANable firmware ignores the silent mode. Other firmware then does not even confirm
        // the messages of the car. Keep A1 because A0 drops a request that only lost arbitration.
        self.write(&format!("S{speed}\rM{}\rA1\rO\r", u8::from(silent)))?;
        self.confirmed = self.sent;
        Ok(())
    }

    /// Listen with the silent channel. The next request opens the channel for requests again, also
    /// if this fails.
    fn listen(&mut self, filter: Option<Address>, mask: u32) -> Result<(), TransportError> {
        self.monitor = Some((filter, mask));
        self.open_channel(true)
    }

    fn check_unused(&mut self, to: Address) -> Result<(), TransportError> {
        if !self.lines.free.needs_check(to, self.protocol)? {
            return Ok(());
        }
        self.listen(Some(to), u32::MAX)?;
        let until = Instant::now() + LISTEN;
        while !self.lines.free.is_used(to) && self.lines.next(self.port.as_mut(), until)?.is_some() {}
        // The last message can arrive in part before the time ends.
        close_channel(self.port.as_mut(), &mut self.lines, "C\r", QUIET)?;
        // Watch this address also while the channel opens again.
        let check = self.lines.free.checked(to, !self.lines.incomplete());
        if let Err(e) = self.stop_passive_monitor() {
            self.lines.free.revoke(to, false);
            return Err(e);
        }
        check?;
        self.lines.free.require_free(to)
    }

    /// Send a message that fits in one frame.
    fn send(&mut self, to: Address, message: &[u8], first: bool) -> Result<u64, TransportError> {
        let mut data: Vec<u8> = to.unit.into_iter().chain(message.iter().copied()).collect();
        data.resize(8, 0);
        if !first && !to.is_diagnostic() {
            self.lines.pending(self.port.as_mut())?;
        }
        self.lines.free.require_free(to)?;
        self.sent += 1;
        self.write(&format!("{}{}8{}\r", if to.is_29bit { 'T' } else { 't' }, to.can_id(), hex::encode_upper(data)))?;
        Ok(self.sent)
    }

    /// Send requests to different modules at the same time and collect the replies.
    fn exchange(&mut self, requests: &[Request]) -> Result<Vec<Option<Vec<u8>>>, TransportError> {
        if self.monitor.is_some() {
            self.stop_passive_monitor()?;
        }
        if self.sent - self.confirmed + requests.len() as u64 > MAILBOXES {
            self.open_channel(false)?;
        }
        let mut waiting = Vec::new();
        for request in requests {
            let (to, from) = (address(request.tx)?, address(request.rx)?);
            self.check_unused(to)?;
            waiting.push(Waiting {
                request, from, module: module(to, from), last_sent: 0, until: Instant::now(), lines: Vec::new(), missing: 0, done: false,
            });
        }
        if let Some(last) = self.last_request {
            std::thread::sleep(PAUSE.saturating_sub(last.elapsed()));
        }
        self.lines.pending(self.port.as_mut())?;
        // Keep a partial address until the next packet.
        self.lines.buffer.drain(..self.lines.last_line());
        let mut stale = self.lines.incomplete();
        let start = Instant::now();
        self.last_request = Some(start);
        for (i, entry) in waiting.iter_mut().enumerate() {
            let message = [vec![entry.request.service], hex::decode(entry.request.id).unwrap_or_default()].concat();
            entry.last_sent = self.send(address(entry.request.tx)?, &[vec![message.len() as u8], message].concat(), i == 0)?;
            entry.until = start + self.reply_time;
        }
        while let Some(until) = waiting.iter().filter(|w| !w.done).map(|w| w.until).max() {
            let Some(line) = self.lines.next(self.port.as_mut(), until.min(start + LONGEST))? else { break };
            // A message that started before the first request cannot be its reply.
            if std::mem::take(&mut stale) {
                continue;
            }
            let (Some(frame), now) = (Frame::parse(&line), Instant::now()) else { continue };
            for entry in &mut waiting {
                let step = entry.take(&frame, now);
                if let Step::Ignore = step {
                    continue;
                }
                // The adapter sends in order. Only this frame and earlier ones are sure to have left.
                self.confirmed = self.confirmed.max(entry.last_sent);
                if let Step::Continue = step {
                    entry.last_sent = self.send(entry.module, &[0x30, 0, 0], false)?;
                }
            }
            // A busy bus always has a next line, so check the time here as well.
            if now >= start + LONGEST || waiting.iter().all(|w| w.done || now >= w.until) {
                break;
            }
        }
        for entry in &waiting {
            if !entry.lines.is_empty() {
                self.lines.free.replied(address(entry.request.tx)?);
            }
            let name = format!("{:02X}{}", entry.request.service, entry.request.id.to_ascii_uppercase());
            self.trace.command(&name, Some(entry.request.tx), &entry.lines, start.elapsed());
        }
        Ok(waiting.iter().map(Waiting::value).collect())
    }
}

impl ObdTransport for SlcanTransport {
    fn supports_protocol(&self, protocol: CanProtocol) -> bool {
        channel_speed(protocol).is_some()
    }

    fn initialize(&mut self, cfg: &TransportConfig) -> Result<(), TransportError> {
        policy::transport(cfg).map_err(TransportError::InvalidRequest)?;
        self.protocol = cfg.protocol;
        self.lines.free.clear();
        self.monitor = None;
        // The setting has the unit of the ELM327, which is 4 ms.
        let units = u64::from_str_radix(&cfg.st_timeout_hex, 16).unwrap_or_default();
        self.reply_time = Duration::from_millis(units * 4).max(Duration::from_millis(100));
        // This is also the time limit for writing.
        self.port.set_timeout(Duration::from_millis(20))?;
        self.open_channel(false)?;
        info!("CAN adapter initialized");
        Ok(())
    }

    fn share_filter(&mut self, routes: &[(String, String)]) -> Result<(), TransportError> {
        routes.iter().try_for_each(|(tx, _)| self.check_unused(address(tx)?))
    }

    fn adapter(&self) -> String {
        // The firmware also sends the address of its source, which can be private. Logs are public.
        let public = |v: &&str| v.len() <= 40 && v.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b));
        let version = self.version.split_whitespace().next().filter(public).unwrap_or("unknown");
        format!("CAN adapter on {}, firmware {version}", self.port_name)
    }

    /// The app reads a long reply completely, so the number of frames has no effect here.
    fn read_uds(&mut self, tx: &str, rx: &str, service: &str, id: &str, expected_frames: u8) -> Result<Option<Vec<u8>>, TransportError> {
        rules::check_read(tx, rx, service, id, expected_frames)?;
        let service = u8::from_str_radix(service, 16)
            .map_err(|_| TransportError::InvalidRequest(format!("Bad service hex: {service}")))?;
        Ok(self.exchange(&[Request { tx, rx, service, id }])?.pop().flatten())
    }

    /// This adapter can ask each module at its own address at the same time, so `tx` is not necessary.
    fn read_combined(&mut self, tx: &str, reads: &[CombinedRead]) -> Result<Vec<Option<Vec<u8>>>, TransportError> {
        policy::combined(tx, reads).map_err(TransportError::InvalidRequest)?;
        // One module answers in sequence, so let the engine read each value just once.
        if reads.iter().all(|r| r.rx.eq_ignore_ascii_case(&reads[0].rx)) {
            return Ok(vec![None; reads.len()]);
        }
        let requests: Vec<_> = reads.iter().map(|r| Request { tx: &r.tx, rx: &r.rx, service: 0x22, id: &r.id }).collect();
        self.exchange(&requests)
    }

    fn read_vin(&mut self) -> Result<Option<String>, TransportError> {
        let protocol = self.protocol;
        rules::read_vin(self, protocol)
    }

    fn start_passive_monitor(&mut self, can_filter: &str, can_mask: &str) -> Result<(), TransportError> {
        policy::filters(can_filter, can_mask).map_err(TransportError::InvalidRequest)?;
        let mask = u32::from_str_radix(can_mask.trim(), 16).unwrap_or(u32::MAX);
        self.listen(Address::parse(can_filter.trim()), mask)
    }

    fn read_passive_frame(&mut self) -> Result<Option<(String, Vec<u8>)>, TransportError> {
        let Some((filter, mask)) = self.monitor else { return Err(TransportError::NotConnected) };
        let until = Instant::now() + Duration::from_millis(50);
        while let Some(line) = self.lines.next(self.port.as_mut(), until)? {
            let Some(frame) = Frame::parse(&line) else { continue };
            if filter.is_none_or(|f| f.is_29bit == frame.is_29bit && (f.id ^ frame.id) & mask == 0) {
                self.trace.frame(&frame.can_id());
                return Ok(Some((frame.can_id(), frame.data)));
            }
            if Instant::now() >= until {
                break;
            }
        }
        Ok(None)
    }

    fn stop_passive_monitor(&mut self) -> Result<(), TransportError> {
        if self.monitor.is_some() {
            self.open_channel(false)?;
            self.monitor = None;
        }
        Ok(())
    }

    /// The channel closes when the adapter is dropped, so that it also closes after an error.
    fn close(&mut self) {}
}

impl Drop for SlcanTransport {
    fn drop(&mut self) {
        // The adapter stays on the bus without this, also after the app closes the port.
        if let Err(e) = self.write("C\r") {
            log::warn!("Could not close the CAN channel. {e}");
        }
        info!("Closed serial port {}", self.port_name);
    }
}

#[cfg(test)]
#[path = "slcan_test.rs"]
mod tests;
