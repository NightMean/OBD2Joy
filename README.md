<div align="center">
  <img src="assets/icon.png" alt="OBD2Joy icon" width="96">
  <h1>OBD2Joy</h1>
  <p>Plug an OBD2 adapter into your car, connect it to your computer, and start a game. OBD2Joy turns each move of the steering wheel, pedals, and buttons into controller or keyboard input.</p>
  <p>
    <a href="https://github.com/NightMean/OBD2Joy/releases/latest"><img src="https://img.shields.io/github/v/release/NightMean/OBD2Joy?style=flat" alt="GitHub Release"></a>
    <a href="https://github.com/NightMean/OBD2Joy/releases"><img src="https://img.shields.io/github/downloads/NightMean/OBD2Joy/total?style=flat" alt="Downloads"></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/NightMean/OBD2Joy?style=flat" alt="License"></a>
    <a href="#requirements-and-compatibility"><img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-blue?style=flat" alt="Supported platforms"></a>
  </p>
  <p>
    <a href="#download">Download</a> ·
    <a href="#getting-started">Getting started</a> ·
    <a href="#supported-obd-adapters">Adapters</a> ·
    <a href="#supported-vehicles">Vehicles</a> ·
    <a href="#faq">FAQ</a> ·
    <a href="#building-from-source">Build from source</a>
  </p>
</div>

## Features

- **Live Dashboard** shows the wheel, the pedals, the gear lever and every switch of your car, each with its key.
- **A layout for each game** holds its own keyboard keys and Xbox 360 controller buttons. Press a key to assign it.
- **Calibration** sets how far you turn the wheel and press the pedals for 100% in the game. The app saves it for each car.
- **Preview** shows the readings and the keys before you enable game output.
- **Vehicle detection** uses the VIN, a limited set of ECU identifiers and live signal checks to recommend a vehicle profile.
- **Vehicle profiles** are JSON files that anyone can add. They are separate from the game controls, so you can use the same layout with different cars.
- **Developer Tools** let you scan UDS sensor IDs, watch UDS or passive CAN readings change, and build a vehicle profile.

## Screenshot

<p align="center">
  <img src="assets/dashboard.png" alt="Dashboard with the steering wheel, pedals, gear selector and switches of a Škoda Octavia Mk3, shown with simulated data" width="800">
</p>

## Download

