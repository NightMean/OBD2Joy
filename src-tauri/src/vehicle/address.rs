//! The address of a control unit on the CAN bus.

/// `7E0` and `18DA10F1` are CAN IDs of 11 and 29 bits. Some cars, such as BMW, give many control
/// units the same CAN ID and put the number of the unit in the first data byte. This number follows
/// a colon: `6F1:12`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Address {
    pub id: u32,
    pub is_29bit: bool,
    pub unit: Option<u8>,
}

fn hex(text: &str) -> Option<u32> {
    text.bytes().all(|c| c.is_ascii_hexdigit()).then(|| u32::from_str_radix(text, 16).ok())?
}

impl Address {
    pub fn parse(text: &str) -> Option<Self> {
        let (id, unit) = match text.split_once(':') {
            Some((id, unit)) if unit.len() == 2 => (id, Some(hex(unit)? as u8)),
            Some(_) => return None,
            None => (text, None),
        };
        let (is_29bit, highest) = match id.len() {
            3 => (false, 0x7FF),
            8 => (true, 0x1FFF_FFFF),
            _ => return None,
        };
        hex(id).filter(|id| *id <= highest).map(|id| Self { id, is_29bit, unit })
    }

    /// The CAN ID as the adapter expects it, without the number of the unit.
    pub fn can_id(self) -> String {
        if self.is_29bit { format!("{:08X}", self.id) } else { format!("{:03X}", self.id) }
    }

    /// Every control unit listens to this address.
    pub fn is_broadcast(self) -> bool {
        if self.is_29bit { (self.id >> 16) & 0xFF == 0xDB } else { self.id == 0x7DF }
    }

    /// The app can send a read to this address. A low CAN ID has priority on the bus, so cars use the
    /// lowest ones for the brakes, the engine and the airbags, and no known car uses them for diagnosis.
    pub fn accepts_requests(self) -> bool {
        !self.is_broadcast() && self.id >= if self.is_29bit { 0x1000_0000 } else { 0x200 }
    }

    /// Cars use this address only for diagnosis. At another address, a request could look like a
    /// message of the car itself, so the app must listen before it sends.
    pub fn is_diagnostic(self) -> bool {
        if self.is_29bit {
            // The last one is the VW Group, which answers from 17FE.
            (self.id >> 16) & 0xFF == 0xDA || matches!(self.id >> 16, 0x18DB | 0x17FC)
        } else {
            self.id >= 0x700
        }
    }
}

/// The address has 29 bits. The adapter needs another protocol for these.
pub fn is_29bit(text: &str) -> bool {
    Address::parse(text.trim()).is_some_and(|address| address.is_29bit)
}
