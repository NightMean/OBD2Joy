//! Turns lamps that flash, such as the turn signals, into one steady state.
use std::time::{Duration, Instant};

/// The lamps that flash now. Bit n of a code is lamp n of the profile.
#[derive(Default)]
pub(super) struct Flashing {
    code: u8,
    lit: Option<Instant>,
    waiting: Option<(u8, Instant)>,
}

impl Flashing {
    /// The state to use now. Without this, each flash would press the key again.
    pub fn check(&mut self, lamps: u8, off_after: Duration, now: Instant) -> u8 {
        let recent = |at: Instant| now.duration_since(at) < off_after;
        if !self.lit.is_some_and(recent) {
            self.code = 0;
        }
        if lamps == 0 {
            return self.code;
        }
        // Lamps that flash together do not change at exactly the same time. One lamp alone counts
        // only at the second reading, and never while more lamps flash with it.
        let edge = self.code != lamps && self.code & lamps == lamps;
        let known = lamps == self.code || lamps.count_ones() > 1
            || self.waiting.is_some_and(|(code, at)| code == lamps && recent(at));
        if edge {
            self.waiting = None;
        } else if known {
            (self.code, self.lit, self.waiting) = (lamps, Some(now), None);
        } else {
            self.waiting = Some((lamps, now));
            // Go from one side to the other without an off state between them.
            self.lit = self.lit.map(|_| now);
        }
        self.code
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OFF_AFTER: Duration = Duration::from_millis(1_000);

    /// The changes of the state for lamps that are lit for 0.4 s and dark for 0.4 s, as in the Octavia Mk3.
    fn changes(step: usize, lever: impl Fn(u64) -> u8) -> Vec<u8> {
        let (mut flashing, start) = (Flashing::default(), Instant::now());
        let mut states = vec![0];
        for ms in (0..12_000).step_by(step) {
            let lamps = if ms % 800 < 400 { lever(ms) } else { 0 };
            states.push(flashing.check(lamps, OFF_AFTER, start + Duration::from_millis(ms)));
        }
        states.dedup();
        states
    }

    #[test]
    fn each_side_and_the_hazard_lights_are_one_long_state() {
        let lever = |ms| match ms {
            800..3_200 => 1,
            3_200..5_600 => 2,
            8_000..10_000 => 3,
            _ => 0,
        };
        for step in [100, 180, 330] {
            assert_eq!(changes(step, lever), [0, 1, 2, 0, 3, 0], "reading each {step} ms");
        }
    }

    #[test]
    fn hazard_lights_never_look_like_one_side() {
        let (mut flashing, now) = (Flashing::default(), Instant::now());
        // The left door reports each change a little earlier than the right door.
        let states: Vec<_> = [1, 3, 2, 0, 1, 3, 2, 0, 1, 3].iter().enumerate()
            .map(|(i, lamps)| flashing.check(*lamps, OFF_AFTER, now + Duration::from_millis(200 * i as u64)))
            .collect();
        assert_eq!(states, [0, 3, 3, 3, 3, 3, 3, 3, 3, 3]);
    }
}
