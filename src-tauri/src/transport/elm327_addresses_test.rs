//! Reads through an adapter that behaves as the ELM327 manual says, for the address types of
//! several car makers. It proves the commands and the decoding, not a real car.
use super::*;
use std::collections::VecDeque;
use std::io::{Error, ErrorKind, Result as IoResult};
use std::sync::{Arc, Mutex};

const LONG: [u8; 20] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

/// The request and reply addresses of the modules in the car. Each has `1000` (short) and `2000` (long).
const MODULES: [(&str, &str); 9] = [
    ("7E0", "7E8"),
    ("712", "77C"),
    ("6F1:12", "612:F1"), // BMW
    ("6F1:30", "630:F1"),
    ("750:0F", "758:0F"), // Toyota
    ("61A", "483"),       // Smart and Mercedes
    ("24B", "64B"),       // General Motors
    ("18DA30F1", "18DAF130"),
    ("17FC0076", "17FE0076"), // VW Group
];

struct Car {
    /// CAN IDs that the car uses for its own messages.
    own: Vec<&'static str>,
    /// The start of a command that this adapter does not know.
    unknown: &'static str,
    commands: Vec<String>,
    output: VecDeque<u8>,
    monitoring: bool,
    priority: String,
    header: String,
    unit: Option<String>,
    tester: String,
    filter: u32,
    mask: u32,
    flow: (String, String, bool),
}

impl Car {
    fn accepts(&self, id: &str) -> bool {
        u32::from_str_radix(id, 16).unwrap() & self.mask == self.filter & self.mask
    }

    fn command(&mut self, command: &str) -> String {
        if std::mem::take(&mut self.monitoring) {
            return "STOPPED\r>".into();
        }
        self.commands.push(command.into());
        let number = |text: &str| u32::from_str_radix(text, 16).unwrap();
        let Some(setting) = command.strip_prefix("AT") else { return self.request(command) };
        if !self.unknown.is_empty() && command.starts_with(self.unknown) {
            return "?\r>".into();
        }
        match (setting.get(..2).unwrap(), setting) {
            ("CE", "CEA") => (self.unit, self.tester) = (None, "F1".into()),
            ("CE", _) if setting.starts_with("CEA") => self.unit = Some(setting[3..].into()),
            ("CE", _) => self.tester = setting[3..].into(),
            ("CP", _) => self.priority = setting[2..].into(),
            ("SH", _) => self.header = setting[2..].into(),
            ("CR", _) => (self.filter, self.mask) = (number(&setting[3..]), 0x1FFF_FFFF),
            ("CF", _) => self.filter = number(&setting[2..]),
            ("CM", _) => self.mask = number(&setting[2..]),
            ("FC", _) => match &setting[2..4] {
                "SH" => self.flow.0 = setting[4..].into(),
                "SD" => self.flow.1 = setting[4..].into(),
                _ => self.flow.2 = setting.ends_with('1'),
            },
            ("MA", _) => {
                self.monitoring = true;
                return self.own.iter().filter(|id| self.accepts(id)).map(|id| format!("{id}0102030405060708\r")).collect();
            }
            _ => {}
        }
        "OK\r>".into()
    }

    fn request(&self, command: &str) -> String {
        let header = if self.header.len() == 6 { format!("{}{}", self.priority, self.header) } else { self.header.clone() };
        assert!(!self.own.contains(&header.as_str()), "a request looks like a message of the car");
        let to = self.unit.as_ref().map_or(header.clone(), |unit| format!("{header}:{unit}"));
        let Some((_, from)) = MODULES.iter().find(|(tx, _)| *tx == to) else { return "NO DATA\r>".into() };
        let (id, tester) = from.split_once(':').unwrap_or((from, ""));
        if !self.accepts(id) || (self.unit.is_some() && tester != self.tester) {
            return "NO DATA\r>".into();
        }
        let did = &command[2..6];
        let data = if did == "1000" { vec![0x2A] } else { LONG.to_vec() };
        let message = [vec![0x62], hex::decode(did).unwrap(), data].concat();
        let room = if tester.is_empty() { 7 } else { 6 };
        let mut frames = if message.len() <= room {
            vec![[vec![message.len() as u8], message].concat()]
        } else {
            let (first, rest) = message.split_at(room - 1);
            let mut frames = vec![[vec![0x10, message.len() as u8], first.to_vec()].concat()];
            // Without the correct flow control, the module does not send the other frames.
            let clear = (header, format!("{}300000", self.unit.clone().unwrap_or_default()), true);
            if self.flow == clear {
                frames.extend(rest.chunks(room).enumerate().map(|(i, part)| [vec![0x21 + i as u8], part.to_vec()].concat()));
            }
            frames
        };
        if let Some(count) = command.get(6..7) {
            frames.truncate(usize::from_str_radix(count, 16).unwrap());
        }
        frames.iter().map(|frame| format!("{id}{tester}{}\r", hex::encode_upper(frame))).collect::<String>() + ">"
    }
}

