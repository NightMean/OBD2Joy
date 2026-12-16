#!/usr/bin/env python3
"""
VAG MQB (Skoda Octavia) -> Virtual Xbox 360 Controller via ELM327/Vgate iCar Pro BT 5.0 & ViGEmBus.

Supports:
  1. High-rate prioritized UDS (Service 0x22) polling for steering angle, accelerator, brake,
     and lower-rate polling for HVAC / steering wheel buttons.
  2. Real-time Xbox 360 emulation via ViGEmBus (vgamepad).
  3. Built-in UDS DID discovery & live byte-diff watcher for identifying exact MQB firmware DIDs.
  4. Optional JSON config file override and --dry-run mode (no ViGEmBus required).
"""

from __future__ import annotations

import argparse
import ctypes
import json
import logging
import math
import signal
import sys
import threading
import time
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import serial
import serial.tools.list_ports

try:
    import vgamepad as vg
except ImportError:
    vg = None  # Handled gracefully in --dry-run / --discover modes

from hud import TelemetryHUD, TelemetryState


LOG = logging.getLogger("obd_controller")


# ---------------------------------------------------------------------------
# Configuration Data Structures
# ---------------------------------------------------------------------------

@dataclass
class UDSChannelConfig:
    """Configuration for a UDS 0x22 or OBD-II Mode 01 channel."""
    name: str
    tx_header: str          # 11-bit CAN TX ID, e.g., "712", "7E0", "713", "746"
    rx_header: str          # Expected CAN RX ID, e.g., "77C", "7E8", "77D", "7B0"
    did: str                # 4-hex-char DID (for service="22") or 2-hex-char PID (for service="01")
    service: str = "22"     # "22" (UDS ReadDataByIdentifier) or "01" (OBD-II Mode 01)
    expected_frames: int = 1  # Appended to request to skip ATST wait
    byte_offset: int = 0    # Offset into payload (after 62 <DID> or 41 <PID>)
    byte_length: int = 2    # Number of bytes to read (1 or 2 for analog, N for bitmask)
    signed: bool = False
    endian: str = "big"     # "big" or "little"
    scale: float = 1.0      # Raw * scale + offset
    offset: float = 0.0
    sign_byte_index: Optional[int] = None  # Optional byte index for sign-magnitude DIDs
    sign_negative_val: int = 1             # Value in sign_byte_index that means negative
    enabled: bool = True


@dataclass
class PassiveCANChannel:
    """Configuration for a passive ATMA raw CAN frame signal (non-gateway or tapped CAN)."""
    name: str
    can_id: str             # 11-bit CAN ID (3 hex chars), e.g., "086", "1A0"
    byte_offset: int = 0    # Offset into the 0..8 byte CAN payload
    byte_length: int = 2
    signed: bool = False
    endian: str = "big"     # "big" or "little"
    scale: float = 1.0
    offset: float = 0.0
    sign_byte_index: Optional[int] = None
    sign_negative_val: int = 1
    enabled: bool = False


@dataclass
class RotaryMapping:
    """Maps changes in an encoder/dial byte to momentary Xbox button pulses."""
    channel: str
    byte_index: int
    inc_button: str         # Button pulsed when value increases (e.g., "DPAD_RIGHT")
    dec_button: str         # Button pulsed when value decreases (e.g., "DPAD_LEFT")
    pulse_ms: int = 80
    label: str = ""


@dataclass
class ButtonMapping:
    """Maps a bit in a UDS payload byte (or rotary delta) to an Xbox 360 button."""
    channel: str            # Name of the digital UDS channel (e.g., "hvac_buttons")
    byte_index: int         # Byte index within that DID payload
    bit_mask: int           # Bitmask to test, e.g., 0x01, 0x04
    xbox_button: str        # e.g., "A", "B", "X", "Y", "LB", "RB", "START", "BACK", "DPAD_UP"
    active_low: bool = False
    label: str = ""         # Human-readable label, e.g., "A/C", "AUTO", "SYNC"


