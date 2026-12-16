<div align="center">
  <h1>OBD-Game-Controller</h1>
  <p>Real-time Windows PC game controller bridge for VAG MQB vehicles using an ELM327/Vgate iCar Pro Bluetooth SPP adapter and ViGEmBus.</p>
</div>

Reads live steering wheel angle, accelerator pedal travel, and brake pressure over UDS (`0x22`) and OBD-II (`0x01`), then maps them to a virtual Xbox 360 controller (`vgamepad`) or `WASD` keyboard keys with a live Tkinter telemetry HUD.

## Features

- **Xbox 360 Controller Mode (default):** Maps steering angle to `left_joystick_x`, accelerator to `right_trigger`, and brake pressure to `left_trigger` via ViGEmBus.
- **WASD & Hybrid Modes:** `--wasd` sends Win32 `SendInput` keyboard keys (`W`, `A`, `S`, `D`); `--hybrid` combines analog Xbox 360 steering with `W`/`S` pedals.
- **Live Telemetry HUD:** Displays a rotating steering wheel, gas/brake fill gauges, polling rate (`Hz`), active buttons, and a `Tap A (3s)` button for claiming controller focus in remote-desktop apps.
- **UDS DID Discovery & Watcher:** `--discover` scans ECU DID ranges and `--watch` highlights live byte changes as you move controls.
- **Simulation Mode:** `--sim --dry-run` previews the HUD without a car or ViGEmBus.

## Requirements

- Windows 10/11 with Python 3.10+
- [ViGEmBus driver](https://github.com/nefarius/ViGEmBus/releases) (`ViGEmBusSetup_x64.msi`) for Xbox 360 controller and `--hybrid` modes (not required for `--wasd` or `--dry-run`)
- Vgate iCar Pro Bluetooth 5.0 (or compatible ELM327 v2.3+ SPP adapter) paired to a Windows `COM` port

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
   # Full analog Xbox 360 controller + HUD
   python obd_controller.py --port COM5

   # Keyboard WASD mode (no ViGEmBus required)
   python obd_controller.py --port COM5 --wasd

   # Analog Xbox 360 steering + W/S pedals
   python obd_controller.py --port COM5 --hybrid
   ```

## Default MQB Signal Mapping

| Input | Target Output | ECU (TX / RX) | Request | Decoding |
| :--- | :--- | :--- | :--- | :--- |
| Steering Wheel (`G85`) | `left_joystick_x` | Power Steering `0x44` (`712` / `77C`) | `22 180B 1` | Bytes `0-1` signed BE x `-0.1 deg` |
| Accelerator Pedal | `right_trigger` | Engine `0x01` (`7E0` / `7E8`) | `01 49 1` | Byte `0` unsigned x `100/255 %` |
| Brake Pedal | `left_trigger` | ABS/ESC `0x03` (`713` / `77D`) | `22 1810 1` | Bytes `1-2` unsigned BE x `0.01 bar` |

> [!NOTE]
> `ATSP6` defaults to filtering out non-OBD CAN IDs (`77C`, `77D`, `7B0`). The transport layer automatically switches `ATCRA <rx_header>` when changing ECUs.

## Customizing Configuration & Discovering DIDs

Export the default configuration to JSON, edit thresholds or DIDs, and launch with `--config`:

```powershell
python obd_controller.py --write-config my_car.json
python obd_controller.py --config my_car.json
```

Scan or watch UDS `0x22` DIDs on any ECU:

```powershell
python obd_controller.py --port COM5 --discover --header 712 --resp 77C --dids 1800-1830
python obd_controller.py --port COM5 --discover --header 712 --resp 77C --dids 180B --watch
```
