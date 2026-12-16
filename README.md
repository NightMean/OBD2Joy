<div align="center">
  <h1>OBD-Game-Controller</h1>
  <p>Turn any ISO 15765-4 CAN car into a real-time Windows PC game controller using an ELM327 Bluetooth SPP adapter and ViGEmBus.</p>
</div>

Reads live steering wheel angle, accelerator pedal travel, and brake pressure over OBD-II (`0x01`) and UDS (`0x22`), then maps them to a virtual Xbox 360 controller (`vgamepad`) or `WASD` keyboard keys with a live Tkinter telemetry HUD. Ships with a verified VAG MQB default profile and supports any CAN-based vehicle via JSON config files and the built-in DID discovery tool.

## Features

- **Xbox 360 Controller Mode (default):** Maps steering angle to `left_joystick_x`, accelerator to `right_trigger`, and brake pressure to `left_trigger` via ViGEmBus.
- **WASD & Hybrid Modes:** `--wasd` sends Win32 `SendInput` keyboard keys (`W`, `A`, `S`, `D`); `--hybrid` combines analog Xbox 360 steering with `W`/`S` pedals.
- **Live Telemetry HUD:** Displays a rotating steering wheel, gas/brake fill gauges, polling rate (`Hz`), active buttons, and a `Tap A (3s)` button for claiming controller focus in remote-desktop apps.
- **Multi-Car JSON Profiles:** Swap ECU headers, DIDs/PIDs, byte offsets, endianness, sign bytes, and scaling per vehicle using `--config`.
- **UDS DID Discovery & Watcher:** `--discover` scans ECU DID ranges and `--watch` highlights live byte changes as you move controls.
- **Passive CAN (`ATMA`) Mode & Sniffer:** `--passive-can` streams raw 11-bit CAN frames (`ATCAF0` + `ATMA`) for non-gateway cars or tapped internal CAN buses, with optional hardware `ATCF`/`ATCM` filtering and `--passive-can --discover` live byte-diff sniffing.
- **Simulation Mode:** `--sim --dry-run` previews the HUD without a car or ViGEmBus.

## Requirements

- Windows 10/11 with Python 3.10+
- [ViGEmBus driver](https://github.com/nefarius/ViGEmBus/releases) (`ViGEmBusSetup_x64.msi`) for Xbox 360 controller and `--hybrid` modes (not required for `--wasd` or `--dry-run`)
- ELM327 v2.3+ Bluetooth SPP adapter (e.g., Vgate iCar Pro BT 5.0) paired to a Windows `COM` port

Install Python dependencies:

```powershell
pip install -r requirements.txt
```

## Quick Start

1. List available serial ports and confirm which outgoing Bluetooth SPP port (`COM4`, `COM5`, etc.) belongs to your adapter:

   ```powershell
   python obd_controller.py --scan-ports
   ```

2. Preview the HUD without a car or ViGEmBus:

   ```powershell
   python obd_controller.py --sim --dry-run
   ```

3. Run with your car (ignition ON, parked):

   ```powershell
   # Full analog Xbox 360 controller + HUD (uses VAG MQB defaults)
   python obd_controller.py --port COM5

   # Use a custom vehicle profile
   python obd_controller.py --config profiles/vag_mqb_octavia.json --port COM5

   # Keyboard WASD mode (no ViGEmBus required)
   python obd_controller.py --port COM5 --wasd

   # Analog Xbox 360 steering + W/S pedals
   python obd_controller.py --port COM5 --hybrid

   # Passive CAN streaming (non-gateway cars or tapped internal CAN bus)
   python obd_controller.py --config profiles/my_car.json --port COM5 --passive-can
   ```

## Default Profile (VAG MQB)

| Input | Target Output | ECU (TX / RX) | Request | Decoding |
| :--- | :--- | :--- | :--- | :--- |
| Steering Wheel (`G85`) | `left_joystick_x` | Power Steering `0x44` (`712` / `77C`) | `22 180B 1` | Bytes `0-1` signed BE x `-0.1 deg` |
| Accelerator Pedal | `right_trigger` | Engine `0x01` (`7E0` / `7E8`) | `01 49 1` | Byte `0` unsigned x `100/255 %` |
| Brake Pedal | `left_trigger` | ABS/ESC `0x03` (`713` / `77D`) | `22 1810 1` | Bytes `1-2` unsigned BE x `0.01 bar` |

> [!NOTE]
> `ATSP6` defaults to filtering out non-OBD CAN IDs (`77C`, `77D`, `7B0`). The transport layer automatically switches `ATCRA <rx_header>` when changing ECUs.

## Adapting to Another Car

1. Export a starting profile:

   ```powershell
   python obd_controller.py --write-config profiles/my_car.json
   ```

2. Scan your car's ECUs (for example, ABS, Power Steering, or Engine) for readable DIDs and watch them live while turning the wheel or pressing pedals:

   ```powershell
   python obd_controller.py --port COM5 --discover --header 712 --resp 77C --dids 1800-1830
   python obd_controller.py --port COM5 --discover --header 712 --resp 77C --dids 180B --watch
   ```

3. Update `tx_header`, `rx_header`, `service` (`"01"` or `"22"`), `did`, `byte_offset`, `byte_length`, `signed`, `endian`, and `scale` in `profiles/my_car.json`, then run with `--config profiles/my_car.json`.

### Passive CAN (`ATMA`) Discovery (Non-Gateway / Tapped CAN)

For vehicles that broadcast raw steering, pedal, and blinker frames directly on the CAN bus (without a diagnostic gateway firewall), sniff changing bytes with `--passive-can --discover`:

```powershell
python obd_controller.py --port COM5 --passive-can --discover
python obd_controller.py --port COM5 --passive-can --discover --can-filter 080 --can-mask 7F0
```

Then enable `passive_steering`, `passive_accelerator`, `passive_brake`, or `passive_digital_channels` in your JSON profile and run with `--passive-can`.