@dataclass
class ControllerConfig:
    """Top-level configuration for serial, UDS channels, scaling, and polling."""
    com_port: str = "COM5"
    baud_rate: int = 115200
    serial_timeout_s: float = 0.35
    adaptive_timing: str = "ATAT2"   # ATAT1 (normal) or ATAT2 (aggressive)
    st_timeout_hex: str = "19"       # ATST19 -> 100 ms wait (handles ABS NRC 0x78)
    low_priority_every_n: int = 5    # Poll digital channels every Nth cycle (~100 ms)

    # Steering tuning
    steering_max_deg: float = 180.0  # Lock-to-lock half-range (+/- degrees -> +/- 32767)
    steering_deadzone_deg: float = 2.0
    steering_invert: bool = False

    # Pedal tuning
    accel_min_pct: float = 15.0      # Resting MQB 0149 is ~14.1% (0x24)
    accel_max_pct: float = 85.0      # Full pedal travel
    accel_deadzone_pct: float = 2.0

    brake_min_bar: float = 0.5       # Resting ABS 1810 is ~0.20 bar
    brake_max_bar: float = 35.0      # Hydraulic pressure (bar) for full left trigger (255)
    brake_deadzone_bar: float = 1.5

    # WASD mode thresholds
    wasd_steer_threshold_deg: float = 40.0
    wasd_pedal_threshold: int = 20   # Trigger value (0..255) to press W / S

    # Default MQB UDS channels (verify/adjust with --discover for your exact ECU firmware!)
    # Note: VAG MQB DIDs vary by SW version. Common starting points are provided below.
    steering: UDSChannelConfig = field(default_factory=lambda: UDSChannelConfig(
        name="steering",
        tx_header="712",    # 0x44 Power Steering
        rx_header="77C",
        did="180B",         # Verified MQB 5Q0 G85 steering angle (2-byte signed BE * -0.1 deg)
        expected_frames=1,
        byte_offset=0,
        byte_length=2,
        signed=True,
        endian="big",
        scale=-0.1,         # VAG positive = left; invert so left = negative (CCW / SteerX < 0)
        offset=0.0,
    ))
    accelerator: UDSChannelConfig = field(default_factory=lambda: UDSChannelConfig(
        name="accelerator",
        tx_header="7E0",    # 0x01 Engine ECU
        rx_header="7E8",
        did="49",           # OBD-II Mode 01 PID 49 (Accel Pedal Pos D) - universal on MQB
        service="01",
        expected_frames=1,
        byte_offset=0,
        byte_length=1,
        signed=False,
        endian="big",
        scale=100.0 / 255.0,
        offset=0.0,
    ))
    brake: UDSChannelConfig = field(default_factory=lambda: UDSChannelConfig(
        name="brake",
        tx_header="713",    # 0x03 ABS / ESC
        rx_header="77D",
        did="1810",         # Verified on MQB 5Q0 ABS (3 bytes in FF: [00, hi, lo] * 0.01 bar)
        expected_frames=1,  # First frame already contains the 3 pressure bytes
        byte_offset=1,
        byte_length=2,
        signed=False,
        endian="big",
        scale=0.01,
        offset=0.0,
    ))

    digital_channels: List[UDSChannelConfig] = field(default_factory=lambda: [
        UDSChannelConfig(
            name="hvac_buttons",
            tx_header="746",    # 0x08 Auto HVAC (Climatronic)
            rx_header="7B0",
            did="2010",         # Verify exact button bitmask DID with --discover
            expected_frames=1,
            byte_offset=0,
            byte_length=4,
            enabled=False,      # Disabled until verified via --discover
        ),
        UDSChannelConfig(
            name="mfsw_buttons",
            tx_header="714",    # 0x16 Steering Column / 0x19 Gateway (710/77A)
            rx_header="77E",
            did="2201",         # Verify exact MFSW DID with --discover
            expected_frames=1,
            byte_offset=0,
            byte_length=4,
            enabled=False,      # Disabled until verified via --discover
        ),
    ])

    button_mappings: List[ButtonMapping] = field(default_factory=lambda: [
        ButtonMapping("hvac_buttons", 0, 0x01, "A", label="A/C"),
        ButtonMapping("hvac_buttons", 0, 0x02, "B", label="AUTO"),
        ButtonMapping("hvac_buttons", 0, 0x04, "X", label="SYNC"),
        ButtonMapping("hvac_buttons", 0, 0x08, "Y", label="MAX DEFROST"),
        ButtonMapping("hvac_buttons", 1, 0x01, "LB", label="SEAT HEAT L"),
        ButtonMapping("hvac_buttons", 1, 0x02, "RB", label="SEAT HEAT R"),
        ButtonMapping("hvac_buttons", 2, 0x01, "DPAD_UP", label="FAN +"),
        ButtonMapping("hvac_buttons", 2, 0x02, "DPAD_DOWN", label="FAN -"),
        ButtonMapping("hvac_buttons", 2, 0x04, "START", label="MENU / SETUP"),
        ButtonMapping("hvac_buttons", 2, 0x08, "BACK", label="OFF"),
    ])

    rotary_mappings: List[RotaryMapping] = field(default_factory=list)

    # Passive CAN (ATMA) settings for non-gateway cars or tapped internal CAN buses
    passive_can_filter: str = ""    # Optional ATCF 3-hex-char hardware filter (e.g. "080")
    passive_can_mask: str = ""      # Optional ATCM 3-hex-char hardware mask (e.g. "7F0")
    passive_steering: PassiveCANChannel = field(default_factory=lambda: PassiveCANChannel(
        name="steering", can_id="086", byte_offset=0, byte_length=2, signed=True, scale=0.1, enabled=False
    ))
    passive_accelerator: PassiveCANChannel = field(default_factory=lambda: PassiveCANChannel(
        name="accelerator", can_id="101", byte_offset=0, byte_length=1, signed=False, scale=100.0 / 255.0, enabled=False
    ))
    passive_brake: PassiveCANChannel = field(default_factory=lambda: PassiveCANChannel(
        name="brake", can_id="106", byte_offset=0, byte_length=2, signed=False, scale=0.01, enabled=False
    ))
    passive_digital_channels: List[PassiveCANChannel] = field(default_factory=list)


def load_config(path: Optional[Path]) -> ControllerConfig:
    """Load ControllerConfig from JSON file if provided, else return defaults."""
    cfg = ControllerConfig()
    if path is None:
        return cfg
    data = json.loads(path.read_text(encoding="utf-8"))
    for key in (
        "com_port", "baud_rate", "serial_timeout_s", "adaptive_timing",
        "st_timeout_hex", "low_priority_every_n", "steering_max_deg",
        "steering_deadzone_deg", "steering_invert", "accel_min_pct",
        "accel_max_pct", "accel_deadzone_pct", "brake_min_bar",
        "brake_max_bar", "brake_deadzone_bar", "wasd_steer_threshold_deg",
        "wasd_pedal_threshold", "passive_can_filter", "passive_can_mask",
    ):
        if key in data:
            setattr(cfg, key, data[key])
    if "steering" in data:
        cfg.steering = UDSChannelConfig(**data["steering"])
    if "accelerator" in data:
        cfg.accelerator = UDSChannelConfig(**data["accelerator"])
    if "brake" in data:
        cfg.brake = UDSChannelConfig(**data["brake"])
    if "digital_channels" in data:
        cfg.digital_channels = [UDSChannelConfig(**ch) for ch in data["digital_channels"]]
    if "button_mappings" in data:
        cfg.button_mappings = [ButtonMapping(**bm) for bm in data["button_mappings"]]
    if "rotary_mappings" in data:
        cfg.rotary_mappings = [RotaryMapping(**rm) for rm in data["rotary_mappings"]]
    if "passive_steering" in data:
        cfg.passive_steering = PassiveCANChannel(**data["passive_steering"])
    if "passive_accelerator" in data:
        cfg.passive_accelerator = PassiveCANChannel(**data["passive_accelerator"])
    if "passive_brake" in data:
        cfg.passive_brake = PassiveCANChannel(**data["passive_brake"])
    if "passive_digital_channels" in data:
        cfg.passive_digital_channels = [PassiveCANChannel(**ch) for ch in data["passive_digital_channels"]]
    return cfg


def save_example_config(path: Path) -> None:
    """Write the default configuration to a JSON file for easy customization."""
    cfg = ControllerConfig()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(asdict(cfg), indent=2), encoding="utf-8")


# ---------------------------------------------------------------------------
# ELM327 / Vgate iCar Pro Transport & ISO-TP Parser
# ---------------------------------------------------------------------------