Get the installer from the [latest release](https://github.com/NightMean/OBD2Joy/releases/latest).

> [!IMPORTANT]
> This is a beta. It was tested in a car only on Windows with a Škoda Octavia Mk3. The Linux and macOS versions have not been tested in a car. The Linux files may not start on systems older than Ubuntu 24.04, such as Ubuntu 22.04 or Debian 12.

> [!WARNING]
> The app has no publisher certificate, so the first start needs an extra step.
>
> - **Windows:** If **Windows protected your PC** appears, select **More info → Run anyway**.
> - **macOS:** After the first start attempt, allow the app under **System Settings → Privacy & Security**.

## Requirements and Compatibility

| OS | Serial / OBD Adapter | Virtual Keyboard | Virtual Gamepad |
| :--- | :--- | :--- | :--- |
| **Windows 10/11** | `COMx` (USB or Bluetooth SPP) | Win32 `SendInput` | ViGEmBus (Xbox 360) |
| **Linux (X11 & Wayland)** | `/dev/ttyUSB*`, `/dev/ttyACM*`, `/dev/rfcomm*` | Kernel `uinput` | Kernel `uinput` (native Xbox 360) |
| **macOS** | `/dev/cu.*` | CoreGraphics `CGEvent` (Accessibility permission) | Unavailable natively (Apple DriverKit restriction; use keys) |

- **Hardware:** ELM327 v2.3+ or STN-based OBD-II adapter (USB or Bluetooth SPP), or a [CANable](docs/CAN-ADAPTERS.md) (not tested in a car yet).
- **Controller output on Windows:** Requires the archived [ViGEmBus driver](https://github.com/nefarius/ViGEmBus/releases) (not required for keys).
- **Linux virtual input:** Requires read/write access to `/dev/uinput` (via `udev` rule or group membership).
- **Linux serial port:** Add your user to the group that owns the port (`dialout` on Debian and Ubuntu, `uucp` on Arch), then sign out and in.

## Getting started

> [!WARNING]
> Use OBD2Joy only in a parked car. Apply the parking brake and keep the engine off, including READY mode on a hybrid or electric car. Never play while driving. The app does not check this for you.

1. Turn on the ignition and connect the adapter by USB, or pair it by Bluetooth.
2. If you use a CANable, read the [CANable guide](docs/CAN-ADAPTERS.md) first. On **Dashboard**, choose the adapter port and select **Connect & identify**.
3. Check the detected vehicle, or select **Choose a car manually**.
4. Select **Test controls** and move each control. This is a preview and sends nothing to the game.
5. Select **Enable game output** and start the game.

[Map and test controls](docs/CONTROLS.md) explains layouts, calibration, switches and gear levers.

## Supported OBD adapters

| Adapter | Connection | Reported update rate |
| --- | --- | --- |
| Vgate iCar Pro Bluetooth 5.0 | Bluetooth (SPP) | 5.1–6.7 Hz on Windows |

These adapters were tested with steering, accelerator and brake enabled. Other ELM327 or STN adapters with a serial port can work too. The open source [CANable](docs/CAN-ADAPTERS.md) has support, but nobody has tested it in a car yet.

## Supported vehicles

| Vehicle | State |
| --- | --- |
| [Škoda Octavia Mk3 (5E)](docs/vehicles/SKODA-OCTAVIA-MK3.md) | Tested |

[Supported vehicles](docs/VEHICLES.md) lists the inputs of each car and explains how to get, add or share a profile.

## FAQ

### Is my car supported?

See [Supported vehicles](docs/VEHICLES.md). A car that is not in the list does not work yet. You can [add it](docs/VEHICLES.md#add-your-vehicle) with the built-in Developer Tools.

### Can the app change something in my car?

OBD2Joy only sends diagnostic read requests, also during preview. The [read policy](src-tauri/src/vehicle/policy.rs) in the app blocks everything else, including for imported profiles.

### Why is my adapter missing or failing to connect?

Check power and pairing, then select **Refresh** on Dashboard. On Windows, try the outgoing Bluetooth COM port. Close other diagnostic apps that may hold the port. On Linux, a permission error means that your user is not in the serial port group. On Windows, a pairing notification can ask for the adapter PIN. If initialization fails, check **Adapter speed** against the adapter manual. OBD2Joy needs a serial port. A Bluetooth version number alone cannot confirm compatibility. Direct BLE-only and Wi-Fi connections are unsupported.

### What does Hz mean, and why is it low?

Hz is the number of complete controller updates per second. At 5 Hz, an update arrives about every 200 ms, and at 3 Hz about every 333 ms. Steering can feel uneven at that speed. The number does not include the full delay between the wheel and the game.

The rate depends on the car, the adapter, the connection and the number of enabled inputs. A different layout does not change it. To compare adapters, use the same car, computer and profile. Look for missing readings in preview and for connection errors in **Logs**.

### Why does preview work but the game ignores my controls?

Check that at least one control has a key and moves on the Dashboard. Check **Settings** for a missing driver. Select **Enable game output**, focus the game and check the input type it expects. After a reconnect, test the controls and enable output again. If the game sees no controller, use [Press A in the game](docs/CONTROLS.md#if-the-game-sees-no-controller).

### How do I report an adapter or a problem?

Let the preview settle and watch Hz for 30 seconds. Record the usual range, adapter model, connection, OS, app version, vehicle profile and enabled inputs. Include the steps to reproduce any failure. For a problem with the adapter or a control, turn on **Verbose logging** in **Logs** and repeat the problem, then attach the file from **Export**. The logs contain no VIN or other data that identifies the car.

## Building from Source

### Prerequisites

- Node.js 22.18+ and npm
- Rust stable toolchain (`rustup`)
- **Windows:** Visual Studio C++ Build Tools
- **Linux:** `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libudev-dev`

### Run and Test

```bash
npm install
npm run check      # Linters, type check, tests and frontend build
npm run tauri dev
```

A development build also lists a **Simulator** port, so you can run the app without a car. The released app does not contain it.

## Contributing a Vehicle Profile

See [CONTRIBUTING.md](CONTRIBUTING.md) for the vehicle profile JSON schema and PR workflow, [Developer Tools guide](docs/SIGNAL-DISCOVERY.md) for a walkthrough, or [docs/LLM-MAPPING-PROMPT.md](docs/LLM-MAPPING-PROMPT.md) to map an unsupported car with an LLM.

## Support this project

<p align="center"><sub><sub>
  <a href="https://github.com/sponsors/NightMean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-github.png" width="184" height="37" alt="Sponsor NightMean on GitHub"></a>
  <a href="https://www.buymeacoffee.com/nightmean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-buy-me-a-coffee.png" width="132" height="37" alt="Buy me a coffee"></a>
  <a href="https://ko-fi.com/nightmean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-ko-fi.png" width="184" height="37" alt="Support me on Ko-fi"></a>
</sub></sub></p>

## Disclaimer

> [!IMPORTANT]
> Use OBD2Joy at your own risk. The authors are not responsible for any damage to your car, adapter or computer, or for any injury.

## License

OBD2Joy is licensed under the [Apache License 2.0](LICENSE). Third-party libraries and drivers retain their own licenses.
