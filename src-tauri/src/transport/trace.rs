//! Verbose log entries for the traffic with the adapter.
use crate::vehicle::address::Address;
use crate::vehicle::policy;
use std::collections::{BTreeMap, HashMap};
use std::time::{Duration, Instant};

/// The app repeats each reading many times per second. One entry per second describes all of them.
const REPEAT: Duration = Duration::from_secs(1);
const FRAME_SUMMARY: Duration = Duration::from_secs(5);
const MAX_COMMANDS: usize = 1024;
const MAX_FRAME_IDS: usize = 40;

#[derive(Default)]
pub(super) struct Trace {
    commands: HashMap<String, Repeats>,
    frames: BTreeMap<String, u32>,
    frames_since: Option<Instant>,
}

struct Repeats {
    logged: Instant,
    outcome: String,
    count: u32,
    fastest: Duration,
    slowest: Duration,
}

impl Trace {
    /// Record one command. `to` is the address of the control unit, for a request to the car.
    pub fn command(&mut self, cmd: &str, to: Option<&str>, reply: &[String], took: Duration) {
        if !log::log_enabled!(log::Level::Debug) {
            self.commands.clear();
        } else if let Some(text) = self.describe(cmd, to, reply, took, Instant::now()) {
            log::debug!("{text}");
        }
    }

    fn describe(&mut self, cmd: &str, to: Option<&str>, reply: &[String], took: Duration, now: Instant) -> Option<String> {
        let name = match to {
            Some(to) if !cmd.starts_with("AT") => format!("{to} {cmd}"),
            _ => cmd.to_owned(),
        };
        let shown = shown(cmd, to, reply);
        // A reply with data changes all the time. Only a change between data and an error is news.
        let data = reply.iter().any(|l| is_frame(&compact(l)));
        let outcome = if data { String::new() } else { shown.clone() };
        if self.commands.len() >= MAX_COMMANDS {
            self.commands.clear();
        }
        let first = !self.commands.contains_key(&name);
        let seen = self.commands.entry(name.clone()).or_insert_with(|| Repeats {
            logged: now, outcome: outcome.clone(), count: 0, fastest: took, slowest: took,
        });
        seen.count += 1;
        seen.fastest = seen.fastest.min(took);
        seen.slowest = seen.slowest.max(took);
        if !first && seen.outcome == outcome && now.duration_since(seen.logged) < REPEAT {
            return None;
        }
        let mut text = format!("{name} -> {shown}, {} ms", took.as_millis());
        if seen.count > 1 {
            text += &format!(" ({} times, {} to {} ms)", seen.count, seen.fastest.as_millis(), seen.slowest.as_millis());
        }
        *seen = Repeats { logged: now, outcome, count: 0, fastest: Duration::MAX, slowest: Duration::ZERO };
        Some(text)
    }

    /// Count a frame of the passive monitor. The data stays out of the log, because some cars send
    /// the VIN in parts.
    pub fn frame(&mut self, can_id: &str) {
        if !log::log_enabled!(log::Level::Debug) {
            self.frames_since = None;
            return;
        }
        let now = Instant::now();
        let since = *self.frames_since.get_or_insert_with(|| {
            self.frames.clear();
            now
        });
        *self.frames.entry(can_id.to_owned()).or_default() += 1;
        if now.duration_since(since) >= FRAME_SUMMARY {
            let list: Vec<_> = self.frames.iter().take(MAX_FRAME_IDS).map(|(id, n)| format!("{id} x{n}")).collect();
            log::debug!("{} CAN addresses in 5 s: {}", self.frames.len(), list.join(", "));
            self.frames_since = None;
        }
    }
}

/// Some adapters ignore the command to leave out the spaces.
fn compact(line: &str) -> String {
    line.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_ascii_uppercase()
}

fn is_hex(line: &str) -> bool {
    line.bytes().all(|b| b.is_ascii_hexdigit())
}

fn is_frame(line: &str) -> bool {
    line.len() > 4 && is_hex(line)
}

