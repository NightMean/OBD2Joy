<div align="center">
  <img src="assets/icon.png" alt="OBD2Joy icon" width="96">
  <h1>OBD2Joy</h1>
  <p>Turn your car's steering wheel, pedals, and cabin buttons into a real-time cross-OS game controller and keyboard over OBD-II, UDS, or CAN.</p>
</div>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-blue" alt="Supported platforms">
  <img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%2B%20Rust-orange" alt="Built with Tauri v2 and Rust">
</p>

## Features

- **Vehicle detection** uses the VIN, a limited set of ECU identifiers and live signal checks to recommend a vehicle profile.
- **Modular Vehicle Profiles:** Community-extensible JSON vehicle definitions with `extends` platform inheritance (for example, `vag/skoda_octavia_mk3` extends `vag/mqb_base`), strictly separated from game control bindings.
- **Gamepad, Keyboard, and Hybrid Bindings:** Map any vehicle signal to virtual Xbox 360 axes and buttons, keyboard keys (with interactive click-to-capture binding), or both simultaneously — with per-binding deadzone, curve, invert, and hysteresis thresholds.
- **Live Telemetry HUD:** Real-time rotating steering wheel, brake and accelerator gauges, polling rate (`Hz`), and active output indicators.
- **Signal Discovery & Sniffer:** Built-in UDS DID scanner and live UDS or Passive CAN (`ATMA`) byte-diff watcher with one-click export of PR-ready vehicle profile JSON.
- **Input preview** shows the readings and mapped controls before you enable game output.

## Requirements and Compatibility

| OS | Serial / OBD Adapter | Virtual Keyboard | Virtual Gamepad |
| :--- | :--- | :--- | :--- |
| **Windows 10/11** | `COMx` (USB or Bluetooth SPP) | Win32 `SendInput` | ViGEmBus (Xbox 360) |
| **Linux (X11 & Wayland)** | `/dev/ttyUSB*`, `/dev/rfcomm*` | Kernel `uinput` | Kernel `uinput` (native Xbox 360) |
| **macOS** | `/dev/cu.*` | CoreGraphics `CGEvent` (Accessibility permission) | Unavailable natively (Apple DriverKit restriction; use Keyboard mode) |

- **Hardware:** ELM327 v2.3+ or STN-based OBD-II adapter (USB or Bluetooth SPP).
- **Windows Xbox 360 mode:** Requires the [ViGEmBus driver](https://github.com/nefarius/ViGEmBus/releases) (not required for Keyboard or Preview mode).
- **Linux virtual input:** Requires read/write access to `/dev/uinput` (via `udev` rule or group membership).

## Getting Started

1. Secure the vehicle with the parking brake. Keep the engine and propulsion off, including READY mode on a hybrid or EV. Follow the vehicle manual for accessory power. Never play while driving.
2. Open **Dashboard**. Connect a USB adapter or pair a Bluetooth serial adapter. On Windows, **Open Bluetooth settings** opens the pairing page. Return to the app and check the suggested port. Change **Adapter speed** only if required.
3. Select **Connect & identify**. Check the detected model and signal responses. Use **Select vehicle manually** to search the vehicle database. Use **Discovery** for advanced troubleshooting.
4. The app restores your last usable preset. On first use it prefers **Xbox 360** for analog steering and pedals. **Keyboard** uses on/off key presses. **Hybrid** combines analog steering with keyboard pedals. Use **Customize controls** to edit the mappings. Select **Test controls** and verify that each physical control moves the right indicator. A previously matched setup can return directly to preview after a fresh scan.
5. When the controls respond correctly, select **Enable game output** in the top bar on any tab. Accept the parked-use notice. Select **Don’t show again** to skip it on this device. The app does not check the parking state. Check **Settings** for missing drivers.
6. **Stop output** returns to preview from any tab. **Disconnect** also closes the vehicle session. If the adapter reconnects after an error, check the inputs and enable output again.

**Buttons and switches** appear on the Dashboard when your vehicle profile defines digital inputs. To map one, open **Controls → Add Binding**, select the **Car Input**, then choose **Keyboard** or **Xbox Button** and save the preset. Check the on/off state in preview. A switch that stays on will hold the mapped key or button. The bundled profiles do not include Mute or A/C mappings.

The app sends diagnostic read requests to the car, including during preview. It restricts the allowed addresses and operations in the [Rust read policy](src-tauri/src/vehicle/policy.rs). A response alone cannot confirm correct sensor identification. Preview keeps virtual keyboard and controller output off.

> [!TIP]
> When using remote-desktop or game-streaming software that supports controllers (such as Parsec or Moonlight), enable controller output, select a 3s delay and click **Tap A** in the HUD and switch focus to the remote window so the host registers Controller 1.

## Building from Source

### Prerequisites

- Node.js 20+ and npm
- Rust stable toolchain (`rustup`)
- **Windows:** Visual Studio C++ Build Tools
- **Linux:** `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libudev-dev`

### Run and Test

```bash
npm install
npm run build
cargo test --locked --manifest-path profile-check/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri dev
```

## Manual GitHub Actions

Pushes, tags and pull requests do not start a build. Run the checks above locally to conserve Actions minutes.

- For hosted checks, choose **Actions → CI → Run workflow** and select the branch. The default runs the frontend build and profile checks. Choose `linux` or `all` to include desktop Rust tests.
- To build a draft release, use `gh workflow run release.yml --ref <version-tag>` with an existing `v*` tag that contains the manual workflow. The release job skips branches and other tags.

## Contributing a Vehicle Profile

See [CONTRIBUTING.md](CONTRIBUTING.md) for the vehicle profile JSON schema and PR workflow, [guides/SIGNAL-DISCOVERY.md](guides/SIGNAL-DISCOVERY.md) for a step-by-step discovery walkthrough, or [guides/LLM-MAPPING-PROMPT.md](guides/LLM-MAPPING-PROMPT.md) to map an unsupported car with an LLM.
