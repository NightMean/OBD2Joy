/// Parse a single raw 11-bit or 29-bit CAN frame line from ELM327 ATMA (with ATH1 + ATS0 + ATCAF0).
/// Example 11-bit: `08601F4000000000000` -> `("086", [0x01, 0xF4, 0, 0, 0, 0, 0, 0])`
pub fn parse_raw_can_line(line: &str) -> Option<(String, Vec<u8>)> {
    let cleaned: String = line
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_ascii_uppercase();

    // 11-bit CAN ID = 3 hex chars + 1..8 data bytes (2..16 hex chars) => total 5..19 chars
    // 29-bit CAN ID = 8 hex chars + 1..8 data bytes (2..16 hex chars) => total 10..24 chars
    let id_len = if cleaned.len() >= 5 && cleaned.len() <= 19 && (cleaned.len() - 3).is_multiple_of(2) {
        3
    } else if cleaned.len() >= 10 && cleaned.len() <= 24 && (cleaned.len() - 8).is_multiple_of(2) {
        8
    } else {
        return None;
    };

    if !cleaned.is_ascii() {
        return None;
    }
    let (can_id, hex_data) = cleaned.split_at(id_len);
    if !can_id.bytes().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let data = hex::decode(hex_data).ok()?;
    Some((can_id.to_string(), data))
}

/// Reassemble an ISO-TP CAN response with ATH1 + ATS0 enabled.
/// Strips leading `7F <SID> 78` (NRC ResponsePending) frames before reassembly.
pub fn parse_isotp_uds_response(
    lines: &[String],
    rx_header: &str,
    id_hex: &str,
    pos_sid: u8,
) -> Option<Vec<u8>> {
    let rx_header = rx_header.trim().to_ascii_uppercase();
    // With a module number, this byte comes first in each frame.
    let (rx_target, unit) = match rx_header.split_once(':') {
        Some((id, unit)) => (id, Some(u8::from_str_radix(unit, 16).ok()?)),
        None => (rx_header.as_str(), None),
    };
    let id_bytes = hex::decode(id_hex.trim()).ok()?;
    let id_len = if rx_target.len() == 8 { 8 } else { 3 };

    let mut frames: Vec<Vec<u8>> = Vec::new();
    for line in lines {
        let cleaned: String = line
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_ascii_uppercase();
        if !cleaned.is_ascii() || cleaned.len() < id_len + 2 {
            continue;
        }
        let can_id = &cleaned[..id_len];
        if !rx_target.is_empty() && can_id != rx_target {
            continue;
        }
        let mut frame = hex::decode(&cleaned[id_len..]).ok()?;
        if let Some(unit) = unit {
            if frame.len() < 2 || frame.remove(0) != unit {
                continue;
            }
        }
        frames.push(frame);
    }

    if frames.is_empty() {
        return None;
    }

    // Strip leading NRC 0x78 (ResponsePending) frames (common on VAG ABS 0x03)
    let mut start_idx = 0;
    while start_idx < frames.len() {
        let f = &frames[start_idx];
        if (f[0] & 0xF0) == 0 && f.len() >= 4 && f[1] == 0x7F && f[3] == 0x78 {
            start_idx += 1;
        } else {
            break;
        }
    }
    let frames = &frames[start_idx..];
    if frames.is_empty() {
        return None;
    }

    let first = &frames[0];
    let pci_type = (first[0] & 0xF0) >> 4;
    let mut payload = Vec::new();

    match pci_type {
        0 => {
            // Single Frame: lower nibble is length
            let length = (first[0] & 0x0F) as usize;
            payload.extend_from_slice(first.get(1..1 + length)?);
        }
        1 => {
            // First Frame: 12-bit length across bytes 0..1
            if first.len() < 2 {
                return None;
            }
            let total_len = (((first[0] & 0x0F) as usize) << 8) | (first[1] as usize);
            payload.extend_from_slice(&first[2..]);
            // Some profiles intentionally request only the first frame.
            // Never join later bytes across a missing or out-of-order frame.
            for (index, cf) in frames.iter().enumerate().skip(1) {
                if payload.len() >= total_len {
                    break;
                }
                if cf.len() < 2 || cf[0] != (0x20 | (index as u8 & 0x0F)) {
                    return None;
                }
                payload.extend_from_slice(&cf[1..]);
            }
            if payload.len() > total_len {
                payload.truncate(total_len);
            }
        }
        _ => return None,
    }

    let header_len = 1 + id_bytes.len();
    if payload.len() < header_len {
        return None;
    }
    if payload[0] == 0x7F {
        return None;
    }
    if payload[0] != pos_sid || payload[1..header_len] != id_bytes[..] {
        return None;
    }

    Some(payload[header_len..].to_vec())
}