/// A text of the adapter itself, without data from the car. The whole line must match, because
/// some adapters put data on the same line.
fn is_status(line: &str) -> bool {
    let text: String = line.chars().filter(|c| !matches!(c, '.' | ':' | '<' | '!')).collect();
    matches!(
        text.as_str(),
        "OK" | "?" | "NODATA" | "SEARCHING" | "STOPPED" | "UNABLETOCONNECT" | "BUSINIT" | "BUSINITOK" | "BUSINITERROR"
            | "BUSERROR" | "BUSBUSY" | "CANERROR" | "DATAERROR" | "RXERROR" | "FBERROR" | "BUFFERFULL" | "LVRESET" | "LPALERT"
            | "ACTALERT"
    ) || (text.len() == 5 && text.starts_with("ERR") && text[3..].bytes().all(|b| b.is_ascii_digit()))
}

/// What the log shows of a reply. People post logs in public, so a reply that the app cannot check
/// stays hidden.
fn shown(cmd: &str, to: Option<&str>, reply: &[String]) -> String {
    if reply.is_empty() {
        return "no reply".into();
    }
    let lines: Vec<String> = reply.iter().map(|l| compact(l)).filter(|l| !is_status(l) && l != cmd).collect();
    let adapter = cmd.starts_with("AT");
    // The adapter also answers with free text, such as its version or the voltage.
    let readable = |line: &String| is_hex(line) || (adapter && !line.split(|c: char| !c.is_ascii_hexdigit()).any(|part| part.len() > 4));
    if !lines.iter().all(readable) {
        "hidden, because the app cannot read it".into()
    } else if adapter && lines.iter().any(|l| is_frame(l)) {
        "hidden, because it contains data of the car".into()
    } else if !adapter && !lines.is_empty() && is_private(cmd, to, &lines) {
        "hidden, because it can identify the car".into()
    } else {
        reply.join(" | ")
    }
}

