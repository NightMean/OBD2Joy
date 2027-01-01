//! Reads through an adapter that behaves as the source of the CANable firmware says. It proves the
//! commands and the decoding, not a real car.
use super::*;
use crate::transport::fake_port::{Device, Port, LONG, MODULES};
use crate::transport::rules::LISTEN_AGAIN;
use std::sync::{Arc, Mutex};

const VIN: &str = "TESTVIN0000000000";
const VERSION: &str = "b158aa7 github.com/normaldotcom/canable-fw.git\r";

#[derive(Default)]
struct Car {
    /// Messages that the car sends all the time.
    own: Vec<&'static str>,
    /// What a module sends before its reply.
    before: Vec<&'static str>,
    /// Messages of the car that follow the first frame of the reply.
    after: String,
    /// Leave out one frame of a long reply.
    lost: Option<usize>,
    speed: char,
    open: bool,
    silent: bool,
    version: Option<&'static str>,
    mtu: Option<usize>,
    partial_write: bool,
    /// The start of a command that the last app did not finish.
    typed: String,
    /// The car sends nothing before this time.
    quiet_until: Option<Instant>,
    /// The two parts of a message that is not complete before the channel closes.
    cut: (&'static str, &'static str),
    /// The firmware stopped and does not answer again.
    stopped: bool,
    /// The channel stopped after bus errors.
    bus_off: bool,
    /// An asleep car does not acknowledge the requests.
    asleep: bool,
    sleep_after_first_frame: bool,
    mailboxes: Vec<String>,
    queue: Vec<String>,
    requests: Vec<String>,
    /// The other frames of a long reply, for the module that waits for the flow control.
    waiting: Vec<(String, Vec<String>)>,
    /// A reply that the module sends later, because it needs more time.
    later: Option<(Instant, String)>,
}

impl Car {
    fn frame(from: &str, data: &[u8]) -> String {
        let (id, tester) = from.split_once(':').unwrap_or((from, ""));
        let data = format!("{tester}{}", hex::encode_upper(data));
        format!("{}{id}{}{data}\r", if id.len() == 8 { 'T' } else { 't' }, data.len() / 2)
    }

    fn command(&mut self, command: &str) -> String {
        match command.split_at(1) {
            ("V", _) if self.open => self.stopped = true,
            ("V", _) => return self.version.unwrap_or(VERSION).into(),
            ("C", _) => {
                (self.open, self.bus_off) = (false, false);
                // In version 1 the queue survives the reset of the chip.
                self.mailboxes.clear();
                if self.cut.0.is_empty() {
                    return std::mem::take(&mut self.cut.1).into();
                }
            }
            ("O", _) => {
                self.open = true;
                if self.silent {
                    self.wake();
                }
            }
            ("S", speed) if !self.open => self.speed = speed.chars().next().unwrap(),
            ("M", mode) if !self.open => self.silent = mode == "1",
            ("A", "1") if !self.open => {}
            ("t" | "T", _) if self.open && self.asleep => {
                if self.mailboxes.len() < 3 {
                    self.mailboxes.push(command.into());
                } else {
                    self.queue.push(command.into());
                }
            }
            ("t" | "T", _) if self.open && !self.bus_off => return self.request(command),
            ("t" | "T", _) => {}
            ("x", _) => {} // unknown command
            _ => panic!("the firmware ignores {command}"),
        }
        String::new()
    }

    fn wake(&mut self) {
        self.asleep = false;
        self.mailboxes.append(&mut self.queue);
        for line in std::mem::take(&mut self.mailboxes) {
            self.request(&line);
        }
    }