#[derive(Clone)]
struct Port(Arc<Mutex<Car>>);

impl Read for Port {
    fn read(&mut self, buf: &mut [u8]) -> IoResult<usize> {
        let output = &mut self.0.lock().unwrap().output;
        if output.is_empty() {
            thread::sleep(Duration::from_millis(1));
            return Err(Error::from(ErrorKind::TimedOut));
        }
        output.read(buf)
    }
}

impl Write for Port {
    fn write(&mut self, buf: &[u8]) -> IoResult<usize> {
        let mut car = self.0.lock().unwrap();
        let reply = car.command(std::str::from_utf8(buf).unwrap().trim());
        car.output.extend(reply.bytes());
        Ok(buf.len())
    }
    fn flush(&mut self) -> IoResult<()> { Ok(()) }
}

/// The adapter code only clears, reads and writes. The other functions have no effect.
impl SerialPort for Port {
    fn clear(&self, _: serialport::ClearBuffer) -> serialport::Result<()> { self.0.lock().unwrap().output.clear(); Ok(()) }
    fn name(&self) -> Option<String> { None }
    fn baud_rate(&self) -> serialport::Result<u32> { Ok(115_200) }
    fn data_bits(&self) -> serialport::Result<serialport::DataBits> { Ok(serialport::DataBits::Eight) }
    fn flow_control(&self) -> serialport::Result<serialport::FlowControl> { Ok(serialport::FlowControl::None) }
    fn parity(&self) -> serialport::Result<serialport::Parity> { Ok(serialport::Parity::None) }
    fn stop_bits(&self) -> serialport::Result<serialport::StopBits> { Ok(serialport::StopBits::One) }
    fn timeout(&self) -> Duration { Duration::ZERO }
    fn set_baud_rate(&mut self, _: u32) -> serialport::Result<()> { Ok(()) }
    fn set_data_bits(&mut self, _: serialport::DataBits) -> serialport::Result<()> { Ok(()) }
    fn set_flow_control(&mut self, _: serialport::FlowControl) -> serialport::Result<()> { Ok(()) }
    fn set_parity(&mut self, _: serialport::Parity) -> serialport::Result<()> { Ok(()) }
    fn set_stop_bits(&mut self, _: serialport::StopBits) -> serialport::Result<()> { Ok(()) }
    fn set_timeout(&mut self, _: Duration) -> serialport::Result<()> { Ok(()) }
    fn write_request_to_send(&mut self, _: bool) -> serialport::Result<()> { Ok(()) }
    fn write_data_terminal_ready(&mut self, _: bool) -> serialport::Result<()> { Ok(()) }
    fn read_clear_to_send(&mut self) -> serialport::Result<bool> { Ok(true) }
    fn read_data_set_ready(&mut self) -> serialport::Result<bool> { Ok(true) }
    fn read_ring_indicator(&mut self) -> serialport::Result<bool> { Ok(false) }
    fn read_carrier_detect(&mut self) -> serialport::Result<bool> { Ok(true) }
    fn bytes_to_read(&self) -> serialport::Result<u32> { Ok(0) }
    fn bytes_to_write(&self) -> serialport::Result<u32> { Ok(0) }
    fn try_clone(&self) -> serialport::Result<Box<dyn SerialPort>> { Ok(Box::new(self.clone())) }
    fn set_break(&self) -> serialport::Result<()> { Ok(()) }
    fn clear_break(&self) -> serialport::Result<()> { Ok(()) }
}

