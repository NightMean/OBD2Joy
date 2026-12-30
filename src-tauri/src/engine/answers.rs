//! Notices controls that stop to answer, so that the log explains a dead pedal or button.
use super::logs::LogLevel;
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

const SILENCE: Duration = Duration::from_secs(3);
/// A slow adapter can need seconds for one round, and a healthy car can miss a reply.
pub(super) const MISSES: u32 = 3;
/// A loose cable can change this many times per minute. The log keeps only the first changes.
const MAX_CHANGES: u32 = 6;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Reading {
    Value,
    /// The car answered, but the profile does not know the value.
    Unknown,
    Missing,
}

struct State {
    last_value: Instant,
    misses: u32,
    seen: bool,
    silent: bool,
    changes: u32,
}

#[derive(Default)]
pub(super) struct Answers {
    controls: BTreeMap<String, State>,
    stopped: Vec<String>,
    unknown: Vec<String>,
    back: Vec<String>,
    complete: bool,
}

impl Answers {
    pub fn add(&mut self, label: &str, reading: Reading, now: Instant) {
        if !self.controls.contains_key(label) {
            self.controls.insert(label.into(), State { last_value: now, misses: 0, seen: false, silent: false, changes: 0 });
        }
        let state = self.controls.get_mut(label).expect("inserted above");
        let changed = if reading == Reading::Value {
            state.last_value = now;
            state.misses = 0;
            state.seen = true;
            std::mem::take(&mut state.silent)
        } else {
            state.misses += 1;
            let silent = state.misses >= MISSES && now.duration_since(state.last_value) >= SILENCE;
            silent && !std::mem::replace(&mut state.silent, true)
        };
        if changed {
            state.changes += 1;
            if state.changes <= MAX_CHANGES {
                match reading {
                    Reading::Value => &mut self.back,
                    Reading::Unknown => &mut self.unknown,
                    Reading::Missing => &mut self.stopped,
                }.push(label.into());
            }
        }
    }

    /// The log entries for the last round. `total` is the number of controls that the app reads.
    pub fn report(&mut self, total: usize) -> Vec<(LogLevel, String)> {
        let mut entries = Vec::new();
        let mut list = |level, text: &str, names: &mut Vec<String>| if !names.is_empty() {
            entries.push((level, format!("{text} {}.", std::mem::take(names).join(", "))));
        };
        let any_stopped = !self.stopped.is_empty();
        list(LogLevel::Warn, "The car does not answer for:", &mut self.stopped);
        list(LogLevel::Warn, "The car sends a value that the profile does not know for:", &mut self.unknown);
        list(LogLevel::Info, "The car answers again for:", &mut self.back);
        let states = || self.controls.values();
        if any_stopped && self.controls.len() == total && states().all(|s| s.silent) {
            entries.push((LogLevel::Warn, "No control answers. Check that the ignition is on.".into()));
        }
        if !self.complete && self.controls.len() == total && states().all(|s| s.seen) {
            self.complete = true;
            entries.push((LogLevel::Info, format!("All {total} controls answer.")));
        }
        entries
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_a_silent_control_once_and_its_return() {
        let (mut answers, start) = (Answers::default(), Instant::now());
        let mut round = |ms: u64, brake: Reading| {
            let now = start + Duration::from_millis(ms);
            answers.add("Steering", Reading::Value, now);
            answers.add("Brake", brake, now);
            answers.report(2).into_iter().map(|(_, text)| text).collect::<Vec<_>>()
        };
        assert_eq!(round(0, Reading::Value), ["All 2 controls answer."]);
        // One missed reply is normal, also when the next round is late.
        assert!(round(4000, Reading::Missing).is_empty());
        assert!(round(4100, Reading::Missing).is_empty());
        assert_eq!(round(4200, Reading::Missing), ["The car does not answer for: Brake."]);
        assert!(round(9000, Reading::Missing).is_empty());
        assert_eq!(round(9100, Reading::Value), ["The car answers again for: Brake."]);
    }
}
