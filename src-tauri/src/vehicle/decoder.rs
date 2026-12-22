use super::schema::{Endianness, SignalDecode};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum DecodedValue {
    Analog(f64),
    Digital(bool),
    Selector(u16),
    RotaryRaw(u8),
}

/// Decode a raw payload slice according to the signal's `SignalDecode` specification.
pub fn decode_signal(payload: &[u8], spec: &SignalDecode) -> Option<DecodedValue> {
    match spec {
        SignalDecode::Numeric {
            byte_offset,
            byte_length,
            signed,
            endian,
            scale,
            bias,
            sign_byte_index,
            sign_negative_val,
        } => {
            if *byte_length == 0 || *byte_length > 4 {
                return None;
            }
            let end = byte_offset.checked_add(*byte_length)?;
            if payload.len() < end {
                return None;
            }
            let slice = &payload[*byte_offset..end];
            let raw_i64 = decode_int(slice, *endian, *signed)?;
            let mut val = (raw_i64 as f64) * (*scale) + (*bias);
            if let Some(sign_idx) = sign_byte_index {
                if payload.get(*sign_idx)? == sign_negative_val {
                    val = -val;
                }
            }
            val.is_finite().then_some(DecodedValue::Analog(val))
        }
        SignalDecode::Selector {
            byte_index,
            byte_length,
            bit_mask,
            positions,
        } => {
            let end = byte_index.checked_add(*byte_length)?;
            let raw = match payload.get(*byte_index..end)? {
                [byte] => u16::from(*byte),
                [hi, lo] => u16::from_be_bytes([*hi, *lo]),
                _ => return None,
            };
            let code = raw & bit_mask;
            positions
                .iter()
                .any(|p| p.value == code)
                .then_some(DecodedValue::Selector(code))
        }
        SignalDecode::Bitmask {
            byte_index,
            bit_mask,
            active_low,
        } => {
            let byte = *payload.get(*byte_index)?;
            let bit_set = (byte & *bit_mask) != 0;
            let active = if *active_low { !bit_set } else { bit_set };
            Some(DecodedValue::Digital(active))
        }
        SignalDecode::RotaryCounter { byte_index, .. } => {
            let byte = *payload.get(*byte_index)?;
            Some(DecodedValue::RotaryRaw(byte))
        }
    }
}

fn decode_int(slice: &[u8], endian: Endianness, signed: bool) -> Option<i64> {
    match (slice.len(), endian, signed) {
        (1, _, false) => Some(slice[0] as i64),
        (1, _, true) => Some((slice[0] as i8) as i64),
        (2, Endianness::Big, false) => Some(u16::from_be_bytes([slice[0], slice[1]]) as i64),
        (2, Endianness::Big, true) => Some(i16::from_be_bytes([slice[0], slice[1]]) as i64),
        (2, Endianness::Little, false) => Some(u16::from_le_bytes([slice[0], slice[1]]) as i64),
        (2, Endianness::Little, true) => Some(i16::from_le_bytes([slice[0], slice[1]]) as i64),
        (3, Endianness::Big, false) => {
            Some(u32::from_be_bytes([0, slice[0], slice[1], slice[2]]) as i64)
        }
        (3, Endianness::Big, true) => {
            let sign_ext = if slice[0] & 0x80 != 0 { 0xFF } else { 0x00 };
            Some(i32::from_be_bytes([sign_ext, slice[0], slice[1], slice[2]]) as i64)
        }
        (3, Endianness::Little, false) => {
            Some(u32::from_le_bytes([slice[0], slice[1], slice[2], 0]) as i64)
        }
        (3, Endianness::Little, true) => {
            let sign_ext = if slice[2] & 0x80 != 0 { 0xFF } else { 0x00 };
            Some(i32::from_le_bytes([slice[0], slice[1], slice[2], sign_ext]) as i64)
        }
        (4, Endianness::Big, false) => {
            Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]) as i64)
        }
        (4, Endianness::Big, true) => {
            Some(i32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]) as i64)
        }
        (4, Endianness::Little, false) => {
            Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]) as i64)
        }
        (4, Endianness::Little, true) => {
            Some(i32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]) as i64)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_mqb_steering_angle_left_and_right() {
        let spec = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 2,
            signed: true,
            endian: Endianness::Big,
            scale: -0.1,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
        };
        // The third byte is outside the angle field.
        let left = decode_signal(&[0x03, 0x9F, 0x01], &spec).unwrap();
        assert!(matches!(left, DecodedValue::Analog(v) if (v - (-92.7)).abs() < 1e-6));

        let right = decode_signal(&[0xFC, 0xD7, 0x01], &spec).unwrap();
        assert!(matches!(right, DecodedValue::Analog(v) if (v - 80.9).abs() < 1e-6));
    }

    #[test]
    fn decodes_mqb_brake_pressure_and_accelerator() {
        let brake_spec = SignalDecode::Numeric {
            byte_offset: 1,
            byte_length: 2,
            signed: false,
            endian: Endianness::Big,
            scale: 0.01,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
        };
        // Verified MQB ABS 1810 pressed: [00, 08, DE] -> 22.70 bar
        let pressed = decode_signal(&[0x00, 0x08, 0xDE], &brake_spec).unwrap();
        assert!(matches!(pressed, DecodedValue::Analog(v) if (v - 22.70).abs() < 1e-6));

        let accel_spec = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 1,
            signed: false,
            endian: Endianness::Big,
            scale: 100.0 / 255.0,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
        };
        // Verified MQB 01 49 idle: 0x24 = 36 -> ~14.1176%
        let idle = decode_signal(&[0x24], &accel_spec).unwrap();
        assert!(matches!(idle, DecodedValue::Analog(v) if (v - 14.117647).abs() < 1e-4));
    }

    #[test]
    fn separate_direction_byte_is_required_when_configured() {
        let spec = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 1,
            signed: false,
            endian: Endianness::Big,
            scale: 1.0,
            bias: 0.0,
            sign_byte_index: Some(1),
            sign_negative_val: 1,
        };
        assert_eq!(decode_signal(&[30, 1], &spec), Some(DecodedValue::Analog(-30.0)));
        assert_eq!(decode_signal(&[30], &spec), None);
    }

    #[test]
    fn decodes_bitmask_active_high_and_low() {
        let high = SignalDecode::Bitmask {
            byte_index: 0,
            bit_mask: 0x04,
            active_low: false,
        };
        assert_eq!(decode_signal(&[0x04], &high), Some(DecodedValue::Digital(true)));
        assert_eq!(decode_signal(&[0x01], &high), Some(DecodedValue::Digital(false)));

        let low = SignalDecode::Bitmask {
            byte_index: 0,
            bit_mask: 0x04,
            active_low: true,
        };
        assert_eq!(decode_signal(&[0x00], &low), Some(DecodedValue::Digital(true)));
        assert_eq!(decode_signal(&[0x04], &low), Some(DecodedValue::Digital(false)));
    }
}
