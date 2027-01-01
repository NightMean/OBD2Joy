//! Reads through an adapter that behaves as the ELM327 manual says, for the address types of
//! several car makers. It proves the commands and the decoding, not a real car.
use super::*;
use crate::transport::fake_port::{Device, Port, LONG, MODULES};
use crate::transport::rules::LISTEN_AGAIN;
use std::sync::{Arc, Mutex};

struct Car {
    /// CAN IDs that the car uses for its own messages.
    own: Vec<&'static str>,
    /// The start of a command that this adapter does not know.
    unknown: &'static str,
    commands: Vec<String>,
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

impl Device for Car {
    fn receive(&mut self, text: &str) -> String {
        self.command(text.trim())
    }
}

fn connect(own: &[&'static str], unknown: &'static str) -> (Elm327Transport, Arc<Mutex<Car>>) {
    let (port, car) = Port::open(Car {
        own: own.to_vec(), unknown, commands: vec![], monitoring: false,
        priority: "18".into(), header: String::new(), unit: None, tester: "F1".into(), filter: 0, mask: 0,
        flow: (String::new(), String::new(), false),
    });
    (Elm327Transport::new(String::new(), 115_200, 350, port), car)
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
fn a_29_bit_vin_request_needs_no_passive_monitor() {
    let (mut adapter, car) = connect(&[], "ATMA");
    adapter.protocol = CanProtocol::Iso1576529bit500k;
    let read = CombinedRead { tx: "18DB33F1".into(), rx: "18DAF110".into(), id: "1000".into(), expected_frames: 1 };
    assert!(matches!(adapter.read_combined("18DB33F1", &[read]), Err(TransportError::InvalidRequest(_))));
    assert_eq!(adapter.read_vin().unwrap(), None);
    let commands = &car.lock().unwrap().commands;
    assert!(commands.iter().any(|c| c == "ATSHDB33F1"));
    assert!(commands.iter().any(|c| c == "0902"));
    assert!(!commands.iter().any(|c| c == "ATMA"));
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