fn connect(own: &[&'static str], unknown: &'static str) -> (Elm327Transport, Arc<Mutex<Car>>) {
    let car = Arc::new(Mutex::new(Car {
        own: own.to_vec(), unknown, commands: vec![], output: VecDeque::new(), monitoring: false,
        priority: "18".into(), header: String::new(), unit: None, tester: "F1".into(), filter: 0, mask: 0,
        flow: (String::new(), String::new(), false),
    }));
    let mut adapter = Elm327Transport::new(String::new(), 115_200, 350);
    adapter.port = Some(Box::new(Port(car.clone())));
    (adapter, car)
}

#[test]
fn reads_short_and_long_values_at_the_addresses_of_every_maker() {
    for shared in [false, true] {
        let (mut adapter, _) = connect(&["0C6", "3A0"], "");
        if shared {
            let routes: Vec<_> = MODULES[..7].iter().map(|(tx, rx)| (tx.to_string(), rx.to_string())).collect();
            adapter.share_filter(&routes).unwrap();
        }
        // The second round changes from each kind of address to each other kind again.
        for step in [1, 2, 4] {
            for i in 0..MODULES.len() {
                let (tx, rx) = MODULES[i * step % MODULES.len()];
                let mut read = |did, frames| adapter.read_uds(tx, rx, "22", did, frames).unwrap();
                assert_eq!(read("1000", 1).as_deref(), Some(&[0x2A][..]), "{tx} short");
                assert_eq!(read("2000", 0).as_deref(), Some(&LONG[..]), "{tx} long");
                let first = read("2000", 1).expect(tx);
                assert!(first.len() >= 2 && LONG.starts_with(&first), "{tx} first frame");
            }
        }
    }
}

#[test]
fn never_sends_to_an_address_that_the_car_uses() {
    let (mut adapter, car) = connect(&["0C6", "24B", "6F1"], "");
    for (tx, rx) in [("24B", "64B"), ("6F1:12", "612:F1"), ("24B", "64B")] {
        assert!(matches!(adapter.read_uds(tx, rx, "22", "1000", 1), Err(TransportError::Address(_))), "{tx}");
        let routes = [("7E0".to_owned(), "7E8".to_owned()), (tx.to_owned(), rx.to_owned())];
        assert!(matches!(adapter.share_filter(&routes), Err(TransportError::Address(_))), "{tx}");
    }
    assert!(!car.lock().unwrap().commands.iter().any(|c| c.starts_with("22")));
    // Other addresses still work, and the normal ones need no delay for listening.
    assert!(adapter.read_uds("61A", "483", "22", "1000", 1).unwrap().is_some());
    car.lock().unwrap().commands.clear();
    assert!(adapter.read_uds("7E0", "7E8", "22", "1000", 1).unwrap().is_some());
    assert!(adapter.read_uds("61A", "483", "22", "1000", 1).unwrap().is_some());
    assert!(!car.lock().unwrap().commands.contains(&"ATMA".to_owned()));
}

#[test]
fn an_adapter_without_module_numbers_still_reads_other_modules() {
    let (mut adapter, _) = connect(&[], "ATCEA");
    assert!(matches!(adapter.read_uds("6F1:12", "612:F1", "22", "1000", 1), Err(TransportError::Address(_))));
    assert_eq!(adapter.read_uds("712", "77C", "22", "2000", 0).unwrap().as_deref(), Some(&LONG[..]));
}

#[test]
fn silence_counts_only_if_the_adapter_listened_and_the_car_is_awake() {
    for unknown in ["ATMA", "ATCF", "ATCM", "ATCAF0"] {
        let (mut adapter, car) = connect(&["24B"], unknown);
        assert!(matches!(adapter.read_uds("24B", "64B", "22", "1000", 1), Err(TransportError::Address(_))), "{unknown}");
        assert!(!car.lock().unwrap().commands.iter().any(|c| c.starts_with("22")), "{unknown}");
        assert!(adapter.read_uds("7E0", "7E8", "22", "1000", 1).unwrap().is_some(), "{unknown}");
    }
    // The adapter does not return to normal requests, so nothing is sent, also not to other modules.
    let (mut adapter, car) = connect(&[], "ATCAF1");
    for (tx, rx) in [("24B", "64B"), ("7E0", "7E8")] {
        assert!(matches!(adapter.read_uds(tx, rx, "22", "1000", 1), Err(TransportError::Other(_))), "{tx}");
    }
    assert!(!car.lock().unwrap().commands.iter().any(|c| c.starts_with("22")));
    car.lock().unwrap().unknown = "";
    assert!(adapter.read_uds("7E0", "7E8", "22", "1000", 1).unwrap().is_some());

    let (mut adapter, _) = connect(&[], "");
    adapter.protocol = CanProtocol::Auto;
    assert!(matches!(adapter.read_uds("24B", "64B", "22", "1000", 1), Err(TransportError::Address(_))));

    // No module is at 300. The car wakes up later and then sends this address itself.
    let (mut adapter, car) = connect(&[], "");
    assert_eq!(adapter.read_uds("300", "308", "22", "1000", 1).unwrap(), None);
    thread::sleep(LISTEN_AGAIN);
    car.lock().unwrap().own.push("300");
    assert!(matches!(adapter.read_uds("300", "308", "22", "1000", 1), Err(TransportError::Address(_))));

    // A module that replies needs no second check, so the readings do not stop during a game.
    let (mut adapter, car) = connect(&[], "");
    for _ in 0..3 {
        assert!(adapter.read_uds("24B", "64B", "22", "1000", 1).unwrap().is_some());
        thread::sleep(LISTEN_AGAIN * 2 / 3);
    }
    assert_eq!(car.lock().unwrap().commands.iter().filter(|c| *c == "ATMA").count(), 1);
}