    fn request(&mut self, line: &str) -> String {
        let (id, data) = line[1..].split_at(if line.starts_with('T') { 8 } else { 3 });
        if data.starts_with('1') {
            self.requests.push(format!("{id} {}", &data[1..3]));
            return String::new();
        }
        assert!(!self.own.iter().any(|own| own[1..].starts_with(id)), "a request looks like a message of the car");
        // All modules listen to these addresses, but only the engine replies here.
        let id = match id { "7DF" if data.starts_with("80209") => "7E0", "18DB33F1" => "18DA10F1", id => id };
        let data = hex::decode(data.strip_prefix('8').unwrap()).unwrap();
        assert_eq!(data.len(), 8);
        let Some((to, from, data)) = MODULES.iter().chain(&[("18DA10F1", "18DAF110")]).find_map(|(tx, rx)| match tx.split_once(':') {
            Some((tx, unit)) if tx == id && hex::decode(unit).unwrap()[0] == data[0] => Some((format!("{tx}:{unit}"), rx, &data[1..])),
            None if *tx == id => Some((id.to_owned(), rx, &data[..])),
            _ => None,
        }) else { return String::new() };
        if data[..3] == [0x30, 0, 0] {
            let at = self.waiting.iter().position(|(module, _)| *module == to).expect("no long reply waits for this");
            return self.waiting.remove(at).1.concat();
        }
        self.requests.push(format!("{to} {}", hex::encode_upper(&data[1..=usize::from(data[0])])));
        // A module with an open long reply does not take a new request.
        assert!(!self.waiting.iter().any(|(module, _)| *module == to), "{to} still waits for the flow control");
        let message = match data[1..4] {
            [0x22, 0x10, _] => vec![0x62, 0x10, data[3], 0x2A],
            [0x22, 0x20, _] => [vec![0x62, 0x20, data[3]], LONG.to_vec()].concat(),
            [0x09, 0x02, _] => [b"\x49\x02\x01", VIN.as_bytes()].concat(),
            _ => return String::new(),
        };
        let room = if from.contains(':') { 6 } else { 7 };
        let before: String = self.before.iter().map(|data| Self::frame(from, &hex::decode(data).unwrap())).collect();
        let reply = if message.len() <= room {
            Self::frame(from, &[vec![message.len() as u8], message].concat())
        } else {
            let (first, rest) = message.split_at(room - 1);
            let mut others: Vec<_> = rest.chunks(room).enumerate()
                .map(|(i, part)| Self::frame(from, &[vec![0x21 + i as u8], part.to_vec()].concat())).collect();
            if let Some(lost) = self.lost {
                others.remove(lost);
            }
            self.waiting.push((to, others));
            self.asleep = self.sleep_after_first_frame;
            Self::frame(from, &[vec![0x10, message.len() as u8], first.to_vec()].concat())
        };
        if self.before.contains(&"037F2278") {
            self.later = Some((Instant::now() + Duration::from_millis(500), reply));
            return before;
        }
        before + &reply + &self.after
    }
}

impl Device for Car {
    fn write_len(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        match buf {
            // The C of the close command could replace the last hex digit.
            [b't', ..] if self.partial_write => Ok(buf.len() - 2),
            b"0\r" if self.partial_write => {
                self.partial_write = false;
                Err(std::io::ErrorKind::TimedOut.into())
            }
            _ => Ok(buf.len()),
        }
    }

    fn receive(&mut self, text: &str) -> String {
        let mut answer = String::new();
        for c in text.chars() {
            if c == '\r' {
                let command = std::mem::take(&mut self.typed);
                if !self.stopped {
                    answer += &self.command(&command);
                }
            } else {
                if self.typed.len() >= self.mtu.unwrap_or(30) {
                    self.typed.clear();
                }
                self.typed.push(c);
            }
        }
        answer
    }

    fn idle(&mut self) -> String {
        let quiet = self.quiet_until.is_some_and(|until| Instant::now() < until);
        if !self.open || self.stopped || self.bus_off || quiet {
            return String::new();
        }
        if !self.cut.0.is_empty() {
            return std::mem::take(&mut self.cut.0).into();
        }
        let own: String = self.own.iter().map(|own| format!("{own}\r")).collect();
        own + &self.later.take_if(|(at, _)| Instant::now() >= *at).map(|(_, reply)| reply).unwrap_or_default()
    }
}

fn connect_as(car: Car, protocol: CanProtocol) -> (SlcanTransport, Arc<Mutex<Car>>) {
    let (mut port, car) = Port::open(car);
    let version = identify(port.as_mut(), true).unwrap().expect("the adapter was not found");
    let mut adapter = SlcanTransport::new("COM1".into(), port, version);
    adapter.initialize(&TransportConfig { protocol, ..Default::default() }).unwrap();
    (adapter, car)
}

