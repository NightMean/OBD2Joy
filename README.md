<div align="center">
  <img src="assets/icon.png" alt="OBD2Joy icon" width="96">
  <h1>OBD2Joy</h1>
  <p>Turn your car's steering wheel, pedals, and cabin buttons into a real-time cross-OS game controller and keyboard over OBD-II, UDS, or CAN.</p>
  <p>
    <a href="https://github.com/NightMean/OBD2Joy/releases/latest"><img src="https://img.shields.io/github/v/release/NightMean/OBD2Joy?style=flat" alt="GitHub Release"></a>
    <a href="https://github.com/NightMean/OBD2Joy/releases"><img src="https://img.shields.io/github/downloads/NightMean/OBD2Joy/total?style=flat" alt="Downloads"></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/NightMean/OBD2Joy?style=flat" alt="License"></a>
    <a href="#requirements-and-compatibility"><img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-blue?style=flat" alt="Supported platforms"></a>
  </p>
  <p>
    <a href="#download">Download</a> ·
    <a href="#getting-started">Getting started</a> ·
    <a href="#supported-vehicles">Vehicles</a> ·
    <a href="#supported-obd-adapters">Adapters</a> ·
    <a href="#faq">FAQ</a> ·
    <a href="#building-from-source">Build from source</a>
  </p>
</div>

## Features

- **Vehicle detection** uses the VIN, a limited set of ECU identifiers and live signal checks to recommend a vehicle profile.
- **Vehicle profiles** are JSON files that anyone can add. They are separate from the game controls, so you can use the same preset with different cars.
- **Gamepad, Keyboard, and Hybrid Bindings:** Map any vehicle signal to virtual Xbox 360 axes and buttons, keyboard keys (with interactive click-to-capture binding), or both simultaneously — with per-binding deadzone, curve, invert, and hysteresis thresholds.
- **Live Telemetry HUD:** Real-time rotating steering wheel, brake and accelerator gauges, controller update rate (`Hz`), and active output indicators.
- **Developer Tools** let you scan UDS sensor IDs, watch UDS or passive CAN readings change, and build a vehicle profile.
- **Input preview** shows the readings and mapped controls before you enable game output.

## Screenshot

<p align="center">
  <img src="assets/dashboard.png" alt="Dashboard with a live preview of the steering wheel, brake and accelerator" width="800">
</p>

This picture uses simulated data. The update rate in a real car is lower.

## Download

