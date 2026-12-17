<div align="center">
  <img src="assets/icon.png" alt="OBD2Joy icon" width="96">
  <h1>OBD2Joy</h1>
  <p>Turn your car's steering wheel, pedals, and cabin buttons into a real-time cross-OS game controller and keyboard over OBD-II, UDS, or CAN.</p>
</div>

<p align="center">
  <a href="https://github.com/NightMean/OBD2Joy/actions/workflows/ci.yml">
    <img src="https://github.com/NightMean/OBD2Joy/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status">
  </a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-blue" alt="Supported platforms">
  <img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%2B%20Rust-orange" alt="Built with Tauri v2 and Rust">
</p>

## Features

- **Vehicle Auto-Detection:** Probes VIN (`09 02`), ECU part numbers (`22 F1 87`), and core channels on connect, classifying matches as **Verified**, **Close Enough (At Own Risk)**, or **Generic OBD-II Fallback**.
- **Modular Vehicle Profiles:** Community-extensible JSON vehicle definitions with `extends` platform inheritance (for example, `vag/skoda_octavia_mk3` extends `vag/mqb_base`), strictly separated from game control bindings.
- **Gamepad, Keyboard, and Hybrid Bindings:** Map any vehicle signal to virtual Xbox 360 axes and buttons, keyboard keys (with interactive click-to-capture binding), or both simultaneously — with per-binding deadzone, curve, invert, and hysteresis thresholds.
- **Live Telemetry HUD:** Real-time rotating steering wheel, brake and accelerator gauges, polling rate (`Hz`), and active output indicators.
- **Signal Discovery & Sniffer:** Built-in UDS DID scanner and live UDS or Passive CAN (`ATMA`) byte-diff watcher with one-click export of PR-ready vehicle profile JSON.
- **Built-In Simulator & Preview Mode:** Test auto-detection, telemetry, and keybindings without a car or virtual controller driver.

## Screenshots

*Desktop screenshots of the Drive & HUD, Keybindings Studio, and Signal Discovery views will be added here from a live build.*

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

1. Connect your ELM327/STN adapter to the vehicle (ignition ON, parked) and pair or plug it into your computer.
2. Launch OBD2Joy, select your serial port (or enable **Simulator** to test without a car), and click **Auto-Detect**.
3. Confirm the detected vehicle profile, choose a control preset (**Xbox 360**, **Keyboard WASD**, or **Hybrid**), and click **Start**.
4. Use **Keybindings** to customize axes, thresholds, curves, or mix controller and keyboard outputs live.

> [!TIP]
> When using remote-desktop or game-streaming software that supports controllers (such as Parsec or Moonlight), click **Tap A (3s)** in the HUD and switch focus to the remote window so the host registers Controller 1.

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
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri dev
```

## Contributing a Vehicle Profile

See [CONTRIBUTING.md](CONTRIBUTING.md) for the vehicle profile JSON schema and PR workflow, [guides/SIGNAL-DISCOVERY.md](guides/SIGNAL-DISCOVERY.md) for a step-by-step discovery walkthrough, or [guides/LLM-MAPPING-PROMPT.md](guides/LLM-MAPPING-PROMPT.md) to map an unsupported car with an LLM.
