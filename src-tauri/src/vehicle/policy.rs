//! One read policy for the catalog checker, local profiles, Developer Tools and the serial boundary.
use super::schema::{
    SignalDecode, SignalKind, SignalSource, TransportConfig, TransportMode, VehicleProfile,
    SUPPORTED_SCHEMA_VERSION,
};

fn hex(value: &str, width: usize) -> bool {
    value.len() == width && value.bytes().all(|c| c.is_ascii_hexdigit())
}

pub fn profile_id(id: &str) -> bool {
    let Some((brand, model)) = id.split_once('/') else {
        return false;
    };
    [brand, model].iter().all(|part| {
        !part.is_empty()
            && part
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_')
    })
}

fn diag_id(value: &str) -> Option<u16> {
    if !hex(value, 3) {
        return None;
    }
    let id = u16::from_str_radix(value, 16).ok()?;
    ((0x700..=0x7FF).contains(&id) && id != 0x7DF).then_some(id)
}

// Allow read-only OBD 01 and UDS 22 over standard 11-bit diagnostic CAN IDs (700–7FF) so new
// vehicles and modules ship as JSON profiles without Rust changes while blocking writes/controls.
pub fn read(tx: &str, rx: &str, service: &str, id: &str, frames: u8) -> Result<(), String> {
    let (Some(tx_id), Some(rx_id)) = (diag_id(tx), diag_id(rx)) else {
        return Err(
            "Expected 3-digit hex diagnostic TX/RX headers in 700–7FF (excluding 7DF).".into(),
        );
    };
    if tx_id == rx_id {
        return Err("Diagnostic TX and RX headers must be different.".into());
    }
    let valid = match service {
        "01" => tx_id == 0x7E0 && rx_id == 0x7E8 && hex(id, 2),
        "22" => hex(id, 4),
        _ => false,
    };
    if !valid || frames > 15 {
        return Err("Expected an OBD 01 read with a one-byte PID on 7E0/7E8 or UDS 22 read with a two-byte DID and 0–15 frames.".into());
    }
    Ok(())
}

pub fn filters(filter: &str, mask: &str) -> Result<(), String> {
    if [filter, mask].iter().any(|v| !v.is_empty() && !hex(v, 3)) {
        return Err("CAN filter and mask must be empty or three hex digits.".into());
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
    for fp in &p.identification.ecu_fingerprints {
        read(&fp.tx, &fp.rx, "22", &fp.did, 0)?;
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
        if signal.enabled {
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
            } => read(tx, rx, service, id, *expected_frames).map_err(|e| format!("{name}: {e}"))?,
            SignalSource::PassiveCan { can_id } => {
                if !hex(can_id, 3) && !hex(can_id, 8) {
                    return Err(format!("{name}: expected a three or eight digit CAN ID."));
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_bounded_diagnostic_reads_are_accepted() {
        for (tx, rx, service, id, frames) in [
            ("712", "77C", "00", "180B", 1),
            ("712", "77C", "22", "180B00", 1),
            ("712", "77C", "22", "180B", 16),
            ("712", "77C\r", "22", "180B", 1),
            ("123", "77C", "22", "180B", 1),
            ("6FF", "77C", "22", "180B", 1),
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
        ] {
            assert!(read(tx, rx, service, id, frames).is_err());
        }
        assert!(read("7E0", "7E8", "01", "49", 1).is_ok());
        assert!(read("712", "77c", "22", "180b", 1).is_ok());
        assert!(read("70e", "778", "22", "1943", 0).is_ok());
        assert!(read("7e1", "7e9", "22", "3809", 1).is_ok());
        assert!(read("726", "72e", "22", "1234", 2).is_ok());
        assert!(read("7C0", "7C8", "22", "0010", 1).is_ok());

        let base: VehicleProfile = serde_json::from_str(include_str!(
            "../../../profiles/generic/obd2_generic.json"
        ))
        .unwrap();
        for (byte_length, bit_shift, bit_length, signed, expect_ok) in [
            (2, 0, Some(12), true, true),
            (2, 4, Some(12), false, true),
            (2, 5, Some(12), false, false),
            (2, 2, None, false, false),
            (1, 0, Some(1), true, false),
            (1, 0, Some(1), false, true),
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