class ELM327Connection:
    """Low-latency pyserial wrapper for ELM327 / Vgate iCar Pro BT 5.0 (SPP)."""

    ERROR_TOKENS = ("NO DATA", "ERROR", "UNABLE TO CONNECT", "STOPPED", "CAN ERROR", "?")

    def __init__(self, port: str, baud_rate: int = 115200, timeout: float = 0.25) -> None:
        self.port = port
        self.baud_rate = baud_rate
        self.timeout = timeout
        self._ser: Optional[serial.Serial] = None
        self._current_header: Optional[str] = None
        self._current_rx_header: Optional[str] = None
        self._monitoring: bool = False

    def connect(self, adaptive_timing: str = "ATAT2", st_timeout_hex: str = "0A") -> None:
        """Open serial port and initialize ELM327 for 11-bit 500 kbps CAN with headers."""
        LOG.info("Opening %s at %d baud...", self.port, self.baud_rate)
        self._ser = serial.Serial(
            port=self.port,
            baudrate=self.baud_rate,
            timeout=self.timeout,
            write_timeout=self.timeout,
        )
        # Flush any stale bytes from Bluetooth SPP buffer
        self._ser.reset_input_buffer()
        self._ser.reset_output_buffer()

        init_cmds = [
            ("ATZ", 1.0),       # Reset adapter (needs longer wait)
            ("ATE0", 0.1),      # Echo off
            ("ATL0", 0.1),      # Linefeeds off
            ("ATS0", 0.1),      # Spaces off (compact hex frames)
            ("ATH1", 0.1),      # Headers on (e.g., 77C..., 7E8...)
            ("ATSP6", 0.1),     # ISO 15765-4 CAN (11-bit, 500 kbps)
            ("ATCAF1", 0.1),    # CAN Auto Formatting on
            (adaptive_timing, 0.1),
            (f"ATST{st_timeout_hex}", 0.1),
        ]
        for cmd, delay in init_cmds:
            resp = self.send_command(cmd, extra_wait=delay)
            LOG.debug("%s -> %s", cmd, resp)

        self._current_header = None
        self._current_rx_header = None
        LOG.info("ELM327 initialized (ISO 15765-4 11-bit 500 kbps).")

    def close(self) -> None:
        if self._ser and self._ser.is_open:
            try:
                if self._monitoring:
                    self.stop_passive_monitor()
                self.send_command("ATPC", extra_wait=0.05)  # Close protocol cleanly
            except Exception:
                pass
            self._ser.close()
            LOG.info("Closed serial port %s.", self.port)

    def start_passive_monitor(self, can_filter: str = "", can_mask: str = "") -> None:
        """Configure ELM327 for raw CAN frame streaming (ATCAF0 + ATMA)."""
        if not self._ser or not self._ser.is_open:
            raise RuntimeError("Serial port is not open")
        self.send_command("ATCAF0", extra_wait=0.05)
        self.send_command("ATAL", extra_wait=0.05)
        if can_mask.strip():
            self.send_command(f"ATCM{can_mask.strip().upper()}", extra_wait=0.05)
        if can_filter.strip():
            self.send_command(f"ATCF{can_filter.strip().upper()}", extra_wait=0.05)
        self._ser.reset_input_buffer()
        self._ser.write(b"ATMA\r")
        self._monitoring = True
        LOG.info("Started passive CAN monitor (ATMA, filter=%s, mask=%s).", can_filter or "none", can_mask or "none")

    def stop_passive_monitor(self) -> None:
        """Interrupt active ATMA streaming and return to '>' prompt."""
        if not self._ser or not self._ser.is_open or not self._monitoring:
            return
        self._ser.write(b"\r")
        time.sleep(0.08)
        self._ser.read_until(b">")
        self._ser.reset_input_buffer()
        self._monitoring = False

    def read_passive_frame(self) -> Optional[Tuple[str, bytes]]:
        """Read one raw CAN frame line from an active ATMA stream."""
        if not self._ser or not self._ser.is_open:
            raise RuntimeError("Serial port is not open")
        raw = self._ser.read_until(b"\r")
        if not raw:
            return None
        line = raw.decode("ascii", errors="ignore").strip()
        if not line:
            return None
        upper = line.upper()
        if "BUFFER FULL" in upper or "STOPPED" in upper or ">" in upper:
            LOG.debug("ATMA interrupted (%s); restarting...", line)
            self._ser.reset_input_buffer()
            self._ser.write(b"ATMA\r")
            return None
        return parse_raw_can_line(line)

    def send_command(self, cmd: str, extra_wait: float = 0.0) -> List[str]:
        """Send an AT or OBD/UDS command and read until the '>' prompt."""
        if not self._ser or not self._ser.is_open:
            raise RuntimeError("Serial port is not open")

        self._ser.reset_input_buffer()
        self._ser.write(f"{cmd}\r".encode("ascii"))
        if extra_wait > 0:
            time.sleep(extra_wait)

        buf = bytearray()
        deadline = time.monotonic() + max(self.timeout, extra_wait + 0.15)
        while time.monotonic() < deadline:
            chunk = self._ser.read_until(b">")
            if chunk:
                buf.extend(chunk)
                if b">" in chunk:
                    break

        text = buf.decode("ascii", errors="ignore").replace(">", "").strip()
        if not text:
            return []
        lines = [line.strip() for line in text.splitlines() if line.strip()]
        return lines

    def set_header(self, tx_header: str, rx_header: Optional[str] = None) -> None:
        """Set CAN TX header and RX filter only if they differ from cached values."""
        tx_norm = tx_header.upper().strip()
        if tx_norm != self._current_header:
            resp = self.send_command(f"ATSH{tx_norm}")
            if not any("OK" in r.upper() for r in resp):
                LOG.warning("Unexpected ATSH%s response: %s", tx_norm, resp)
            self._current_header = tx_norm

        if rx_header:
            rx_norm = rx_header.upper().strip()
            if rx_norm != self._current_rx_header:
                resp = self.send_command(f"ATCRA{rx_norm}")
                if not any("OK" in r.upper() for r in resp):
                    LOG.warning("Unexpected ATCRA%s response: %s", rx_norm, resp)
                self._current_rx_header = rx_norm

    def read_uds_did(
        self,
        tx_header: str,
        rx_header: str,
        did: str,
        expected_frames: int = 1,
        service: str = "22",
    ) -> Optional[bytes]:
        """
        Send UDS Service 0x22 or OBD-II Mode 01 and parse the ISO-TP payload.

        Appends `expected_frames` (e.g. `2218121` or `01491`) so ELM327 returns
        immediately after receiving N frames without waiting for ATST timeout.
        Returns the payload bytes (after `62 <DID>` or `41 <PID>`), or None.
        """
        self.set_header(tx_header, rx_header)
        svc_clean = service.upper().strip()
        did_clean = did.upper().replace(" ", "")
        expected_len = 4 if svc_clean == "22" else 2
        if len(did_clean) != expected_len:
            raise ValueError(f"Service {svc_clean} requires {expected_len} hex chars, got {did!r}")

        frame_suffix = str(expected_frames) if expected_frames > 0 else ""
        cmd = f"{svc_clean}{did_clean}{frame_suffix}"
        lines = self.send_command(cmd)
        if not lines:
            return None

        if any(any(tok in line.upper() for tok in self.ERROR_TOKENS) for line in lines):
            return None

        expected_pos_sid = (int(svc_clean, 16) + 0x40) & 0xFF
        return parse_isotp_uds_response(
            lines, rx_header=rx_header, did_hex=did_clean, pos_sid=expected_pos_sid
        )


