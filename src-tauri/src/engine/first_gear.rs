//! Holds back the first gear position after a silence until the car repeats it.
use super::answers::MISSES;
use crate::vehicle::decoder::DecodedValue;

/// The gear lever in every vehicle profile.
pub(super) const GEAR: &str = "gear_selector";

/// A gearbox that starts with the ignition can report P once, although the lever is in D. P is also
/// a normal position, so a profile cannot tell the app to ignore it.
#[derive(Default)]
pub(super) struct FirstGear {
    confirmed: bool,
    waiting: Option<DecodedValue>,
    misses: u32,
}

impl FirstGear {
    /// The position to use now. One missed reply is normal and does not start a new check.
    pub fn check(&mut self, reading: Option<DecodedValue>) -> Option<DecodedValue> {
        if reading.is_none() {
            self.misses += 1;
            self.waiting = None;
            self.confirmed &= self.misses < MISSES;
            return None;
        }
        self.misses = 0;
        self.confirmed |= self.waiting == reading;
        self.waiting = reading;
        reading.filter(|_| self.confirmed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_the_false_first_gear_after_a_silence() {
        const P: Option<u16> = Some(0);
        const D: Option<u16> = Some(3);
        const R: Option<u16> = Some(1);
        let mut gear = FirstGear::default();
        let mut run = |codes: &[Option<u16>]| codes.iter()
            .map(|code| match gear.check(code.map(DecodedValue::Selector)) {
                Some(DecodedValue::Selector(code)) => Some(code),
                _ => None,
            }).collect::<Vec<_>>();
        // The Octavia Mk3 sent this when the ignition came on with the lever in D.
        assert_eq!(run(&[None, P, D, D]), [None, None, None, D]);
        // After that, a new position counts at once, also after one missed reply.
        assert_eq!(run(&[R, None, D]), [R, None, D]);
        // The ignition was off again.
        assert_eq!(run(&[None, None, None, P, D, D]), [None, None, None, None, None, D]);
    }
}
