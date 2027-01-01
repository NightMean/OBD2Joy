//! One read policy for the catalog checker, local profiles, Developer Tools and the serial boundary.
use super::address::{is_29bit, Address};
use super::schema::{
    CombinedRead, SignalDecode, SignalKind, SignalSource, TransportConfig, TransportMode, VehicleProfile,
    SUPPORTED_SCHEMA_VERSION,
};

fn hex(value: &str, width: usize) -> bool {
    value.len() == width && value.bytes().all(|c| c.is_ascii_hexdigit())
}

pub fn profile_id(id: &str) -> bool {
    let Some((brand, model)) = id.split_once('/') else {
        return false;
    };
    // The loader skips profiles/schema, so a vehicle stored there would never appear.
    brand != "schema" && [brand, model].iter().all(|part| {
        !part.is_empty()
            && part
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_')
    })
}

fn valid_can_id(value: &str) -> bool {
    Address::parse(value).is_some_and(|address| address.unit.is_none())
}

/// Allow read-only OBD 01, KWP/OEM 21, and UDS 22 at every address that a car can use for diagnosis,
/// so new vehicles ship as JSON profiles without Rust changes while write and control services stay
/// blocked. The adapter listens before it sends to an address that is not `is_diagnostic`.
pub fn read(tx: &str, rx: &str, service: &str, id: &str, frames: u8) -> Result<(), String> {
    let (Some(to), Some(from)) = (Address::parse(tx), Address::parse(rx)) else {
        return Err("Expected a TX and RX header with 3 or 8 hex digits, for example 7E0 and 7E8. A module number can follow, for example 6F1:12 and 612:F1.".into());
    };
    if !to.accepts_requests() || from.is_broadcast() {
        return Err(format!("The app does not send requests from {tx} to {rx}. Expected a TX header of one module, from 200 to 7FF or from 10000000 to 1FFFFFFF."));
    }
    if to.is_29bit != from.is_29bit || to.id == from.id || to.unit.is_some() != from.unit.is_some() {
        return Err("The TX and RX headers must be different and have the same number of digits. If one has a module number after a colon, the other needs one as well.".into());
    }
    let standard = if to.is_29bit {
        // 18DA10F1 and 18DAF110: the module has the number 10 and the tester F1.
        let [.., format, module, tester] = to.id.to_be_bytes();
        format == 0xDA && tester == 0xF1 && from.id & 0xFF_FFFF == u32::from_be_bytes([0, 0xDA, 0xF1, module])
    } else {
        (to.id, from.id) == (0x7E0, 0x7E8)
    };
    let valid = match service {
        "01" => hex(id, 2) && standard && to.unit.is_none(),
        "21" => hex(id, 2),
        "22" => hex(id, 4),
        _ => false,
    };
    if !valid || frames > 15 {
        return Err("Expected OBD 01 (2-hex PID), service 21 (2-hex local ID), or UDS 22 (4-hex DID) with 0–15 frames.".into());
    }
    Ok(())
}

/// Allow one UDS 22 request with up to three values, which is the limit of a single CAN frame.
/// `tx` can be an address that many modules listen to. Every module sees only a read.
pub fn combined(tx: &str, reads: &[CombinedRead]) -> Result<(), String> {
    if tx.len() != 3 || !(1..=3).contains(&reads.len()) {
        return Err("Expected an 11-bit address and 1–3 inputs for each combined read.".into());
    }
    for r in reads {
        // Only these addresses need no check before the first request.
        if [tx, &r.tx].iter().any(|to| !Address::parse(to).is_some_and(|to| to.is_diagnostic() && to.unit.is_none())) {
            return Err("A combined read needs TX headers from 700 to 7FF without a module number.".into());
        }
        read(tx, &r.rx, "22", &r.id, r.expected_frames)?;
        read(&r.tx, &r.rx, "22", &r.id, r.expected_frames)?;
        if identifies_car(&r.id.to_ascii_uppercase(), &[]) {
            return Err(format!("A combined read cannot use {}, because it can identify the car.", r.id));
        }
    }
    let mut modules: Vec<_> = reads.iter().map(|r| r.rx.to_ascii_uppercase()).collect();
    modules.sort();
    modules.dedup();
    if modules.len() == 1 {
        let ids: std::collections::HashSet<_> = reads.iter().map(|r| r.id.to_ascii_uppercase()).collect();
        if ids.len() != reads.len() {
            return Err("A combined read can contain each ID only once.".into());
        }
        return Ok(());
    }
    if modules.len() != reads.len() {
        return Err("The inputs of a combined read must come from different modules, or all from one module.".into());
    }
    // The adapter can acknowledge the long reply of one module only.
    if reads.iter().filter(|r| r.expected_frames != 1).count() > 1 {
        return Err("Only one input of a combined read can have a reply of more than one frame.".into());
    }
    Ok(())
}