fn connect(car: Car) -> (SlcanTransport, Arc<Mutex<Car>>) {
    connect_as(car, CanProtocol::Iso1576511bit500k)
}

/// A short reply of another module, a long one and a message without data.
fn busy() -> Vec<&'static str> {
    vec!["t0C6811223344556677FF", "T1ABCDEF020102", "t3A00"]
}

#[test]
fn reads_short_and_long_values_at_the_addresses_of_every_maker() {
    // The last app did not close the channel.
    let (mut adapter, car) = connect(Car { own: busy(), open: true, ..Default::default() });
    for step in [1, 2, 4] {
        for i in 0..MODULES.len() {
            let (tx, rx) = MODULES[i * step % MODULES.len()];
            let mut read = |did, frames| adapter.read_uds(tx, rx, "22", did, frames).unwrap();
            assert_eq!(read("1000", 1).as_deref(), Some(&[0x2A][..]), "{tx} short");
            assert_eq!(read("2000", 0).as_deref(), Some(&LONG[..]), "{tx} long");
            // A module that waits for the flow control would ignore the next request.
            assert_eq!(read("2000", 1).as_deref(), Some(&LONG[..]), "{tx} only the first frame is necessary");
        }
    }
    assert_eq!(car.lock().unwrap().speed, '6');
    assert_eq!(connect_as(Car::default(), CanProtocol::Iso1576529bit250k).1.lock().unwrap().speed, '5');
}

#[test]
fn takes_only_the_complete_reply_to_its_own_request() {
    let read = |before: &[&'static str], lost, did| {
        let (mut adapter, _) = connect(Car { own: busy(), before: before.to_vec(), lost, ..Default::default() });
        adapter.read_uds("712", "77C", "22", did, 1).unwrap()
    };
    // Late replies to earlier requests, and a module that needs more time.
    for before in ["0462100107", "037F2178", "2101020304", "10146210010102", "037F2278"] {
        assert_eq!(read(&[before], None, "1000").as_deref(), Some(&[0x2A][..]), "{before} short");
        assert_eq!(read(&[before], None, "2000").as_deref(), Some(&LONG[..]), "{before} long");
    }
    assert_eq!(read(&["037F2231"], None, "1000"), None, "the module refused");
    for lost in 0..3 {
        assert_eq!(read(&[], Some(lost), "2000"), None, "frame {lost} is lost");
    }
}

#[test]
fn detection_prefers_a_fixed_protocol_even_when_auto_scores_higher() {
    use crate::vehicle::detector::detect_vehicle;
    use crate::vehicle::loader::{ProfileLayer, ProfileRepository};
    use crate::vehicle::schema::{EcuFingerprint, SignalSource};
    use std::path::Path;

    let mut repo = ProfileRepository::new();
    let profiles = Path::new(env!("CARGO_MANIFEST_DIR")).join("../profiles");
    repo.load_dir(&profiles, ProfileLayer::Bundled).unwrap();
    let mut fixed = repo.resolve("vag/skoda_octavia_mk3").unwrap();
    // Use the part number and pedal reading of the emulated car.
    let p = &mut fixed.profile;
    p.signals.retain(|name, _| name == "accelerator");
    let SignalSource::Uds { id, .. } = &mut p.signals.get_mut("accelerator").unwrap().source else { unreachable!() };
    *id = "1000".into();
    p.identification = Default::default();
    let part = EcuFingerprint {
        tx: "712".into(), rx: "77C".into(), did: "10FF".into(), prefix: "*".into(), label: None,
    };
    p.identification.ecu_fingerprints.push(part.clone());
    // Two profiles can take both places in the live test and all twelve identification reads.
    let mut auto = fixed.clone();
    auto.profile.transport.as_mut().unwrap().protocol = CanProtocol::Auto;
    auto.profile.identification.vin_regex = vec!["^TES".into()];
    auto.profile.identification.ecu_fingerprints = (0..12)
        .map(|i| EcuFingerprint { did: format!("10{i:02X}"), ..part.clone() }).collect();
    let mut second = auto.clone();
    auto.profile.id = "local/one".into();
    second.profile.id = "local/two".into();

    let (mut adapter, _) = connect(Car::default());
    let report = detect_vehicle(&mut adapter, &[auto, second, fixed]).unwrap();
    assert_eq!(report.recommended_profile_id.as_deref(), Some("vag/skoda_octavia_mk3"));
    assert_eq!(report.matches[1].profile_id, "local/one");
    assert!(report.ecu_part_numbers.contains_key("712:10FF"));
}

