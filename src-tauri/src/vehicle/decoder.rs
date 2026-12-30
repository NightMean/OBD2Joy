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
            bit_shift,
            bit_length,
            signed,
            endian,
            scale,
            bias,
            sign_byte_index,
            sign_negative_val,
            no_reading,
        } => {
            if *byte_length == 0 || *byte_length > 4 {
                return None;
            }
            let end = byte_offset.checked_add(*byte_length)?;
            if payload.len() < end {
                return None;
            }
            let slice = &payload[*byte_offset..end];
            let raw_i64 = decode_int(slice, *endian, *signed, *bit_shift, *bit_length)?;
            if *no_reading == Some(raw_i64) {
                return None;
            }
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

fn decode_int(
    slice: &[u8],
    endian: Endianness,
    signed: bool,
    bit_shift: usize,
    bit_length: Option<usize>,
) -> Option<i64> {
    let total_bits = slice.len().checked_mul(8)?;
    let width = match bit_length {
        Some(bits) => bits,
        None => {
            if bit_shift != 0 {
                return None;
            }
            total_bits
        }
    };
    if width == 0 || (signed && width < 2) || bit_shift.checked_add(width)? > total_bits {
        return None;
    }
    let word: u64 = match (slice.len(), endian) {
        (1, _) => u64::from(slice[0]),
        (2, Endianness::Big) => u64::from(u16::from_be_bytes([slice[0], slice[1]])),
        (2, Endianness::Little) => u64::from(u16::from_le_bytes([slice[0], slice[1]])),
        (3, Endianness::Big) => u64::from(u32::from_be_bytes([0, slice[0], slice[1], slice[2]])),
        (3, Endianness::Little) => u64::from(u32::from_le_bytes([slice[0], slice[1], slice[2], 0])),
        (4, Endianness::Big) => u64::from(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]])),
        (4, Endianness::Little) => {
            u64::from(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
        }
        _ => return None,
    };
    let mask = (1u64 << width) - 1;
    let unsigned = (word >> bit_shift) & mask;
    if signed && (unsigned & (1u64 << (width - 1))) != 0 {
        Some((unsigned as i64) - (1i64 << width))
    } else {
        Some(unsigned as i64)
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
            bit_shift: 0,
            bit_length: None,
            signed: true,
            endian: Endianness::Big,
            scale: -0.1,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
            no_reading: None,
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
            bit_shift: 0,
            bit_length: None,
            signed: true,
            endian: Endianness::Big,
            scale: 0.01,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
            no_reading: None,
        };
        // Verified MQB ABS 1810 pressed: [00, 08, DE] -> 22.70 bar
        let pressed = decode_signal(&[0x00, 0x08, 0xDE], &brake_spec).unwrap();
        assert!(matches!(pressed, DecodedValue::Analog(v) if (v - 22.70).abs() < 1e-6));

        let accel_spec = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 1,
            bit_shift: 0,
            bit_length: None,
            signed: false,
            endian: Endianness::Big,
            scale: 100.0 / 255.0,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
            no_reading: None,
        };
        // Verified MQB 01 49 idle: 0x24 = 36 -> ~14.1176%
        let idle = decode_signal(&[0x24], &accel_spec).unwrap();
        assert!(matches!(idle, DecodedValue::Analog(v) if (v - 14.117647).abs() < 1e-4));
    }

    #[test]
    fn decodes_bit_packed_signed_and_unsigned_values() {
        // Toyota-style 12-bit signed big-endian steering in low 12 bits (upper 4 bits are status flags).
        let toyota_steer = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 2,
            bit_shift: 0,
            bit_length: Some(12),
            signed: true,
            endian: Endianness::Big,
            scale: 1.5,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
            no_reading: None,
        };
        assert_eq!(decode_signal(&[0xAF, 0xFF], &toyota_steer), Some(DecodedValue::Analog(-1.5)));
        assert_eq!(decode_signal(&[0xF7, 0xFF], &toyota_steer), Some(DecodedValue::Analog(2047.0 * 1.5)));
        assert_eq!(decode_signal(&[0x08, 0x00], &toyota_steer), Some(DecodedValue::Analog(-2048.0 * 1.5)));

        // Upper-aligned 12-bit unsigned big-endian (bits 15..4, low 4 bits are flags).
        let upper_12 = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 2,
            bit_shift: 4,
            bit_length: Some(12),
            signed: false,
            endian: Endianness::Big,
            scale: 1.0,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
            no_reading: None,
        };
        assert_eq!(decode_signal(&[0x12, 0x3F], &upper_12), Some(DecodedValue::Analog(0x123 as f64)));

        // Little-endian 14-bit signed value shifted left by 2 bits.
        let le_14 = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 2,
            bit_shift: 2,
            bit_length: Some(14),
            signed: true,
            endian: Endianness::Little,
            scale: 0.1,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
            no_reading: None,
        };
        // -10 in 14-bit two's complement = 0x3FF6; shifted << 2 with low bits 0b11 = 0xFFDB -> LE [0xDB, 0xFF]
        assert!(matches!(
            decode_signal(&[0xDB, 0xFF], &le_14),
            Some(DecodedValue::Analog(v)) if (v - (-1.0)).abs() < 1e-6
        ));

        // 32-bit signed i32::MIN must not overflow.
        let i32_min = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 4,
            bit_shift: 0,
            bit_length: None,
            signed: true,
            endian: Endianness::Big,
            scale: 1.0,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
            no_reading: None,
        };
        assert_eq!(
            decode_signal(&[0x80, 0x00, 0x00, 0x00], &i32_min),
            Some(DecodedValue::Analog(i32::MIN as f64))
        );

        // Out-of-bounds bit window returns None.
        let invalid = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 2,
            bit_shift: 8,
            bit_length: Some(12),
            signed: false,
            endian: Endianness::Big,
            scale: 1.0,
            bias: 0.0,
            sign_byte_index: None,
            sign_negative_val: 1,
            no_reading: None,
        };
        assert_eq!(decode_signal(&[0xFF, 0xFF], &invalid), None);
    }

    #[test]
    fn separate_direction_byte_is_required_when_configured() {
        let spec = SignalDecode::Numeric {
            byte_offset: 0,
            byte_length: 1,
            bit_shift: 0,
            bit_length: None,
            signed: false,
            endian: Endianness::Big,
            scale: 1.0,
            bias: 0.0,
            sign_byte_index: Some(1),
            sign_negative_val: 1,
            no_reading: None,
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