pub fn filters(filter: &str, mask: &str) -> Result<(), String> {
    if [filter, mask].iter().any(|v| !v.is_empty() && !valid_can_id(v)) {
        return Err("CAN filter and mask must be empty, 3 hex digits (11-bit), or 8 hex digits (29-bit <= 1FFFFFFF).".into());
    }
    if !filter.is_empty() && !mask.is_empty() && filter.len() != mask.len() {
        return Err("CAN filter and mask must use the same bit width (both 11-bit or both 29-bit).".into());
    }
    Ok(())
}

pub fn transport(cfg: &TransportConfig) -> Result<(), String> {
    if !matches!(cfg.adaptive_timing.as_str(), "ATAT0" | "ATAT1" | "ATAT2")
        || !hex(&cfg.st_timeout_hex, 2)
        || !(1..=50).contains(&cfg.low_priority_every_n)
    {
        return Err("Invalid adapter timing. Expected ATAT0–2, a two-digit hex timeout and polling interval 1–50.".into());
    }
    filters(&cfg.passive_can_filter, &cfg.passive_can_mask)
}

pub fn profile(p: &VehicleProfile) -> Result<(), String> {
    if !profile_id(&p.id) || p.extends.as_deref().is_some_and(|id| !profile_id(id)) {
        return Err(
            "Expected a lowercase brand/model ID using letters, digits and underscores.".into(),
        );
    }
    if p.schema_version != SUPPORTED_SCHEMA_VERSION {
        return Err(format!("Unsupported schema version {}", p.schema_version));
    }
    semver::Version::parse(&p.min_app_version)
        .map_err(|e| format!("Invalid min_app_version: {e}"))?;
    if p.meta
        .tested_transmissions
        .iter()
        .any(|t| t.trim().is_empty())
    {
        return Err(
            "Expected a transmission name in meta.tested_transmissions, found a blank entry."
                .into(),
        );
    }
    if p.meta.tips.len() > 12 {
        return Err("A vehicle can have at most 12 tips.".into());
    }
    for tip in &p.meta.tips {
        if tip.question.trim().is_empty()
            || tip.answer.trim().is_empty()
            || tip.question.chars().count() > 160
            || tip.answer.chars().count() > 1200
        {
            return Err("Provide a short question and answer for each vehicle tip.".into());
        }
        if let Some(jpeg) = &tip.jpeg {
            if jpeg.len() > 200_000
                || !jpeg.starts_with("/9j/")
                || jpeg.len() % 4 != 0
                || !jpeg
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'/' | b'+' | b'='))
            {
                return Err("Use a small embedded JPEG for each control picture.".into());
            }
        }
        if p.extends.is_none()
            && tip
                .signal
                .as_ref()
                .is_some_and(|id| !p.signals.contains_key(id))
        {
            return Err("Vehicle tip refers to an unknown input.".into());
        }
    }
    if let Some(config) = &p.transport {
        transport(config)?;
    }
    let protocol_29bit = p
        .transport
        .as_ref()
        .map(|cfg| cfg.protocol)
        .or_else(|| p.extends.is_none().then(|| TransportConfig::default().protocol))
        .and_then(|proto| proto.is_29bit());
    if let (Some(cfg), Some(expect_29)) = (p.transport.as_ref(), protocol_29bit) {
        let expected_len = if expect_29 { 8 } else { 3 };
        if [&cfg.passive_can_filter, &cfg.passive_can_mask]
            .iter()
            .any(|v| !v.is_empty() && v.len() != expected_len)
        {
            return Err(format!(
                "Passive CAN filter/mask width must match the configured {}-bit protocol.",
                if expect_29 { 29 } else { 11 }
            ));
        }
    }
    if let Some(code) = p
        .identification
        .vin_wmi
        .iter()
        .find(|code| code.len() != 3 || !code.bytes().all(|c| c.is_ascii_alphanumeric()))
    {
        return Err(format!("Expected a three-character VIN manufacturer code, got '{code}'."));
    }
    for pattern in &p.identification.vin_regex {
        regex::Regex::new(pattern).map_err(|e| format!("Invalid VIN pattern '{pattern}': {e}"))?;
    }
    for fp in &p.identification.ecu_fingerprints {
        if fp.prefix.trim().is_empty() {
            return Err(format!("ECU fingerprint {} needs a part number prefix.", fp.tx));
        }
        read(&fp.tx, &fp.rx, "22", &fp.did, 0)?;
        if let Some(expect_29) = protocol_29bit {
            if is_29bit(&fp.tx) != expect_29 {
                return Err(format!(
                    "ECU fingerprint {} header width does not match the configured {}-bit protocol.",
                    fp.tx,
                    if expect_29 { 29 } else { 11 }
                ));
            }
        }
    }
    if let Some(combined_reads) = &p.combined_reads {
        for names in &combined_reads.requests {
            let mut reads = Vec::new();
            for name in names {
                match p.signals.get(name).map(|s| CombinedRead::new(&s.source)) {
                    Some(Some(read)) => reads.push(read),
                    Some(None) => return Err(format!("{name}: a combined read needs a UDS 22 source.")),
                    // The parent can define it. The loader checks the merged profile.
                    None if p.extends.is_some() => {}
                    None => return Err(format!("A combined read refers to an unknown input {name}.")),
                }
            }
            if !reads.is_empty() || names.is_empty() {
                combined(&combined_reads.tx, &reads)?;
            }
        }
    }
    // A child without transport inherits it. Validate the effective mode after merging.
    let mode = p
        .transport
        .as_ref()
        .map(|cfg| cfg.mode)
        .or_else(|| p.extends.is_none().then(|| TransportConfig::default().mode));
    for (name, signal) in &p.signals {
        match (&signal.kind, &signal.decode) {
            (
                SignalKind::Selector,
                SignalDecode::Selector {
                    byte_length,
                    bit_mask,
                    positions,
                    ..
                },
            ) => {
                if !matches!(*byte_length, 1 | 2) || (*byte_length == 1 && *bit_mask > 255) {
                    return Err(format!(
                        "{name}: expected a one- or two-byte selector and a matching mask, got {byte_length} bytes and mask {bit_mask}."
                    ));
                }
                if *bit_mask == 0 || positions.is_empty() || positions.len() > 256 {
                    return Err(format!(
                        "{name}: expected a nonzero mask and 1–256 selector positions."
                    ));
                }
                let mut ids = std::collections::HashSet::new();
                let mut codes = std::collections::HashSet::new();
                for position in positions {
                    if position.id.is_empty()
                        || !position
                            .id
                            .bytes()
                            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_')
                        || position.label.trim().is_empty()
                        || !ids.insert(&position.id)
                    {
                        return Err(format!(
                            "{name}: expected unique lowercase position IDs and nonblank labels."
                        ));
                    }
                    if position.value & !bit_mask != 0 || !codes.insert(position.value) {
                        return Err(format!(
                            "{name}: expected unique values within mask {bit_mask}, got {}.",
                            position.value
                        ));
                    }
                }
            }
            (SignalKind::Selector, _) | (_, SignalDecode::Selector { .. }) => {
                return Err(format!(
                    "{name}: selector kind and decoder must be used together."
                ));
            }
            (
                SignalKind::Analog,
                SignalDecode::Numeric {
                    byte_length: byte_length @ 1..=4,
                    bit_shift,
                    bit_length,
                    signed,
                    no_reading,
                    ..
                },
            ) => {
                let total_bits = *byte_length * 8;
                let ok = match bit_length {
                    Some(bits) => {
                        *bits >= 1
                            && (!*signed || *bits >= 2)
                            && bit_shift.checked_add(*bits).is_some_and(|end| end <= total_bits)
                    }
                    None => *bit_shift == 0,
                };
                if !ok {
                    return Err(format!(
                        "{name}: invalid bit window (bit_shift={bit_shift}, bit_length={bit_length:?}) for {total_bits}-bit numeric field."
                    ));
                }
                let width = bit_length.unwrap_or(total_bits);
                let (low, high) = if *signed { (-(1i64 << (width - 1)), (1i64 << (width - 1)) - 1) } else { (0, (1i64 << width) - 1) };
                if let Some(raw) = no_reading.filter(|raw| !(low..=high).contains(raw)) {
                    return Err(format!(
                        "{name}: no_reading is {raw}, but the field can only hold {low} to {high}."
                    ));
                }
            }
            (SignalKind::Digital, SignalDecode::Bitmask { bit_mask: 1.., .. })
            | (
                SignalKind::Rotary,
                SignalDecode::RotaryCounter {
                    pulse_ms: 20..=500, ..
                },
            ) => {}
            (SignalKind::Analog, _) => {
                return Err(format!(
                    "{name}: expected a numeric decoder with 1–4 bytes."
                ))
            }
            (SignalKind::Digital, _) => {
                return Err(format!(
                    "{name}: expected a bitmask decoder with a nonzero mask."
                ))
            }
            (SignalKind::Rotary, _) => {
                return Err(format!(
                    "{name}: expected a rotary counter with a 20–500 ms pulse."
                ))
            }
        }
        if signal.enabled && !matches!(signal.source, SignalSource::Lamps { .. }) {
            if let Some(mode) = mode {
                let passive = matches!(signal.source, SignalSource::PassiveCan { .. });
                if passive != (mode == TransportMode::PassiveCan) {
                    let required = if passive { "passive_can" } else { "uds_poll" };
                    return Err(format!(
                        "{name}: this input needs {required} transport. Use separate profiles for passive CAN and diagnostic polling."
                    ));
                }
            }
        }
        match &signal.source {
            SignalSource::Uds {
                tx,
                rx,
                service,
                id,
                expected_frames,
            } => {
                read(tx, rx, service, id, *expected_frames).map_err(|e| format!("{name}: {e}"))?;
                if signal.enabled {
                    if let Some(expect_29) = protocol_29bit {
                        if is_29bit(tx) != expect_29 {
                            return Err(format!(
                                "{name}: diagnostic header width ({tx}) does not match the configured {}-bit protocol.",
                                if expect_29 { 29 } else { 11 }
                            ));
                        }
                    }
                }
            }
            SignalSource::PassiveCan { can_id } => {
                if !valid_can_id(can_id) {
                    return Err(format!("{name}: expected a valid 3-digit (11-bit) or 8-digit (29-bit <= 1FFFFFFF) CAN ID."));
                }
            }
            SignalSource::Lamps { signals, off_after_ms } => {
                let unique: std::collections::HashSet<_> = signals.iter().collect();
                if !(1..=4).contains(&signals.len()) || unique.len() != signals.len() || !(100..=5000).contains(off_after_ms) {
                    return Err(format!("{name}: expected 1–4 different lamps and off_after_ms from 100 to 5000."));
                }
                if !matches!(signal.decode, SignalDecode::Selector { byte_index: 0, byte_length: 1, .. }) {
                    return Err(format!("{name}: lamps need a selector decoder for byte 0."));
                }
                for lamp in signals {
                    match p.signals.get(lamp) {
                        Some(s) if s.kind == SignalKind::Digital && (s.enabled || !signal.enabled) => {}
                        // The parent can define it. The loader checks the merged profile.
                        None if p.extends.is_some() => {}
                        _ => return Err(format!("{name}: expected an enabled digital input for the lamp {lamp}.")),
                    }
                }
            }
        }
    }
    Ok(())
}