#[test]
fn reads_the_vin_with_the_request_to_all_modules() {
    for protocol in [CanProtocol::Iso1576511bit500k, CanProtocol::Iso1576529bit500k] {
        let (mut adapter, car) = connect_as(Car { own: busy(), ..Default::default() }, protocol);
        assert_eq!(adapter.read_vin().unwrap().as_deref(), Some(VIN));
        assert_eq!(car.lock().unwrap().requests.len(), 1);
    }
}

#[test]
fn a_combined_read_asks_all_modules_at_the_same_time() {
    let read = |tx: &str, rx: &str, id: &str, expected_frames| CombinedRead {
        tx: tx.into(), rx: rx.into(), id: id.into(), expected_frames,
    };
    let (mut adapter, car) = connect(Car { own: busy(), ..Default::default() });
    let values = adapter.read_combined("700", &[read("712", "77C", "1000", 1), read("7E0", "7E8", "2000", 0), read("713", "77D", "1000", 1)]).unwrap();
    assert_eq!(values, [Some(vec![0x2A]), Some(LONG.to_vec()), None]);
    let same = [read("712", "77C", "1000", 1), read("712", "77c", "2000", 1)];
    for count in 1..=same.len() {
        assert_eq!(adapter.read_combined("712", &same[..count]).unwrap(), vec![None; count]);
    }
    assert_eq!(car.lock().unwrap().requests, ["712 221000", "7E0 222000"]);
}

#[test]
fn never_sends_to_an_address_that_the_car_uses() {
    // The car uses the second address just once, while the app checks the first.
    let (mut adapter, car) = connect(Car { cut: ("t61A20102\r", ""), ..Default::default() });
    let routes = [("24B".into(), "64B".into()), ("61A".into(), "483".into())];
    assert!(matches!(adapter.share_filter(&routes), Err(TransportError::Address(_))));
    assert!(matches!(adapter.read_uds("61A", "483", "22", "1000", 1), Err(TransportError::Address(_))));
    assert!(car.lock().unwrap().requests.is_empty());

    let (mut adapter, car) = connect(Car { own: vec!["t24B20102", "t6F120102"], ..Default::default() });
    for (tx, rx) in [("24B", "64B"), ("6F1:12", "612:F1"), ("24B", "64B")] {
        assert!(matches!(adapter.read_uds(tx, rx, "22", "1000", 1), Err(TransportError::Address(_))), "{tx}");
        assert!(matches!(adapter.share_filter(&[(tx.into(), rx.into())]), Err(TransportError::Address(_))), "{tx}");
    }
    assert!(car.lock().unwrap().requests.is_empty());
    car.lock().unwrap().version = Some("b61aaa7\r"); // The version can look like a CAN FD frame from 61A.
    assert!(adapter.read_uds("61A", "483", "22", "1000", 1).unwrap().is_some());

    // The car starts to use a free address while the app waits for another module.
    for own in ["t24b20102", "r24b0"] {
        let (mut adapter, car) = connect(Car::default());
        adapter.read_uds("24B", "64B", "22", "1000", 1).unwrap();
        car.lock().unwrap().own.push(own);
        assert_eq!(adapter.read_uds("712", "77C", "22", "3000", 1).unwrap(), None);
        assert!(matches!(adapter.read_uds("24B", "64B", "22", "1000", 1), Err(TransportError::Address(_))), "{own}");
    }

    // The first frame of the reply and the message of the car are in the same packet.
    let (mut adapter, car) = connect(Car { after: "t24B20102\r".into(), ..Default::default() });
    assert!(matches!(adapter.read_uds("24B", "64B", "22", "2000", 0), Err(TransportError::Address(_))));
    assert_eq!(car.lock().unwrap().waiting.len(), 1, "the module still waits for flow control");

    // The short reply and eight other messages fill one USB packet. The next one waits in the port.
    let (mut adapter, car) = connect(Car { after: "t3A00\r".repeat(8) + "t24B20102\r", ..Default::default() });
    assert!(adapter.read_uds("24B", "64B", "22", "1000", 1).unwrap().is_some());
    assert!(matches!(adapter.read_uds("24B", "64B", "22", "1000", 1), Err(TransportError::Address(_))));
    // The car sent this message only once. Silence does not make the address free again.
    car.lock().unwrap().after.clear();
    assert!(matches!(adapter.read_uds("24B", "64B", "22", "1000", 1), Err(TransportError::Address(_))));
    assert_eq!(car.lock().unwrap().requests.len(), 1);

    // The time to listen ends in the middle of the only message.
    for end in ["0102\r", ""] {
        let (mut adapter, car) = connect(Car::default());
        car.lock().unwrap().cut = ("t24B2", end);
        assert!(matches!(adapter.read_uds("24B", "64B", "22", "1000", 1), Err(TransportError::Address(_))), "{end:?}");
        assert!(car.lock().unwrap().requests.is_empty());
    }

    // Remote frames and CAN FD frames use the address too.
    for own in ["r24B0", "d24B20102", "b24B20102", "t24b20102"] {
        let (mut adapter, _) = connect(Car { own: vec![own], ..Default::default() });
        assert!(matches!(adapter.read_uds("24B", "64B", "22", "1000", 1), Err(TransportError::Address(_))), "{own}");
    }

    // A line feed and a bell from the adapter are not a message of the car.
    let (mut adapter, car) = connect(Car::default());
    car.lock().unwrap().cut = ("\n\x07", "");
    assert_eq!(adapter.read_uds("300", "308", "22", "1000", 1).unwrap(), None);
    // No module is at 300. The car wakes up later and then sends this address itself.
    std::thread::sleep(LISTEN_AGAIN);
    car.lock().unwrap().own.push("t30020102");
    assert!(matches!(adapter.read_uds("300", "308", "22", "1000", 1), Err(TransportError::Address(_))));

    // An adapter that stopped is silent too.
    let (mut adapter, car) = connect(Car { own: vec!["t24B20102"], ..Default::default() });
    car.lock().unwrap().stopped = true;
    assert!(matches!(adapter.read_uds("24B", "64B", "22", "1000", 1), Err(TransportError::Other(_))));
}