def parse_raw_can_line(line: str) -> Optional[Tuple[str, bytes]]:
    """
    Parse a single raw 11-bit CAN frame from ELM327 ATMA (with ATH1 + ATS0 + ATCAF0).

    Example:
      08601F4000000000000 -> ("086", b"\\x01\\xf4\\x00\\x00\\x00\\x00\\x00\\x00")
    """
    cleaned = line.replace(" ", "").upper()
    if len(cleaned) < 5 or len(cleaned) > 19:
        return None
    can_id = cleaned[:3]
    hex_data = cleaned[3:]
    if len(hex_data) % 2 != 0:
        return None
    try:
        int(can_id, 16)
        data = bytes.fromhex(hex_data)
    except ValueError:
        return None
    return can_id, data


def parse_isotp_uds_response(
    lines: Sequence[str],
    rx_header: str,
    did_hex: str,
    pos_sid: int = 0x62,
) -> Optional[bytes]:
    """
    Reassemble an ISO-TP CAN response with ATH1 + ATS0 enabled.

    Example single-frame line:
      77C0562181201F4
      ^^^           -> 11-bit CAN ID (3 hex chars)
         ^^         -> PCI byte (05 = single frame, 5 bytes follow)
           ^^^^^^   -> 62 18 12 (positive response for DID 1812)
                 ^^^^ -> 2-byte payload (01 F4)

    Example multi-frame lines:
      7B0100A6220101122
      7B021334455660000
    """
    rx_target = rx_header.upper().strip()
    did_bytes = bytes.fromhex(did_hex)

    # Filter lines matching the expected RX CAN ID
    frames: List[bytes] = []
    for line in lines:
        cleaned = line.replace(" ", "").upper()
        if len(cleaned) < 5:
            continue
        can_id = cleaned[:3]
        if rx_target and can_id != rx_target:
            continue
        hex_body = cleaned[3:]
        if len(hex_body) % 2 != 0:
            hex_body = hex_body[:-1]
        try:
            frames.append(bytes.fromhex(hex_body))
        except ValueError:
            continue

    if not frames:
        return None

    # Skip any NRC 0x78 (ResponsePending) frames at the start
    while frames and (frames[0][0] & 0xF0) == 0 and len(frames[0]) >= 4:
        if frames[0][1] == 0x7F and frames[0][3] == 0x78:
            frames.pop(0)
        else:
            break
    if not frames:
        return None

    # Reassemble ISO-TP PCI
    payload = bytearray()
    first = frames[0]
    pci_type = (first[0] & 0xF0) >> 4

    if pci_type == 0:
        # Single Frame: lower nibble is length
        length = first[0] & 0x0F
        payload.extend(first[1 : 1 + length])
    elif pci_type == 1:
        # First Frame: 12-bit length across bytes 0..1
        total_len = ((first[0] & 0x0F) << 8) | first[1]
        payload.extend(first[2:])
        for cf in frames[1:]:
            if (cf[0] & 0xF0) == 0x20:
                payload.extend(cf[1:])
        payload = payload[:total_len]
    else:
        return None

    # Validate positive response: pos_sid (0x62 or 0x41) + DID/PID bytes
    header_len = 1 + len(did_bytes)
    if len(payload) < header_len:
        return None
    if payload[0] == 0x7F:
        # Negative Response: 7F <SID> <NRC>
        return None
    if payload[0] != pos_sid or payload[1:header_len] != did_bytes:
        return None

    return bytes(payload[header_len:])


# ---------------------------------------------------------------------------
# Signal Decoding & Controller Mapping
# ---------------------------------------------------------------------------

def decode_numeric(payload: bytes, ch: Any) -> Optional[float]:
    """Extract and scale a numeric value from a UDS DID payload."""
    end = ch.byte_offset + ch.byte_length
    if len(payload) < end:
        return None
    raw_slice = payload[ch.byte_offset:end]
    raw_int = int.from_bytes(raw_slice, byteorder=ch.endian, signed=ch.signed)
    val = raw_int * ch.scale + ch.offset
    if ch.sign_byte_index is not None and ch.sign_byte_index < len(payload):
        if payload[ch.sign_byte_index] == ch.sign_negative_val:
            val = -val
    return val


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def map_steering_to_xinput(
    angle_deg: float,
    max_deg: float,
    deadzone_deg: float,
    invert: bool = False,
) -> int:
    """Map steering angle in degrees to XInput left_joystick_x (-32768..32767)."""
    if abs(angle_deg) <= deadzone_deg:
        return 0
    sign = -1.0 if angle_deg < 0 else 1.0
    effective = abs(angle_deg) - deadzone_deg
    span = max(1e-6, max_deg - deadzone_deg)
    norm = clamp(effective / span, 0.0, 1.0) * sign
    if invert:
        norm = -norm
    return int(round(clamp(norm * 32767.0, -32768.0, 32767.0)))


def map_pedal_to_trigger(value: float, min_val: float, max_val: float, deadzone: float) -> int:
    """Map pedal travel (%) or brake pressure (bar) to XInput trigger (0..255)."""
    if value <= min_val + deadzone:
        return 0
    span = max(1e-6, max_val - (min_val + deadzone))
    norm = clamp((value - (min_val + deadzone)) / span, 0.0, 1.0)
    return int(round(norm * 255.0))


