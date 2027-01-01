//! What every type of adapter must check before it sends a request to the car.
use super::{ObdTransport, TransportError};
use crate::transport::isotp::parse_vin_payload;
use crate::vehicle::address::Address;
use crate::vehicle::policy;
use crate::vehicle::schema::CanProtocol;
use std::collections::HashMap;
use std::time::{Duration, Instant};

/// Cars repeat almost all of their own messages at least once per second.
pub(super) const LISTEN: Duration = Duration::from_millis(if cfg!(test) { 50 } else { 1500 });

/// Without a reply for this time, the car can be asleep. It sends its messages again when it wakes up,
/// so the app must listen again.
pub(super) const LISTEN_AGAIN: Duration = Duration::from_millis(if cfg!(test) { 200 } else { 10_000 });

pub(super) fn address(text: &str) -> Result<Address, TransportError> {
    Address::parse(text).ok_or_else(|| TransportError::InvalidRequest(format!("{text} is not an address.")))
}

/// Only the fixed VIN request may use the functional broadcast address (11-bit or 29-bit).
pub(super) fn check_read(tx: &str, rx: &str, service: &str, id: &str, frames: u8) -> Result<(), TransportError> {
    let vin = service == "09" && id == "02" && frames == 0 && vin_routes(None).contains(&(tx, rx));
    if vin { Ok(()) } else { policy::read(tx, rx, service, id, frames).map_err(TransportError::InvalidRequest) }
}

fn vin_routes(is_29bit: Option<bool>) -> &'static [(&'static str, &'static str)] {
    const ROUTES: [(&str, &str); 4] =
        [("7DF", "7E8"), ("7E0", "7E8"), ("18DB33F1", "18DAF110"), ("18DA10F1", "18DAF110")];
    match is_29bit {
        Some(false) => &ROUTES[..2],
        Some(true) => &ROUTES[2..],
        None => &ROUTES,
    }
}

pub(super) fn read_vin(transport: &mut dyn ObdTransport, protocol: CanProtocol) -> Result<Option<String>, TransportError> {
    for (tx, rx) in vin_routes(protocol.is_29bit()) {
        if let Some(vin) = transport.read_uds(tx, rx, "09", "02", 0)?.and_then(|bytes| parse_vin_payload(&bytes)) {
            return Ok(Some(vin));
        }
    }
    Ok(None)
}

enum AddressState {
    Free(Instant),
    Used,
}

/// The car can use an address before the app checks it, also during detection.
#[derive(Default)]
pub(super) struct FreeAddresses(HashMap<(u32, bool), AddressState>);

impl FreeAddresses {
    /// The adapter must listen to this address before it sends a request to it.
    pub fn needs_check(&mut self, to: Address, protocol: CanProtocol) -> Result<bool, TransportError> {
        if to.is_diagnostic() {
            return Ok(false);
        }
        let key = (to.id, to.is_29bit);
        match self.0.get(&key) {
            Some(AddressState::Used) => return Err(unavailable(to)),
            Some(AddressState::Free(checked)) if checked.elapsed() < LISTEN_AGAIN => return Ok(false),
            _ => {}
        }
        if protocol == CanProtocol::Auto {
            return Err(TransportError::Address(format!(
                "The address {} needs a vehicle profile with a fixed protocol.", to.can_id()
            )));
        }
        self.0.remove(&key);
        Ok(true)
    }

    /// Only silence means that the address is free. A message or an error of the adapter does not.
    pub fn checked(&mut self, to: Address, silent: bool) -> Result<(), TransportError> {
        if !silent || self.is_used(to) {
            return Err(unavailable(to));
        }
        self.0.insert((to.id, to.is_29bit), AddressState::Free(Instant::now()));
        Ok(())
    }

    /// A slow reply can outlast the permission. Only a new check needs its age.
    pub fn require_free(&self, to: Address) -> Result<(), TransportError> {
        if to.is_diagnostic() || matches!(self.0.get(&(to.id, to.is_29bit)), Some(AddressState::Free(_))) {
            Ok(())
        } else {
            Err(unavailable(to))
        }
    }

    /// A module replied, also with an error, so the car is awake and the module has this address.
    pub fn replied(&mut self, to: Address) {
        if let Some(AddressState::Free(checked)) = self.0.get_mut(&(to.id, to.is_29bit)) {
            *checked = Instant::now();
        }
    }

    pub fn is_used(&self, by: Address) -> bool {
        matches!(self.0.get(&(by.id, by.is_29bit)), Some(AddressState::Used))
    }

    /// A partial message stops the next send. Only a complete one rules out the address until reconnect.
    pub fn revoke(&mut self, by: Address, confirmed: bool) {
        if by.is_diagnostic() {
            return;
        }
        let key = (by.id, by.is_29bit);
        if confirmed {
            self.0.insert(key, AddressState::Used);
        } else if !self.is_used(by) {
            self.0.remove(&key);
        }
    }

    pub fn invalidate_permissions(&mut self) {
        self.0.retain(|_, state| matches!(state, AddressState::Used));
    }

    pub fn clear(&mut self) {
        self.0.clear();
    }
}

fn unavailable(to: Address) -> TransportError {
    TransportError::Address(format!(
        "The car uses the address {} for its own messages, or the adapter cannot check it. The app does not send requests to this address.",
        to.can_id()
    ))
}