#[test]
fn the_passive_monitor_filters_and_returns_to_requests() {
    let (mut adapter, _) = connect(Car { own: busy(), ..Default::default() });
    for (filter, mask, expected) in [("0C6", "", "0C6"), ("3A7", "7F0", "3A0"), ("1ABCDEF0", "", "1ABCDEF0")] {
        adapter.start_passive_monitor(filter, mask).unwrap();
        for _ in 0..3 {
            assert_eq!(adapter.read_passive_frame().unwrap().unwrap().0, expected);
        }
    }
    adapter.start_passive_monitor("", "").unwrap();
    let ids: std::collections::BTreeSet<_> = (0..6).map(|_| adapter.read_passive_frame().unwrap().unwrap().0).collect();
    assert_eq!(ids.len(), 3);
    adapter.start_passive_monitor("123", "").unwrap();
    assert_eq!(adapter.read_passive_frame().unwrap(), None);
    assert!(adapter.read_uds("7E0", "7E8", "22", "1000", 1).unwrap().is_some());
}

#[test]
fn closes_a_channel_that_was_left_open_before_it_asks_for_the_version() {
    let later = |ms| Some(Instant::now() + Duration::from_millis(ms));
    for (name, quiet_until, typed) in [
        ("no messages", later(60_000), ""), ("a late message", later(45), ""), ("messages", None, ""), ("half a command", None, "x7"),
    ] {
        let (mut port, car) = Port::open(Car { own: busy(), open: true, quiet_until, typed: typed.into(), ..Default::default() });
        assert!(identify(port.as_mut(), false).unwrap().is_some(), "{name}");
        assert!(!car.lock().unwrap().stopped, "{name}");
    }
}

#[test]
fn never_finishes_a_command_of_the_last_app_on_a_canable() {
    for mtu in [30, 155] {
        for typed in ["t1231AA", "V"] {
            let (mut port, car) = Port::open(Car { open: true, typed: typed.into(), mtu: Some(mtu), ..Default::default() });
            let version = identify(port.as_mut(), true).unwrap();
            let car = car.lock().unwrap();
            assert!(car.requests.is_empty(), "{:?}", car.requests);
            assert!(!car.stopped && version.is_some(), "{mtu} {typed}");
        }
    }
}