class VirtualXboxController:
    """Thin wrapper around vgamepad.VX360Gamepad with dry-run support."""

    BUTTON_MAP: Dict[str, int] = {}

    def __init__(self, dry_run: bool = False) -> None:
        self.dry_run = dry_run
        self._pad = None
        if not dry_run:
            if vg is None:
                raise RuntimeError(
                    "vgamepad is not installed. Install with: pip install vgamepad"
                )
            self._pad = vg.VX360Gamepad()
            self.BUTTON_MAP = {
                "A": vg.XUSB_BUTTON.XUSB_GAMEPAD_A,
                "B": vg.XUSB_BUTTON.XUSB_GAMEPAD_B,
                "X": vg.XUSB_BUTTON.XUSB_GAMEPAD_X,
                "Y": vg.XUSB_BUTTON.XUSB_GAMEPAD_Y,
                "LB": vg.XUSB_BUTTON.XUSB_GAMEPAD_LEFT_SHOULDER,
                "RB": vg.XUSB_BUTTON.XUSB_GAMEPAD_RIGHT_SHOULDER,
                "START": vg.XUSB_BUTTON.XUSB_GAMEPAD_START,
                "BACK": vg.XUSB_BUTTON.XUSB_GAMEPAD_BACK,
                "LS": vg.XUSB_BUTTON.XUSB_GAMEPAD_LEFT_THUMB,
                "RS": vg.XUSB_BUTTON.XUSB_GAMEPAD_RIGHT_THUMB,
                "DPAD_UP": vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_UP,
                "DPAD_DOWN": vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_DOWN,
                "DPAD_LEFT": vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_LEFT,
                "DPAD_RIGHT": vg.XUSB_BUTTON.XUSB_GAMEPAD_DPAD_RIGHT,
            }
        else:
            self.BUTTON_MAP = {k: i for i, k in enumerate((
                "A", "B", "X", "Y", "LB", "RB", "START", "BACK",
                "LS", "RS", "DPAD_UP", "DPAD_DOWN", "DPAD_LEFT", "DPAD_RIGHT",
            ))}

        self._pressed: set[str] = set()

    def set_axes(self, steer_x: int, left_trigger: int, right_trigger: int) -> None:
        if self._pad is not None:
            self._pad.left_joystick(x_value=steer_x, y_value=0)
            self._pad.left_trigger(value=left_trigger)
            self._pad.right_trigger(value=right_trigger)

    def set_button(self, name: str, pressed: bool) -> None:
        btn = self.BUTTON_MAP.get(name.upper())
        if btn is None:
            return
        if pressed:
            self._pressed.add(name.upper())
            if self._pad is not None:
                self._pad.press_button(button=btn)
        else:
            self._pressed.discard(name.upper())
            if self._pad is not None:
                self._pad.release_button(button=btn)

    def update(self) -> None:
        if self._pad is not None:
            self._pad.update()

    def reset(self) -> None:
        if self._pad is not None:
            self._pad.reset()
            self._pad.update()


class _MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_long),
        ("dy", ctypes.c_long),
        ("mouseData", ctypes.c_ulong),
        ("dwFlags", ctypes.c_ulong),
        ("time", ctypes.c_ulong),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


class _KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", ctypes.c_ushort),
        ("wScan", ctypes.c_ushort),
        ("dwFlags", ctypes.c_ulong),
        ("time", ctypes.c_ulong),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [("mi", _MOUSEINPUT), ("ki", _KEYBDINPUT)]


class _INPUT(ctypes.Structure):
    _fields_ = [
        ("type", ctypes.c_ulong),
        ("union", _INPUT_UNION),
    ]


class WindowsKeyboardOutput:
    """Sends Win32 SendInput keyboard events (VK + scan code) for games & Parsec."""

    # (Virtual-Key code, Hardware Scan Code)
    KEY_MAP = {
        "W": (0x57, 0x11),
        "A": (0x41, 0x1E),
        "S": (0x53, 0x1F),
        "D": (0x44, 0x20),
    }
    INPUT_KEYBOARD = 1
    KEYEVENTF_KEYUP = 0x0002

    def __init__(self) -> None:
        self._held: set[str] = set()
        self._send_input = ctypes.windll.user32.SendInput

    def _send_key(self, key: str, down: bool) -> None:
        vk, sc = self.KEY_MAP[key]
        flags = 0 if down else self.KEYEVENTF_KEYUP
        inp = _INPUT(
            type=self.INPUT_KEYBOARD,
            union=_INPUT_UNION(
                ki=_KEYBDINPUT(wVk=vk, wScan=sc, dwFlags=flags, time=0, dwExtraInfo=None)
            ),
        )
        self._send_input(1, ctypes.byref(inp), ctypes.sizeof(_INPUT))

    def set_wasd(self, w: bool, a: bool, s: bool, d: bool) -> set[str]:
        desired = {k for k, v in (("W", w), ("A", a), ("S", s), ("D", d)) if v}
        for key in desired - self._held:
            self._send_key(key, down=True)
        for key in self._held - desired:
            self._send_key(key, down=False)
        self._held = desired
        return set(self._held)

    def reset(self) -> None:
        for key in list(self._held):
            self._send_key(key, down=False)
        self._held.clear()


# ---------------------------------------------------------------------------
# Prioritized Polling Loop
# ---------------------------------------------------------------------------