/// Replies come here in the raw form of the adapter, so join the parts of a long reply before the
/// check. A reply with a lost or damaged part cannot be checked. A late reply to an earlier request
/// does not match the command, so its content is not known either.
fn is_private(cmd: &str, to: Option<&str>, reply: &[String]) -> bool {
    // Service 22 has an ID of two bytes, and the other services one byte. The number of frames can follow.
    let id_end = if cmd.starts_with("22") { 6 } else { 4 };
    let Some(Ok(request)) = cmd.get(..id_end).map(hex::decode) else { return true };
    let (service, id) = (request[0], &request[1..]);
    let did = if service == 0x22 { &cmd[2..6] } else { "" };
    if service == 0x09 || policy::identifies_car(did, &[]) {
        return true;
    }
    // A reply has the same kind of address as the request: 11 bits with 3 digits or 29 bits with 8.
    let to = to.and_then(Address::parse);
    let address = if to.is_some_and(|to| to.is_29bit) { 8 } else { 3 };
    // The number of the module comes before the data.
    let data_at = address + if to.is_some_and(|to| to.unit.is_some()) { 2 } else { 0 };
    let mut parts: BTreeMap<&str, (Vec<u8>, Option<u8>)> = BTreeMap::new();
    for line in reply.iter().filter(|line| is_frame(line)) {
        let (Some(from), Some(Ok(bytes))) = (line.get(..address), line.get(data_at..).map(hex::decode)) else { return true };
        let Some(&kind) = bytes.first() else { return true };
        let (data, next) = parts.entry(from).or_default();
        let (start, following) = match kind >> 4 {
            0 => (1, None),
            1 => (2, Some(1)),
            2 if *next == Some(kind & 0x0F) => {
                data.extend(&bytes[1..]);
                *next = Some((kind + 1) & 0x0F);
                continue;
            }
            _ => return true,
        };
        let message = bytes.get(start..).unwrap_or_default();
        let answers = message.first() == Some(&service.wrapping_add(0x40)) && message[1..].starts_with(id);
        if !answers && message.first() != Some(&0x7F) {
            return true;
        }
        data.extend(message);
        *next = following;
    }
    parts.values().any(|(data, _)| policy::identifies_car(did, data))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(list: &[&str]) -> Vec<String> {
        list.iter().map(|l| l.to_string()).collect()
    }

    #[test]
    fn hides_replies_that_identify_the_car() {
        // The VIN TMBJG7NE0F0000001 in a data identifier that is not known to contain it.
        let vin = ["77E101462060001544D", "77E21424A47374E4530", "77E224630303030303031"];
        let long = ["18DAF110101462060001544D", "18DAF11021424A47374E4530", "18DAF110224630303030303031"];
        for (cmd, to, reply) in [
            ("220600", "776", &vin[..]),
            ("220600", "776", &[vin[0], vin[2]]), // A part is lost.
            ("220600", "776", &["77E1014620600015", "77E21424A47374E4530"]), // A digit is lost.
            ("220600", "776", &["77E 10 14 62 06 00 01 54 4D", "77E 21 42 4A 47 37 4E 45 30", "77E 22 46 30 30 30 30 30 30 31"]),
            ("220600", "18DA10F1", &long),
            // A module number comes before the data.
            ("220600", "6F1:12", &["612F11014620600015A", "612F121424A47374E45", "612F122304630303030", "612F12330303031"]),
            ("22F1901", "776", &["77E100E62F190544D42"]),
            ("22F1901", "776", &["77E100E62F190544D42<DATA ERROR"]),
            ("0902", "7DF", &["7E8101449020154"]),
            ("0902", "7DF", &["SEARCHING...7E8101449020154"]),
            ("0902", "7DF", &["014", "0:490201544D42"]),
            // A late reply to an earlier request.
            ("ATI", "7DF", &["7E8 10 14 49 02 01 54 4D 42<RX ERROR"]),
            ("ATSH712", "776", &["77E0762F18C31323334", "OK"]),
            ("ATCAF1", "712", &["3A05544D424A47374E45", "OK"]),
            ("2218121", "712", &["77C0762F18C31323334"]),
            ("2218121", "712", &["7E8101449020154"]),
            ("2218121", "712", &["77C2031323334353637"]),
        ] {
            assert!(shown(cmd, Some(to), &lines(reply)).starts_with("hidden"), "{cmd} {reply:?}");
        }
        for (cmd, reply) in [
            ("22F187", &["77C100E62F187355130", "77C2139303931343452", "77C22202000000000"][..]),
            ("2218121", &["77C056218120E1F01"]),
            ("2218121", &["2218121", "77C 05 62 18 12 0E 1F 01"]),
            ("2218101", &["77C037F2278", "77C100C6218100008DE"]),
            ("0902", &["SEARCHING...", "UNABLE TO CONNECT"]),
            ("ATI", &["ELM327 v1.5"]),
            ("ATRV", &["12.4V"]),
        ] {
            assert_eq!(shown(cmd, Some("712"), &lines(reply)), reply.join(" | "));
        }
        let reply = ["612F10462D1070E"];
        assert_eq!(shown("22D1071", Some("6F1:12"), &lines(&reply)), reply[0]);
    }

    #[test]
    fn repeats_become_one_entry_but_a_lost_reply_shows_at_once() {
        let (mut trace, start) = (Trace::default(), Instant::now());
        let mut at = |ms: u64, reply: &[&str]| trace.describe(
            "2218121", Some("712"), &lines(reply), Duration::from_millis(ms % 10), start + Duration::from_millis(ms));
        assert_eq!(at(5, &["77C056218120E1F01"]).unwrap(), "712 2218121 -> 77C056218120E1F01, 5 ms");
        assert_eq!(at(107, &["77C056218120E1E01"]), None);
        assert_eq!(at(209, &["NO DATA"]).unwrap(), "712 2218121 -> NO DATA, 9 ms (2 times, 7 to 9 ms)");
        assert_eq!(at(304, &["NO DATA"]), None);
        assert!(at(406, &["77C056218120E1E01"]).unwrap().ends_with("(2 times, 4 to 6 ms)"));
        assert!(at(1406, &["77C056218120E1E01"]).is_some());
    }
}