/// Split the data of one module at the IDs after the first one. `None` if an ID is missing, or if
/// the split is not certain because a value contains the same bytes as an ID.
pub fn split_values(data: &[u8], later_ids: &[&str]) -> Option<Vec<Vec<u8>>> {
    fn splits(data: &[u8], ids: &[Vec<u8>]) -> Vec<Vec<Vec<u8>>> {
        let Some((id, rest)) = ids.split_first() else {
            return if data.is_empty() { vec![] } else { vec![vec![data.to_vec()]] };
        };
        (1..data.len())
            .filter(|&at| data[at..].starts_with(id))
            .flat_map(|at| splits(&data[at + id.len()..], rest).into_iter().map(move |mut values| {
                values.insert(0, data[..at].to_vec());
                values
            }))
            .collect()
    }
    let ids = later_ids.iter().map(hex::decode).collect::<Result<Vec<_>, _>>().ok()?;
    let mut found = splits(data, &ids);
    if found.len() == 1 { found.pop() } else { None }
}

/// Extract a clean 17-character ASCII VIN from Mode 09 PID 02 payload bytes.
/// Mode 09 PID 02 usually begins with a 1-byte message count (`0x01`) followed by 17 ASCII bytes.
pub fn parse_vin_payload(payload: &[u8]) -> Option<String> {
    let slice = if payload.len() >= 18 && payload[0] == 0x01 {
        &payload[1..18]
    } else if payload.len() >= 17 {
        &payload[..17]
    } else {
        return None;
    };

    let vin: String = slice
        .iter()
        .copied()
        .filter(|b| b.is_ascii_alphanumeric())
        .map(|b| (b as char).to_ascii_uppercase())
        .collect();

    if vin.len() == 17 {
        Some(vin)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_service_21_and_29bit_multiframe_responses() {
        // Toyota-style 11-bit Service 21 local ID 47 reply (pos_sid 0x61) with leading NRC 78 stripped.
        let s21 = vec![
            "7B8037F2178".to_string(),
            "7B8056147010203".to_string(),
        ];
        assert_eq!(
            parse_isotp_uds_response(&s21, "7B8", "47", 0x61).unwrap(),
            vec![0x01, 0x02, 0x03]
        );

        // Honda-style 29-bit UDS 22 multi-frame response from 18DAF110.
        let bit29 = vec![
            "18DAF11010096218100008DE".to_string(),
            "18DAF11021010203AAAAAAAA".to_string(),
        ];
        assert_eq!(
            parse_isotp_uds_response(&bit29, "18DAF110", "1810", 0x62).unwrap(),
            vec![0x00, 0x08, 0xDE, 0x01, 0x02, 0x03]
        );
    }

    #[test]
    fn parses_mqb_single_frame_steering_response() {
        let lines = vec!["77C06621812FCD701".to_string()];
        let payload = parse_isotp_uds_response(&lines, "77C", "1812", 0x62).unwrap();
        assert_eq!(payload, vec![0xFC, 0xD7, 0x01]);
        assert!(parse_isotp_uds_response(&["77C0562180BFE05".into()], "77C", "1812", 0x62).is_none());
        for malformed in ["77C06621812FCD7", "77C06621812FCD701F", "77\u{fffd}06621812FCD701"] {
            assert!(parse_isotp_uds_response(&[malformed.into()], "77C", "1812", 0x62).is_none());
        }
    }

    #[test]
    fn strips_abs_nrc_78_and_reassembles_first_frame_brake() {
        // Real VAG MQB ABS 0x03 response: ResponsePending followed by First Frame containing brake bytes
        let lines = super::super::elm327::response_lines(b"77D037F2278\r77D100C6218100008DE\r\r>");
        let payload = parse_isotp_uds_response(&lines, "77D", "1810", 0x62).unwrap();
        assert_eq!(payload, vec![0x00, 0x08, 0xDE]);
    }

    #[test]
    fn reassembles_multiframe_vin_response() {
        // 49 02 01 + "TMBJG7NE0F0123456" (total 20 bytes = 0x14)
        // Frame 1 (FF): 10 14 49 02 01 54 4D 42
        // Frame 2 (CF1): 21 4A 47 37 4E 45 30 46
        // Frame 3 (CF2): 22 30 31 32 33 34 35 36
        let lines = super::super::elm327::response_lines(
            b"7E81014490201544D42\r7E8214A47374E453046\r7E82230313233343536\r>",
        );
        let payload = parse_isotp_uds_response(&lines, "7E8", "02", 0x49).unwrap();
        let vin = parse_vin_payload(&payload).unwrap();
        assert_eq!(vin, "TMBJG7NE0F0123456");
        let mut reordered = lines;
        reordered.swap(1, 2);
        assert!(parse_isotp_uds_response(&reordered, "7E8", "02", 0x49).is_none());
    }

    #[test]
    fn parses_raw_can_frame() {
        assert!(parse_raw_can_line("08\u{fffd}01").is_none());
        let (id, data) = parse_raw_can_line("08601F4000000000000").unwrap();
        assert_eq!(id, "086");
        assert_eq!(data, vec![0x01, 0xF4, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    }
}