def run_controller_loop(
    cfg: ControllerConfig,
    dry_run: bool = False,
    sim: bool = False,
    no_gui: bool = False,
    wasd: bool = False,
    hybrid: bool = False,
    passive_can: bool = False,
) -> None:
    """Main real-time polling loop (with optional live Tkinter HUD)."""
    stop_event = threading.Event()
    state_lock = threading.Lock()
    wake_a_until = 0.0
    shared_state = TelemetryState(
        status="Simulation" if sim else f"Connecting ({cfg.com_port})..."
    )

    def _trigger_tap_a() -> None:
        nonlocal wake_a_until
        with state_lock:
            wake_a_until = time.monotonic() + 0.25

    def _get_state() -> TelemetryState:
        with state_lock:
            return TelemetryState(
                angle_deg=shared_state.angle_deg,
                steer_x=shared_state.steer_x,
                brake_bar=shared_state.brake_bar,
                brake_trig=shared_state.brake_trig,
                accel_pct=shared_state.accel_pct,
                accel_trig=shared_state.accel_trig,
                pressed_buttons=set(shared_state.pressed_buttons),
                hz=shared_state.hz,
                status=shared_state.status,
                error=shared_state.error,
            )

    def _handle_sigint(signum: int, frame: Any) -> None:
        stop_event.set()

    signal.signal(signal.SIGINT, _handle_sigint)

    def _worker() -> None:
        elm = None if sim else ELM327Connection(cfg.com_port, cfg.baud_rate, cfg.serial_timeout_s)
        use_kbd = (wasd or hybrid) and not dry_run
        use_pad = (not wasd or hybrid) and not dry_run
        kbd = WindowsKeyboardOutput() if use_kbd else None
        try:
            pad = VirtualXboxController(dry_run=(not use_pad))
        except Exception as exc:
            with state_lock:
                shared_state.error = str(exc)
            LOG.error("Virtual controller init failed: %s", exc)
            return

        if hybrid:
            mode_tag = "HYBRID DRY-RUN" if dry_run else "Hybrid (Steer=Xbox + Pedals=W/S)"
        elif wasd:
            mode_tag = "WASD DRY-RUN" if dry_run else "WASD Keyboard Active"
        else:
            mode_tag = "DRY-RUN" if dry_run else "Xbox 360 Active"
        if passive_can and not sim:
            mode_tag = f"ATMA • {mode_tag}"

        if elm is not None:
            try:
                elm.connect(adaptive_timing=cfg.adaptive_timing, st_timeout_hex=cfg.st_timeout_hex)
                if passive_can:
                    elm.start_passive_monitor(cfg.passive_can_filter, cfg.passive_can_mask)
                with state_lock:
                    shared_state.status = f"Connected ({cfg.com_port}) • {mode_tag}"
            except Exception as exc:
                with state_lock:
                    shared_state.error = str(exc)
                LOG.error("Serial connection failed: %s", exc)
                pad.reset()
                if kbd is not None:
                    kbd.reset()
                return
        else:
            with state_lock:
                shared_state.status = f"Simulation • {mode_tag}"

        LOG.info("Controller loop active (dry_run=%s, sim=%s). Press Ctrl+C to stop.", dry_run, sim)

        cycle = 0
        hz_window_start = time.monotonic()
        hz_cycles = 0
        last_hz = 0.0

        angle_deg = 0.0
        accel_pct = 0.0
        brake_bar = 0.0
        steer_x = 0
        accel_trig = 0
        brake_trig = 0
        digital_cache: Dict[str, bytes] = {}
        rotary_prev: Dict[Tuple[str, int], int] = {}
        pulse_until: Dict[str, float] = {}

        try:
            while not stop_event.is_set():
                now = time.monotonic()

                if sim:
                    # Smooth simulated steering, gas, brake & buttons at ~35 Hz
                    angle_deg = cfg.steering_max_deg * math.sin(now * 1.4)
                    accel_pct = max(0.0, 100.0 * math.sin(now * 0.9))
                    brake_bar = max(0.0, cfg.brake_max_bar * -math.sin(now * 0.9))
                    steer_x = map_steering_to_xinput(
                        angle_deg, cfg.steering_max_deg, cfg.steering_deadzone_deg, cfg.steering_invert
                    )
                    accel_trig = map_pedal_to_trigger(
                        accel_pct, cfg.accel_min_pct, cfg.accel_max_pct, cfg.accel_deadzone_pct
                    )
                    brake_trig = map_pedal_to_trigger(
                        brake_bar, cfg.brake_min_bar, cfg.brake_max_bar, cfg.brake_deadzone_bar
                    )
                    pad.set_button("A", int(now) % 4 == 0)
                    pad.set_button("B", int(now) % 4 == 2)
                    time.sleep(0.028)
                elif passive_can:
                    assert elm is not None
                    try:
                        frame = elm.read_passive_frame()
                        if frame is None:
                            continue
                        can_id, data = frame
                        if cfg.passive_steering.enabled and can_id == cfg.passive_steering.can_id.upper():
                            deg = decode_numeric(data, cfg.passive_steering)
                            if deg is not None:
                                angle_deg = deg
                                steer_x = map_steering_to_xinput(
                                    deg,
                                    cfg.steering_max_deg,
                                    cfg.steering_deadzone_deg,
                                    cfg.steering_invert,
                                )
                        if cfg.passive_accelerator.enabled and can_id == cfg.passive_accelerator.can_id.upper():
                            pct = decode_numeric(data, cfg.passive_accelerator)
                            if pct is not None:
                                accel_pct = pct
                                accel_trig = map_pedal_to_trigger(
                                    pct,
                                    cfg.accel_min_pct,
                                    cfg.accel_max_pct,
                                    cfg.accel_deadzone_pct,
                                )
                        if cfg.passive_brake.enabled and can_id == cfg.passive_brake.can_id.upper():
                            bar = decode_numeric(data, cfg.passive_brake)
                            if bar is not None:
                                brake_bar = bar
                                brake_trig = map_pedal_to_trigger(
                                    bar,
                                    cfg.brake_min_bar,
                                    cfg.brake_max_bar,
                                    cfg.brake_deadzone_bar,
                                )
                        for dch in cfg.passive_digital_channels:
                            if dch.enabled and can_id == dch.can_id.upper():
                                digital_cache[dch.name] = data
                                for bm in cfg.button_mappings:
                                    if bm.channel != dch.name or bm.byte_index >= len(data):
                                        continue
                                    bit_set = bool(data[bm.byte_index] & bm.bit_mask)
                                    pressed = (not bit_set) if bm.active_low else bit_set
                                    pad.set_button(bm.xbox_button, pressed)
                                for rm in cfg.rotary_mappings:
                                    if rm.channel != dch.name or rm.byte_index >= len(data):
                                        continue
                                    val = data[rm.byte_index]
                                    key = (rm.channel, rm.byte_index)
                                    prev_val = rotary_prev.get(key)
                                    if prev_val is not None and val != prev_val:
                                        diff = (val - prev_val) & 0xFF
                                        btn = rm.inc_button if diff < 128 else rm.dec_button
                                        pulse_until[btn] = now + (rm.pulse_ms / 1000.0)
                                    rotary_prev[key] = val

                        for btn, deadline in list(pulse_until.items()):
                            if now < deadline:
                                pad.set_button(btn, True)
                            else:
                                pad.set_button(btn, False)
                                del pulse_until[btn]
                    except serial.SerialException as exc:
                        LOG.warning("Serial error (%s); reconnecting ATMA in 1s...", exc)
                        with state_lock:
                            shared_state.error = "Serial lost, reconnecting..."
                        elm.close()
                        time.sleep(1.0)
                        try:
                            elm.connect(adaptive_timing=cfg.adaptive_timing, st_timeout_hex=cfg.st_timeout_hex)
                            elm.start_passive_monitor(cfg.passive_can_filter, cfg.passive_can_mask)
                            with state_lock:
                                shared_state.error = None
                                shared_state.status = f"Connected ({cfg.com_port}) • {mode_tag}"
                        except Exception as rec_exc:
                            LOG.warning("Reconnect failed: %s", rec_exc)
                        continue
                else:
                    assert elm is not None
                    try:
                        # --- High-Priority Analog Channels (every cycle) ---
                        if cfg.steering.enabled:
                            p = elm.read_uds_did(
                                cfg.steering.tx_header,
                                cfg.steering.rx_header,
                                cfg.steering.did,
                                cfg.steering.expected_frames,
                                cfg.steering.service,
                            )
                            if p is not None:
                                deg = decode_numeric(p, cfg.steering)
                                if deg is not None:
                                    angle_deg = deg
                                    steer_x = map_steering_to_xinput(
                                        deg,
                                        cfg.steering_max_deg,
                                        cfg.steering_deadzone_deg,
                                        cfg.steering_invert,
                                    )

                        if cfg.accelerator.enabled:
                            p = elm.read_uds_did(
                                cfg.accelerator.tx_header,
                                cfg.accelerator.rx_header,
                                cfg.accelerator.did,
                                cfg.accelerator.expected_frames,
                                cfg.accelerator.service,
                            )
                            if p is not None:
                                pct = decode_numeric(p, cfg.accelerator)
                                if pct is not None:
                                    accel_pct = pct
                                    accel_trig = map_pedal_to_trigger(
                                        pct,
                                        cfg.accel_min_pct,
                                        cfg.accel_max_pct,
                                        cfg.accel_deadzone_pct,
                                    )

                        if cfg.brake.enabled:
                            p = elm.read_uds_did(
                                cfg.brake.tx_header,
                                cfg.brake.rx_header,
                                cfg.brake.did,
                                cfg.brake.expected_frames,
                                cfg.brake.service,
                            )
                            if p is not None:
                                bar = decode_numeric(p, cfg.brake)
                                if bar is not None:
                                    brake_bar = bar
                                    brake_trig = map_pedal_to_trigger(
                                        bar,
                                        cfg.brake_min_bar,
                                        cfg.brake_max_bar,
                                        cfg.brake_deadzone_bar,
                                    )

                        # --- Low-Priority Digital Channels (every Nth cycle) ---
                        if cycle % max(1, cfg.low_priority_every_n) == 0:
                            for dch in cfg.digital_channels:
                                if not dch.enabled:
                                    continue
                                dp = elm.read_uds_did(
                                    dch.tx_header,
                                    dch.rx_header,
                                    dch.did,
                                    dch.expected_frames,
                                    dch.service,
                                )
                                if dp is not None:
                                    digital_cache[dch.name] = dp

                            for bm in cfg.button_mappings:
                                payload = digital_cache.get(bm.channel)
                                if payload is None or bm.byte_index >= len(payload):
                                    continue
                                bit_set = bool(payload[bm.byte_index] & bm.bit_mask)
                                pressed = (not bit_set) if bm.active_low else bit_set
                                pad.set_button(bm.xbox_button, pressed)

                            for rm in cfg.rotary_mappings:
                                payload = digital_cache.get(rm.channel)
                                if payload is None or rm.byte_index >= len(payload):
                                    continue
                                val = payload[rm.byte_index]
                                key = (rm.channel, rm.byte_index)
                                prev_val = rotary_prev.get(key)
                                if prev_val is not None and val != prev_val:
                                    diff = (val - prev_val) & 0xFF
                                    btn = rm.inc_button if diff < 128 else rm.dec_button
                                    pulse_until[btn] = now + (rm.pulse_ms / 1000.0)
                                rotary_prev[key] = val

                        # Expire or assert active rotary pulses
                        for btn, deadline in list(pulse_until.items()):
                            if now < deadline:
                                pad.set_button(btn, True)
                            else:
                                pad.set_button(btn, False)
                                del pulse_until[btn]
                    except serial.SerialException as exc:
                        LOG.warning("Serial error (%s); reconnecting in 1s...", exc)
                        with state_lock:
                            shared_state.error = f"Serial lost, reconnecting..."
                        elm.close()
                        time.sleep(1.0)
                        try:
                            elm.connect(adaptive_timing=cfg.adaptive_timing, st_timeout_hex=cfg.st_timeout_hex)
                            with state_lock:
                                shared_state.error = None
                                shared_state.status = f"Connected ({cfg.com_port}) • {mode_tag}"
                        except Exception as rec_exc:
                            LOG.warning("Reconnect failed: %s", rec_exc)
                        continue

                if hybrid:
                    pad.set_axes(steer_x=steer_x, left_trigger=0, right_trigger=0)
                else:
                    pad.set_axes(steer_x=steer_x, left_trigger=brake_trig, right_trigger=accel_trig)

                with state_lock:
                    tap_a_active = now < wake_a_until
                if tap_a_active:
                    pad.set_button("A", True)
                elif not sim:
                    # Release A unless held by a mapped button
                    if not any(bm.xbox_button == "A" and (
                        bool(digital_cache.get(bm.channel, b"")[bm.byte_index] & bm.bit_mask)
                        if bm.channel in digital_cache and bm.byte_index < len(digital_cache[bm.channel])
                        else False
                    ) for bm in cfg.button_mappings):
                        pad.set_button("A", False)

                pad.update()

                held_wasd: set[str] = set()
                if wasd or hybrid:
                    w_on = accel_trig >= cfg.wasd_pedal_threshold
                    s_on = brake_trig >= cfg.wasd_pedal_threshold
                    a_on = (not hybrid) and (angle_deg <= -cfg.wasd_steer_threshold_deg)
                    d_on = (not hybrid) and (angle_deg >= cfg.wasd_steer_threshold_deg)
                    if kbd is not None:
                        held_wasd = kbd.set_wasd(w=w_on, a=a_on, s=s_on, d=d_on)
                    else:
                        held_wasd = {k for k, v in (("W", w_on), ("A", a_on), ("S", s_on), ("D", d_on)) if v}

                cycle += 1
                hz_cycles += 1
                if now - hz_window_start >= 0.5:
                    last_hz = hz_cycles / (now - hz_window_start)
                    hz_window_start = now
                    hz_cycles = 0
                    if no_gui and dry_run:
                        btns = ",".join(sorted(pad._pressed)) or "none"
                        print(
                            f"\r[{last_hz:5.1f} Hz] SteerX={steer_x:6d}  "
                            f"BrakeLT={brake_trig:3d}  GasRT={accel_trig:3d}  Btns={btns}   ",
                            end="",
                            flush=True,
                        )

                with state_lock:
                    shared_state.angle_deg = angle_deg
                    shared_state.steer_x = steer_x
                    shared_state.brake_bar = brake_bar
                    shared_state.brake_trig = brake_trig
                    shared_state.accel_pct = accel_pct
                    shared_state.accel_trig = accel_trig
                    shared_state.pressed_buttons = held_wasd if (wasd or hybrid) else set(pad._pressed)
                    shared_state.hz = last_hz
        finally:
            if no_gui and dry_run:
                print()
            pad.reset()
            if kbd is not None:
                kbd.reset()
            if elm is not None:
                elm.close()

    if no_gui:
        _worker()
    else:
        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        hud = TelemetryHUD(get_state=_get_state, on_close=stop_event.set, on_tap_a=_trigger_tap_a)
        try:
            hud.run()
        finally:
            stop_event.set()
            t.join(timeout=2.0)