#[test]
fn a_canable_can_answer_without_the_address_of_its_source() {
    for (answer, shown) in [("b158aa7\r", "b158aa7"), ("\r", "unknown")] {
        let (adapter, _) = connect(Car { version: Some(answer), ..Default::default() });
        assert_eq!(adapter.adapter(), format!("CAN adapter on COM1, firmware {shown}"));
    }
}

#[test]
fn closes_the_channel_also_after_an_error() {
    let (mut adapter, car) = connect(Car { own: vec!["t24B20102"], ..Default::default() });
    assert!(adapter.read_uds("24B", "64B", "22", "1000", 1).is_err());
    assert!(car.lock().unwrap().open);
    drop(adapter);
    assert!(!car.lock().unwrap().open);
}

#[test]
fn closing_the_channel_does_not_finish_a_request_after_a_partial_write() {
    for mtu in [30, 155] {
        let (port, car) = Port::open(Car { open: true, mtu: Some(mtu), partial_write: true, ..Default::default() });
        let mut adapter = SlcanTransport::new("COM1".into(), port, VERSION.into());
        let result = adapter.read_uds("7E0", "7E8", "22", "1000", 1);
        assert!(matches!(result, Err(TransportError::Io(e)) if e.kind() == std::io::ErrorKind::TimedOut));
        drop(adapter);
        let car = car.lock().unwrap();
        assert!(car.requests.is_empty(), "{:?}", car.requests);
        assert!(!car.open);
    }
}

#[test]
fn recovers_after_bus_errors_and_reports_an_adapter_that_stopped() {
    let (mut adapter, car) = connect(Car::default());
    let mut read = || adapter.read_uds("7E0", "7E8", "22", "1000", 1);
    car.lock().unwrap().bus_off = true;
    for _ in 0..3 {
        assert_eq!(read().unwrap(), None);
    }
    assert!(read().unwrap().is_some());

    car.lock().unwrap().stopped = true;
    for _ in 0..3 {
        assert_eq!(read().unwrap(), None);
    }
    assert!(matches!(read(), Err(TransportError::Other(_))));
}

#[test]
fn at_most_three_requests_reach_a_car_that_wakes_up_and_none_while_listening() {
    let read = |tx: &str, rx: &str| CombinedRead {
        tx: tx.into(), rx: rx.into(), id: "1000".into(), expected_frames: 1,
    };
    let reads = [read("712", "77C"), read("7E0", "7E8")];
    for combined in [false, true] {
        let (mut adapter, car) = connect(Car { sleep_after_first_frame: true, ..Default::default() });
        if combined {
            let long = CombinedRead { id: "2000".into(), expected_frames: 0, ..read("7E0", "7E8") };
            let group = [long, read("712", "77C"), read("713", "77D")];
            assert_eq!(adapter.read_combined("700", &group).unwrap(), [None, None, None]);
            assert_eq!(car.lock().unwrap().mailboxes.len(), 3);
        } else {
            assert_eq!(adapter.read_uds("7E0", "7E8", "22", "2000", 0).unwrap(), None);
            assert_eq!(car.lock().unwrap().mailboxes, ["t7E083000000000000000"]);
        }
        for _ in 0..5 {
            assert_eq!(adapter.read_uds("712", "77C", "22", "1000", 1).unwrap(), None);
            assert!(car.lock().unwrap().queue.is_empty(), "a request went into the firmware queue");
        }
    }

    // The reply from 712 proves that the request to the missing module left the adapter too.
    let (mut adapter, car) = connect(Car::default());
    let group = [read("713", "77D"), read("712", "77C")];
    assert_eq!(adapter.read_combined("700", &group).unwrap(), [None, Some(vec![0x2A])]);
    car.lock().unwrap().asleep = true;
    for _ in 0..3 {
        assert_eq!(adapter.read_uds("712", "77C", "22", "1000", 1).unwrap(), None);
    }
    assert_eq!(car.lock().unwrap().mailboxes.len(), 3);

    for mode in ["requests", "monitor", "address check"] {
        let (mut adapter, car) = connect(Car { asleep: true, ..Default::default() });
        for _ in 0..5 {
            assert_eq!(adapter.read_combined("700", &reads).unwrap(), [None, None]);
        }
        match mode {
            "requests" => car.lock().unwrap().wake(),
            "monitor" => adapter.start_passive_monitor("", "").unwrap(),
            _ => adapter.share_filter(&[("24B".into(), "64B".into())]).unwrap(),
        }
        let count = car.lock().unwrap().requests.len();
        if mode == "requests" {
            assert!((1..=3).contains(&count), "{count}");
        } else {
            assert_eq!(count, 0, "{mode}");
        }
    }
}