Get the installer for your system from the [latest release](https://github.com/NightMean/OBD2Joy/releases/latest).

| System | File |
| --- | --- |
| Windows 10/11 | `.exe` (recommended) or `.msi` |
| Ubuntu 24.04 and newer | `.deb` |
| Fedora and openSUSE | `.rpm` |
| Other Linux systems | `.AppImage` |
| macOS (Apple silicon and Intel) | `.dmg` |

> [!NOTE]
> This is a beta. It was tested in a car only on Windows with a Škoda Octavia Mk3. The Linux and macOS versions have not been tested in use. The Linux files are built on Ubuntu 24.04 and may not start on older systems such as Ubuntu 22.04 or Debian 12.

**Windows first start:** The installer has no publisher certificate, so Windows can show **Windows protected your PC**. If you downloaded the file from this page, select **More info → Run anyway**.

**macOS first start:** The app has no Apple Developer ID. Allow it under **System Settings → Privacy & Security** after the first start attempt.

To update later, open **Settings → Check for Updates** and select **Install and restart**.

## Requirements and Compatibility

| OS | Serial / OBD Adapter | Virtual Keyboard | Virtual Gamepad |
| :--- | :--- | :--- | :--- |
| **Windows 10/11** | `COMx` (USB or Bluetooth SPP) | Win32 `SendInput` | ViGEmBus (Xbox 360) |
| **Linux (X11 & Wayland)** | `/dev/ttyUSB*`, `/dev/rfcomm*` | Kernel `uinput` | Kernel `uinput` (native Xbox 360) |
| **macOS** | `/dev/cu.*` | CoreGraphics `CGEvent` (Accessibility permission) | Unavailable natively (Apple DriverKit restriction; use Keyboard mode) |

- **Hardware:** ELM327 v2.3+ or STN-based OBD-II adapter (USB or Bluetooth SPP).
- **Windows Xbox 360 mode:** Requires the archived [ViGEmBus driver](https://github.com/nefarius/ViGEmBus/releases) (not required for Keyboard or Preview mode).
- **Linux virtual input:** Requires read/write access to `/dev/uinput` (via `udev` rule or group membership).
- **Linux serial port:** Add your user to the group that owns the port (`dialout` on Debian and Ubuntu, `uucp` on Arch), then sign out and in.

## Getting started

> [!WARNING]
> Use OBD2Joy only in a parked car. Apply the parking brake and keep the engine off, including READY mode on a hybrid or electric car. Never play while driving. The app does not check this for you.

1. Turn on the ignition and connect the adapter by USB, or pair it by Bluetooth.
2. On **Dashboard**, choose the adapter port and select **Connect & identify**.
3. Check the detected vehicle, or choose **Select vehicle manually**.
4. Select **Test controls** and move each control. This is a preview and sends nothing to the game.
5. Select **Enable game output** and start the game.

[Map and test controls](guides/CONTROLS.md) explains presets, switches, gear selectors and remote play.

## Supported vehicles

| Vehicle | State |
| --- | --- |
| [Škoda Octavia Mk3 (5E)](guides/vehicles/SKODA-OCTAVIA-MK3.md) | Tested |
| Other VW Group cars on the MQB platform | Not tested |
| Any other car with OBD-II | Accelerator only |

[Supported vehicles](guides/VEHICLES.md) lists the inputs of each car and explains how to update, import or add one.

## Supported OBD adapters

| Adapter | Connection | Reported update rate |
| --- | --- | --- |
| Vgate iCar Pro Bluetooth 5.0 | Bluetooth (SPP) | 3.4–4.0 Hz on Windows |

These adapters were tested with steering, accelerator and brake enabled. Other ELM327 or STN adapters with a serial port can work too.

## FAQ

### Is my car supported?

See [Supported vehicles](guides/VEHICLES.md). If your car is not in the list, the generic profile can read the accelerator only. You can [add your car](guides/VEHICLES.md#add-your-vehicle) with the built-in Developer Tools.

### Can the app change something in my car?

OBD2Joy only sends diagnostic read requests, also during preview. The [read policy](src-tauri/src/vehicle/policy.rs) in the app blocks everything else, including for imported profiles.

### Why is my adapter missing or failing to connect?

Check power and pairing, then select **Refresh** on Dashboard. On Windows, try the outgoing Bluetooth COM port. Close other diagnostic apps that may hold the port. On Linux, a permission error means that your user is not in the serial port group. On Windows, a pairing notification can ask for the adapter PIN. If initialization fails, check **Adapter speed** against the adapter manual. OBD2Joy needs a serial port. A Bluetooth version number alone cannot confirm compatibility. Direct BLE-only and Wi-Fi connections are unsupported.

### What does Hz mean, and why is it low?

Hz is the number of complete controller updates per second. At 5 Hz, an update arrives about every 200 ms, and at 3 Hz about every 333 ms. Steering can feel uneven at that speed. The number does not include the full delay between the wheel and the game.

The rate depends on the car, the adapter, the connection and the number of enabled inputs. A different game preset does not change it. To compare adapters, use the same car, computer and profile. Look for missing readings in preview and for connection errors in **Logs**.

### Why does preview work but the game ignores my controls?

Check for at least one enabled mapping with a reading. Finish assigning keys and check **Settings** for missing drivers or permissions. Select **Enable game output**, focus the game and check the input type it expects. After a reconnect, test the controls and enable output again. For remote play, see [Remote play](guides/CONTROLS.md#remote-play).

### Can I use a preset on another system?

Yes, but first check **Controls** for unsupported keys. Reassign or disable them before enabling game output. For example, the current macOS backend supports letters and numbers but has no function key mappings.

### How do I report an adapter or a problem?

Let the preview settle and watch Hz for 30 seconds. Record the usual range, adapter model, connection, OS, app version, vehicle profile and enabled inputs. Include the steps to reproduce any failure. Remove VINs, device identifiers and personal information before sharing logs.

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

## Contributing a Vehicle Profile

See [CONTRIBUTING.md](CONTRIBUTING.md) for the vehicle profile JSON schema and PR workflow, [Developer Tools guide](guides/SIGNAL-DISCOVERY.md) for a walkthrough, or [guides/LLM-MAPPING-PROMPT.md](guides/LLM-MAPPING-PROMPT.md) to map an unsupported car with an LLM.

## Support this project

<p align="center"><sub><sub>
  <a href="https://github.com/sponsors/NightMean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-github.png" width="184" height="37" alt="Sponsor NightMean on GitHub"></a>
  <a href="https://www.buymeacoffee.com/nightmean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-buy-me-a-coffee.png" width="132" height="37" alt="Buy me a coffee"></a>
  <a href="https://ko-fi.com/nightmean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-ko-fi.png" width="184" height="37" alt="Support me on Ko-fi"></a>
</sub></sub></p>

## License

OBD2Joy is licensed under the [Apache License 2.0](LICENSE). Third-party libraries and drivers retain their own licenses.
