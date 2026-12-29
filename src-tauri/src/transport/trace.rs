//! Verbose log entries for the traffic with the adapter.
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
        // A reply with data changes all the time. Only a change between data and an error is news.
        let data = reply.iter().any(|l| l.len() > 4 && l.bytes().all(|b| b.is_ascii_hexdigit()));
        let outcome = if data { String::new() } else { reply.join(" | ") };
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
        let shown = if reply.is_empty() {
            "no reply".into()
        } else if data && is_private(cmd, reply) {
            "hidden, because it can identify the car".into()
        } else {
            reply.join(" | ")
        };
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

/// People post logs in public. Replies come here in the raw form of the adapter, so join the parts
/// of a long reply before the check. A reply with a lost part cannot be checked.
fn is_private(cmd: &str, reply: &[String]) -> bool {
    if cmd.starts_with("09") {
        return true;
    }
    let did = if cmd.starts_with("22") { cmd.get(2..6).unwrap_or_default() } else { "" };
    if policy::identifies_car(did, &[]) {
        return true;
    }
    // 11-bit addresses have 3 digits and 29-bit addresses have 8.
    [3, 8].into_iter().any(|address| {
        let mut parts: BTreeMap<&str, (Vec<u8>, u8)> = BTreeMap::new();
        for line in reply {
            let (Some(id), Some(Ok(bytes))) = (line.get(..address), line.get(address..).map(hex::decode)) else { continue };
            let Some(&kind) = bytes.first() else { continue };
            let (data, next) = parts.entry(id).or_default();
            match kind >> 4 {
                0 => data.extend(&bytes[1..]),
                1 => {
                    data.extend(bytes.iter().skip(2));
                    *next = 1;
                }
                2 if kind & 0x0F == *next => {
                    data.extend(&bytes[1..]);
                    *next = (*next + 1) & 0x0F;
                }
                2 => return true,
                _ => {}
            }
        }
        parts.values().any(|(data, _)| policy::identifies_car(did, data))
    })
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
        assert!(is_private("220600", &lines(&vin)));
        assert!(is_private("220600", &lines(&[vin[0], vin[2]])), "a lost part hides the reply");
        assert!(is_private("22F1901", &lines(&["77E100E62F190544D42"])));
        assert!(is_private("0902", &lines(&["7E8101449020154"])));
        assert!(is_private("220600", &lines(&["18DAF110101462060001544D", "18DAF11021424A47374E4530", "18DAF110224630303030303031"])));
        assert!(!is_private("22F187", &lines(&["77C100E62F187355130", "77C2139303931343452", "77C22202000000000"])));
        assert!(!is_private("2218121", &lines(&["77C056218120E1F01"])));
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