#[test]
fn repeated_prompts_cannot_keep_the_port_busy_forever() {
    struct Prompts(Instant, usize);
    impl Device for Prompts {
        fn receive(&mut self, _: &str) -> String { ">".into() }
        fn idle(&mut self) -> String {
            if self.1 == 0 || self.0.elapsed() < Duration::from_millis(10) {
                return String::new();
            }
            self.0 = Instant::now();
            self.1 -= 1;
            ">".into()
        }
    }
    let (mut port, device) = Port::open(Prompts(Instant::now(), 50));
    assert_eq!(identify(port.as_mut(), false).unwrap(), None);
    assert!(device.lock().unwrap().1 > 0, "the probe waited until the prompts stopped");
}

#[test]
fn an_elm327_answer_is_never_a_version() {
    for known in [false, true] {
        let (mut port, _) = Port::open(Car { version: Some("CAN?\r"), ..Default::default() });
        assert_eq!(ask_version(port.as_mut(), &mut Lines::default(), known).unwrap(), None);
    }
}

#[test]
fn finds_the_type_of_the_adapter() {
    struct Other(&'static str, Vec<String>);
    impl Device for Other {
        fn receive(&mut self, text: &str) -> String {
            self.1.push(text.into());
            self.0.into()
        }
    }
    for (answer, slcan) in [
        ("V1013\r", true), ("\x07V1013\r", true), ("?\r\r>", false), ("V\r?\r\r>", false),
        ("STOPPED\r\r>", false), ("CAN ERROR\r\r>", false), ("", false), ("b158aa7\r", false), ("\r", false),
    ] {
        let (mut port, device) = Port::open(Other(answer, Vec::new()));
        assert_eq!(identify(port.as_mut(), false).unwrap().is_some(), slcan, "{answer:?}");
        assert_eq!(device.lock().unwrap().1[0], "CLOSE\r");
        if answer.contains('>') {
            assert_eq!(device.lock().unwrap().1, ["CLOSE\r"], "an ELM327 gets only one command that it refuses");
        }
    }
    // The prompt comes later than the answer. It must not end the next command.
    struct Slow(Vec<(Instant, &'static str)>);
    impl Device for Slow {
        fn receive(&mut self, _: &str) -> String {
            self.0.extend([(Instant::now() + Duration::from_millis(5), "\r>"), (Instant::now() + Duration::from_millis(15), "?\r\r>")]);
            "STOPPED\r".into()
        }
        fn idle(&mut self) -> String {
            if self.0.first().is_some_and(|(at, _)| Instant::now() >= *at) { self.0.remove(0).1.into() } else { String::new() }
        }
    }
    let (mut port, device) = Port::open(Slow(Vec::new()));
    assert_eq!(identify(port.as_mut(), false).unwrap(), None);
    assert!(device.lock().unwrap().0.is_empty(), "the ELM327 has not finished its answer");

    // People post the log in public, and the version can contain a private address.
    for (version, shown) in [("b158aa7 https://user:example@git.example/canable.git", "b158aa7"), ("https://user:example@git.example/canable.git", "unknown")] {
        let adapter = SlcanTransport::new("COM1".into(), Port::open(Car::default()).0, version.into());
        assert_eq!(adapter.adapter(), format!("CAN adapter on COM1, firmware {shown}"));
    }

    let (mut adapter, _) = connect(Car::default());
    let auto = TransportConfig { protocol: CanProtocol::Auto, ..Default::default() };
    assert!(matches!(adapter.initialize(&auto), Err(TransportError::Other(_))));
}