# ---------------------------------------------------------------------------
# Lightweight CLI Discovery / Sniffer Mode
# ---------------------------------------------------------------------------

def parse_did_list(spec: str) -> List[str]:
    """Parse comma-separated DIDs or ranges like '1800-1820,F190'."""
    dids: List[str] = []
    for part in spec.split(","):
        part = part.strip().upper()
        if not part:
            continue
        if "-" in part:
            start_s, end_s = part.split("-", 1)
            start_v, end_v = int(start_s, 16), int(end_s, 16)
            for v in range(start_v, end_v + 1):
                dids.append(f"{v:04X}")
        else:
            dids.append(part.zfill(4))
    return dids


def run_discover(
    cfg: ControllerConfig,
    tx_header: str,
    rx_header: str,
    did_spec: str,
    watch: bool = False,
) -> None:
    """Probe a range of DIDs or continuously watch DIDs for live byte changes."""
    dids = parse_did_list(did_spec)
    elm = ELM327Connection(cfg.com_port, cfg.baud_rate, cfg.serial_timeout_s)
    elm.connect(adaptive_timing=cfg.adaptive_timing, st_timeout_hex=cfg.st_timeout_hex)

    try:
        if not watch:
            print(f"Scanning {len(dids)} DID(s) on TX={tx_header} RX={rx_header}...")
            for did in dids:
                # Use 0 expected frames during discovery since some DIDs are multi-frame
                payload = elm.read_uds_did(tx_header, rx_header, did, expected_frames=0)
                if payload is not None:
                    hex_str = payload.hex(" ").upper()
                    u16 = (
                        int.from_bytes(payload[:2], "big", signed=False)
                        if len(payload) >= 2 else None
                    )
                    s16 = (
                        int.from_bytes(payload[:2], "big", signed=True)
                        if len(payload) >= 2 else None
                    )
                    print(f"  DID 0x{did} ({len(payload):2d} B): {hex_str}  [u16={u16}, s16={s16}]")
        else:
            print(f"Watching {dids} on TX={tx_header} RX={rx_header} (Ctrl+C to stop)...")
            prev: Dict[str, bytes] = {}
            while True:
                for did in dids:
                    payload = elm.read_uds_did(tx_header, rx_header, did, expected_frames=1)
                    if payload is None:
                        continue
                    old = prev.get(did)
                    if old != payload:
                        diff_idx = [
                            i for i in range(max(len(payload), len(old or b"")))
                            if old is None or i >= len(old) or i >= len(payload) or old[i] != payload[i]
                        ]
                        print(
                            f"[{time.strftime('%H:%M:%S')}] 0x{did}: {payload.hex(' ').upper()} "
                            f"(changed bytes: {diff_idx})"
                        )
                        prev[did] = payload
                time.sleep(0.05)
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        elm.close()