/// True for a VIN, a serial number or a workshop code. People share scans and logs, and a
/// control never uses these values.
pub(crate) fn identifies_car(did: &str, payload: &[u8]) -> bool {
    // Tester fingerprint, VW Group production ID, ECU serial number, VIN and workshop code.
    const PRIVATE_DIDS: [&str; 6] = ["F15A", "F15B", "F17C", "F18C", "F190", "F198"];
    let vin_character =
        |b: &u8| (b.is_ascii_uppercase() || b.is_ascii_digit()) && !b"IOQ".contains(b);
    PRIVATE_DIDS.contains(&did) || payload.windows(17).any(|w| w.iter().all(vin_character))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_combined_read_stays_a_small_read_without_private_data() {
        let read = |tx: &str, rx: &str, id: &str, expected_frames| CombinedRead {
            tx: tx.into(), rx: rx.into(), id: id.into(), expected_frames,
        };
        let brake = read("713", "77D", "1810", 2);
        let steering = read("712", "77C", "1812", 1);
        let accelerator = read("7E0", "7E8", "F449", 1);
        let gear = read("7E1", "7E9", "3809", 1);
        let old_steering = read("712", "77C", "180B", 1);
        let (left, right) = (read("74A", "7B4", "1813", 1), read("74B", "7B5", "1813", 1));
        assert!(combined("700", &[brake.clone(), steering.clone(), accelerator.clone()]).is_ok());
        assert!(combined("700", &[steering.clone(), old_steering.clone()]).is_ok());
        assert!(combined("700", &[gear.clone(), left, right]).is_ok(), "one ID can come from two modules");
        for (tx, reads) in [
            ("7DF", vec![steering.clone()]),
            ("123", vec![steering.clone()]),
            ("700", vec![]),
            ("700", vec![brake.clone(), steering.clone(), accelerator, gear]),
            ("700", vec![steering.clone(), read("7E0", "7E8", "f190", 1)]),
            ("700", vec![steering.clone(), old_steering, brake.clone()]),
            ("700", vec![steering.clone(), steering.clone()]),
            ("700", vec![brake, read("712", "77C", "1812", 0)]),
            ("700", vec![read("712", "77C", "1812\r", 1)]),
            ("6B4", vec![read("6B4", "694", "D434", 1)]),
            ("700", vec![read("6B4", "694", "D434", 1)]),
            ("6F1:12", vec![read("6F1:12", "612:F1", "D434", 1)]),
        ] {
            assert!(combined(tx, &reads).is_err(), "{tx} {reads:?}");
        }
    }
    #[test]
    fn only_bounded_diagnostic_reads_are_accepted() {
        for (tx, rx, service, id, frames) in [
            ("712", "77C", "00", "180B", 1),
            ("712", "77C", "22", "180B00", 1),
            ("712", "77C", "22", "180B", 16),
            ("712", "77C\r", "22", "180B", 1),
            ("123", "77C", "22", "180B", 1),
            ("1FF", "77C", "22", "180B", 1),
            ("800", "77C", "22", "180B", 1),
            ("0FDA10F1", "18DAF110", "22", "180B", 1),
            ("6F1:12", "612", "22", "180B", 1),
            ("6F1", "612:F1", "22", "180B", 1),
            ("6F1:1", "612:F1", "22", "180B", 1),
            ("6F1:12", "612:F1\r", "22", "180B", 1),
            ("6F1:+2", "612:F1", "22", "180B", 1),
            ("6F1:12", "6F1:F1", "22", "180B", 1),
            ("6F1:12", "612:F1", "2E", "180B", 1),
            ("7E0:12", "7E8:F1", "01", "49", 1),
            ("17FC0076", "17FE0076", "01", "49", 1),
            ("712", "800", "22", "180B", 1),
            ("712", "712", "22", "180B", 1),
            ("7DF", "7E8", "22", "180B", 1),
            ("7E0", "7DF", "22", "180B", 1),
            ("70E", "778", "2E", "1943", 1),
            ("70E", "778", "2F", "1943", 1),
            ("70E", "778", "31", "1943", 1),
            ("712", "77C", "01", "49", 1),
            ("7E0", "7E8", "01", "49\n", 1),
            ("7DF", "7E8", "09", "02", 0),
            ("7E0", "7E8", "21", "0102", 1),
            ("18DB33F1", "18DAF110", "22", "180B", 1),
            ("28DA10F1", "18DAF110", "22", "180B", 1),
            ("18DA10F1", "7E8", "22", "180B", 1),
            ("18DA10F1", "18DA10F1", "22", "180B", 1),
            ("18DA10F1", "18DAF128", "01", "49", 1),
        ] {
            assert!(read(tx, rx, service, id, frames).is_err());
        }
        assert!(read("7E0", "7E8", "01", "49", 1).is_ok());
        assert!(read("712", "77c", "22", "180b", 1).is_ok());
        assert!(read("70e", "778", "22", "1943", 0).is_ok());
        assert!(read("7e1", "7e9", "22", "3809", 1).is_ok());
        assert!(read("726", "72e", "22", "1234", 2).is_ok());
        assert!(read("7C0", "7C8", "22", "0010", 1).is_ok());
        assert!(read("7B0", "7B8", "21", "47", 1).is_ok());
        assert!(read("18DA10F1", "18DAF110", "01", "49", 1).is_ok());
        assert!(read("18da10f1", "18daf110", "22", "f187", 0).is_ok());
        assert!(read("18DA28F1", "18DAF128", "21", "01", 2).is_ok());
        // BMW, Toyota, Mercedes, Peugeot, General Motors and the VW Group.
        for (tx, rx) in [("6F1:12", "612:f1"), ("750:0F", "758:0F"), ("61A", "483"), ("6B4", "694"), ("24B", "64B"), ("17FC0076", "17FE0076")] {
            assert_eq!(read(tx, rx, "22", "F150", 0), Ok(()));
        }
        assert!(filters("18DAF110", "1FFFFFFF").is_ok());
        assert!(filters("6F1:12", "").is_err());
        assert!(filters("18DAF110", "7FF").is_err());
        assert!(filters("20000000", "1FFFFFFF").is_err());

        let base: VehicleProfile = serde_json::from_str(include_str!(
            "../../../profiles/vag/mqb_base.json"
        ))
        .unwrap();
        for (byte_length, bit_shift, bit_length, signed, no_reading, expect_ok) in [
            (2, 0, Some(12), true, None, true),
            (2, 4, Some(12), false, None, true),
            (2, 5, Some(12), false, None, false),
            (2, 2, None, false, None, false),
            (1, 0, Some(1), true, None, false),
            (1, 0, Some(1), false, None, true),
            (2, 0, None, true, Some(0x7FFF), true),
            // A signed field never holds this value, so the app would use the wrong reading.
            (2, 0, None, true, Some(0xFFFF), false),
        ] {
            let mut p = base.clone();
            let sig = p.signals.get_mut("accelerator").unwrap();
            sig.decode = SignalDecode::Numeric {
                byte_offset: 0,
                byte_length,
                bit_shift,
                bit_length,
                signed,
                endian: super::super::schema::Endianness::Big,
                scale: 1.0,
                bias: 0.0,
                sign_byte_index: None,
                sign_negative_val: 1,
                no_reading,
            };
            assert_eq!(profile(&p).is_ok(), expect_ok);
        }
        assert!(filters("123", "70\r").is_err());
        for (timing, timeout) in [("ATAT2\r", "19"), ("ATAT2", "1\n")] {
            assert!(transport(&TransportConfig {
                adaptive_timing: timing.into(),
                st_timeout_hex: timeout.into(),
                ..Default::default()
            })
            .is_err());
        }
    }
}