def run_passive_discover(cfg: ControllerConfig) -> None:
    """Sniff live raw CAN frames via ATMA and highlight changing bytes per CAN ID."""
    elm = ELM327Connection(cfg.com_port, cfg.baud_rate, cfg.serial_timeout_s)
    elm.connect(adaptive_timing=cfg.adaptive_timing, st_timeout_hex=cfg.st_timeout_hex)
    elm.start_passive_monitor(cfg.passive_can_filter, cfg.passive_can_mask)

    print(
        f"Sniffing passive CAN (ATMA, filter={cfg.passive_can_filter or 'none'}, "
        f"mask={cfg.passive_can_mask or 'none'})... Ctrl+C to stop."
    )
    prev: Dict[str, bytes] = {}
    try:
        while True:
            frame = elm.read_passive_frame()
            if frame is None:
                continue
            can_id, data = frame
            old = prev.get(can_id)
            if old != data:
                diff_idx = [
                    i for i in range(max(len(data), len(old or b"")))
                    if old is None or i >= len(old) or i >= len(data) or old[i] != data[i]
                ]
                print(
                    f"[{time.strftime('%H:%M:%S')}] ID 0x{can_id} ({len(data)} B): "
                    f"{data.hex(' ').upper()}  (changed: {diff_idx})"
                )
                prev[can_id] = data
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        elm.close()


def list_com_ports() -> None:
    ports = list(serial.tools.list_ports.comports())
    if not ports:
        print("No COM ports detected.")
        return
    print("Available COM ports:")
    for p in ports:
        print(f"  {p.device:8s} - {p.description}")


# ---------------------------------------------------------------------------
# CLI Entrypoint
# ---------------------------------------------------------------------------

def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="VAG MQB OBD2 -> Virtual Xbox 360 Controller (ELM327 + ViGEmBus)"
    )
    p.add_argument("--port", help="Bluetooth SPP COM port (e.g. COM4)")
    p.add_argument("--baud", type=int, help="Serial baud rate (default: 115200)")
    p.add_argument("--config", type=Path, help="Path to JSON config file")
    p.add_argument("--write-config", type=Path, help="Write default JSON config and exit")
    p.add_argument("--scan-ports", action="store_true", help="List available COM ports and exit")
    p.add_argument("--dry-run", action="store_true", help="Poll car without sending controller/key output")
    p.add_argument("--wasd", action="store_true", help="Map Gas/Brake/Steer to W/S/A/D keyboard keys")
    p.add_argument("--hybrid", action="store_true", help="Analog Xbox 360 steering + W/S pedals (requires ViGEmBus)")
    p.add_argument("--passive-can", action="store_true", help="Passive CAN streaming via ATMA (non-gateway or tapped CAN)")
    p.add_argument("--can-filter", help="Optional 3-hex-char ATCF filter for --passive-can (e.g. 080)")
    p.add_argument("--can-mask", help="Optional 3-hex-char ATCM mask for --passive-can (e.g. 7F0)")
    p.add_argument("--sim", action="store_true", help="Simulate steering/pedals to preview HUD")
    p.add_argument("--no-gui", action="store_true", help="Disable the live Tkinter telemetry HUD")
    p.add_argument("--verbose", "-v", action="store_true", help="Enable debug logging")

    # Discovery / Sniffer options
    p.add_argument("--discover", action="store_true", help="Run UDS 0x22 DID discovery/sniffer")
    p.add_argument("--header", default="712", help="CAN TX header for --discover (default: 712)")
    p.add_argument("--resp", default="77C", help="CAN RX header for --discover (default: 77C)")
    p.add_argument(
        "--dids",
        default="1800-1820",
        help="DID list or hex range for --discover (e.g. '1800-1820,F190')",
    )
    p.add_argument(
        "--watch",
        action="store_true",
        help="Continuously poll --dids and print only when bytes change",
    )
    return p


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        datefmt="%H:%M:%S",
    )

    if args.scan_ports:
        list_com_ports()
        return 0

    if args.write_config:
        save_example_config(args.write_config)
        print(f"Wrote default config to {args.write_config}")
        return 0

    cfg = load_config(args.config)
    if args.port:
        cfg.com_port = args.port
    if args.baud:
        cfg.baud_rate = args.baud
    if args.can_filter:
        cfg.passive_can_filter = args.can_filter
    if args.can_mask:
        cfg.passive_can_mask = args.can_mask

    if args.discover:
        if args.passive_can:
            run_passive_discover(cfg)
            return 0
        run_discover(
            cfg,
            tx_header=args.header,
            rx_header=args.resp,
            did_spec=args.dids,
            watch=args.watch,
        )
        return 0

    run_controller_loop(
        cfg,
        dry_run=args.dry_run,
        sim=args.sim,
        no_gui=args.no_gui,
        wasd=args.wasd,
        hybrid=args.hybrid,
        passive_can=args.passive_can,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
