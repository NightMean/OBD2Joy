<div align="center">
  <img src="assets/icon.png" alt="OBD2Joy icon" width="96">
  <h1>OBD2Joy</h1>
  <p>Turn your car's steering wheel, pedals, and cabin buttons into a real-time cross-OS game controller and keyboard over OBD-II, UDS, or CAN.</p>
</div>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-blue" alt="Supported platforms">
  <img src="https://img.shields.io/badge/built%20with-Tauri%20v2%20%2B%20Rust-orange" alt="Built with Tauri v2 and Rust">
</p>

[Getting started](#getting-started) · [Supported OBD adapters](#supported-obd-adapters) · [FAQ](#faq) · [Build from source](#building-from-source)

## Features

- **Vehicle detection** uses the VIN, a limited set of ECU identifiers and live signal checks to recommend a vehicle profile.
- **Modular Vehicle Profiles:** Community-extensible JSON vehicle definitions with `extends` platform inheritance (for example, `vag/skoda_octavia_mk3` extends `vag/mqb_base`), strictly separated from game control bindings.
- **Gamepad, Keyboard, and Hybrid Bindings:** Map any vehicle signal to virtual Xbox 360 axes and buttons, keyboard keys (with interactive click-to-capture binding), or both simultaneously — with per-binding deadzone, curve, invert, and hysteresis thresholds.
- **Live Telemetry HUD:** Real-time rotating steering wheel, brake and accelerator gauges, controller update rate (`Hz`), and active output indicators.
- **Developer Tools** let you scan UDS sensor IDs, watch UDS or passive CAN readings change, and build a vehicle profile.
- **Input preview** shows the readings and mapped controls before you enable game output.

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
- **macOS first start:** The app has no Apple Developer ID. Allow it under **System Settings → Privacy & Security** after the first start attempt.

## Supported OBD adapters

| Adapter | Connection | Reported update rate |
| --- | --- | --- |
| Vgate iCar Pro Bluetooth 5.0 | Bluetooth (SPP) | 3.4–4.0 Hz in Windows preview |

The Vgate readings were sampled over 30 seconds with steering, accelerator and brake enabled. Rates vary with the vehicle, profile and connection. A single sensor can update much faster than the complete set.

**What does Hz mean?** OBD2Joy counts completed controller updates per second. One update can include several vehicle readings. At 5 Hz, updates are about 200 ms apart. At 3 Hz, they are about 333 ms apart. Steering may feel uneven at that speed. Individual sensors can update less often. The counter cannot measure the full delay between moving the wheel and seeing the game respond.

Select **[?]** beside Hz for the estimated time between updates. Open **Help → Supported OBD adapters** to search offline by adapter model or connection. The connection filter appears when the list includes more than one connection type. The list covers tested adapter connections.

## Getting Started

1. Secure the vehicle with the parking brake. Keep the engine and propulsion off, including READY mode on a hybrid or EV. Follow the vehicle manual for accessory power. Never play while driving.
2. Open **Dashboard**. Connect a USB adapter or pair a Bluetooth serial adapter. On Windows, select **Open Bluetooth settings** to pair, then **Refresh** and choose the outgoing port. Windows may show a pairing notification even if the port already appears. Open it and enter the adapter PIN if asked. If you miss it, finish pairing in Bluetooth settings and retry. Change **Adapter speed** only if required.
3. Select **Connect & identify**. Check the detected model and signal responses. Use **Select vehicle manually** to search the vehicle database. For advanced troubleshooting, turn on **Settings → Show Developer Tools**.
4. The app restores your last usable preset. On first use it prefers **Xbox 360** for analog steering and pedals. **Keyboard** uses on/off key presses. **Hybrid** combines analog steering with keyboard pedals. Use **Customize controls** to edit the mappings. Select **Test controls** and verify that each physical control moves the right indicator. A previously matched setup can return directly to preview after a fresh scan.
5. When the controls respond correctly, select **Enable game output** in the top bar on any tab. Accept the parked-use notice. Select **Don’t show again** to skip it on this device. The app does not check the parking state. Check **Settings** for missing drivers.
6. **Stop output** returns to preview from any tab. **Disconnect** also closes the vehicle session. If the adapter reconnects after an error, check the inputs and enable output again.

For the Škoda Octavia Mk3, the steering indicator shows the measured wheel position. The bar below it shows the mapped stick output. When checking a vehicle profile, verify that the angle stays steady when you hold the wheel still on each side of center.

The Dashboard shows an analog clutch as a third pedal. **Additional inputs** shows switches, paddles and other readings defined by your profile. A digital clutch switch only reports on or off. To map a switch, open **Controls → Add Binding**, select the **Car Input**, then choose **Keyboard** or **Xbox Button** and save the preset. Check the on/off state in preview. A switch that stays on will hold the mapped key or button. The bundled profiles do not include Mute or A/C mappings.

**Octavia Mk3 cabin controls** appear under **Additional inputs** in live preview:
- **Light switch:** In **Controls → Add Binding**, select **Light switch**, choose **Off**, **Auto**, **Parking lights** or **Dipped headlights**, and assign a key or Xbox button. Each position holds its assigned output; leave Off unmapped to release it. The dial still operates the real lights, and the reading reflects dial position rather than high beams or whether the lamps are lit.
- **Fog lights:** Pull the light dial out one or two steps to switch between **Off**, **Front fog** and **Front + rear fog**. It reads from the same central electrics reply as Light switch (no extra polling traffic). Each position holds its assigned output; leave Off unmapped to release it.
- **Central lock:** Select **Central lock** and assign a key or Xbox button. The center console button still locks and unlocks the doors; OBD2Joy reads the locked state (On when locked, Off when unlocked), so it acts as a latched toggle switch.
- **Auto Stop:** Select **Auto Stop** and assign a key or Xbox button. The center console button still toggles the car’s Start-Stop system; OBD2Joy reads the amber LED state (On when the amber LED is lit, Off otherwise), so it acts as a latched toggle switch. Central electrics inputs are checked every fifth polling cycle, so brief changes can be missed.

**Gear selectors** can send a separate key or Xbox button for each position if the vehicle profile provides a direct position reading. In **Controls → Add Binding**, select the shifter, choose **Position**, then set the output. Repeat for each gear and save the preset. The selected output stays held until the position changes or the reading expires. Leave neutral unmapped to release the gear. Configure the same bindings in a game that supports individual gears. For sequential shifts, map the two paddle switches separately, or on the Octavia Mk3 DSG map **Shift up (+)** and **Shift down (−)** on **Gear selector** (`P`, `R`, `N`, `D`, `S`, `M`, `+`, `−`; polled on every cycle so `+`/`−` taps register quickly).

Only move an automatic/DSG gear selector out of Park with the **engine off** (ignition on only) and the **parking brake firmly applied on level ground**. Never shift out of Park with the engine running. The bundled profiles have no verified clutch or steering-wheel paddle readings yet. The app does not infer a gear from engine or road speed. Use simulated data to test other selector positions.

The app sends diagnostic read requests to the car, including during preview. It restricts the allowed addresses and operations in the [Rust read policy](src-tauri/src/vehicle/policy.rs). A response alone cannot confirm correct sensor identification. Preview keeps virtual keyboard and controller output off.

> [!TIP]
> When using remote-desktop or game-streaming software that supports controllers (such as Parsec or Moonlight), enable controller output, select a 3s delay and click **Tap A** in the HUD and switch focus to the remote window so the host registers Controller 1.

## FAQ

### Is my vehicle compatible?

**Vehicles → Sync from GitHub** checks the public catalog and downloads changed, compatible files. It requires public access to the repository. If the check or download fails, the previous catalog stays active. Profiles removed upstream stay available with a notice. Imported copies take priority over catalog updates. You can also import a JSON file offline.

To test a contribution, download the **Raw** JSON file from the proposed change on GitHub. Disconnect and select **Vehicles → Import JSON**. Check any replacement prompt, select **Use This Vehicle** and test the controls in preview. An imported file cannot grant itself verified status. For a profile that depends on an unavailable base, ask the contributor for **Vehicles → Export JSON**. This saves a standalone copy in Downloads with the inherited inputs included. Review notes and pictures before sharing the file.

Open **Vehicle tips** in Vehicles for model-specific questions. Tips for one input also appear under **Car Input** in Controls. Expand a question to see its answer and optional picture. Pictures travel inside the JSON and work offline.

Search **Vehicles** by make, model, platform or tested transmission. For example, search for `Octavia DSG`. **Vehicles → Technical details** shows which transmissions have been tested. The [Octavia Mk3 profile](profiles/vag/skoda_octavia_mk3.json) was tested with DSG. This describes the test car. OBD2Joy does not detect your gearbox or exclude other transmissions.

Check **Enabled controls**, then use **Dashboard → Connect & identify → Test controls**. Check each input separately. If detection chooses the wrong profile, select the vehicle manually. The generic profile tries the accelerator only. Steering, brake and cabin buttons need vehicle-specific readings.

### How do I add my vehicle?

Disconnect first. If you have a profile, use **Vehicles → Import JSON**. To create one, turn on **Settings → Show Developer Tools** and open **Developer Tools** in the sidebar. Enter the make and model. Select **Copy AI instructions** for guided assistance or use **Live Watch** to add a button or a single-byte analog input. Export the JSON to Downloads. An empty template needs input definitions. Follow the [Developer Tools guide](guides/SIGNAL-DISCOVERY.md) and [contribution steps](CONTRIBUTING.md).

### Why is my adapter missing or failing to connect?

Check power and pairing, then select **Refresh** on Dashboard. On Windows, try the outgoing Bluetooth COM port. Close other diagnostic apps that may hold the port. On Linux, a permission error means that your user is not in the serial port group. If initialization fails, check **Adapter speed** against the adapter manual. OBD2Joy needs a serial port. A Bluetooth version number alone cannot confirm compatibility. Direct BLE-only and Wi-Fi connections are unsupported.

### Why is the polling rate low? Would another adapter help?

The vehicle response times, number of requests and connection all affect Hz. Each switch between modules also takes time. Look for missing readings in preview and connection errors in **Logs**. For MQB vehicles, the adapter must support ISO-TP flow control with a custom address to receive multi-part brake readings reliably. Changing the game preset leaves vehicle polling unchanged. To compare adapters, keep the same vehicle, computer and profile. Change one thing at a time.

### Why does preview work but the game ignores my controls?

Check for at least one enabled mapping with a reading. Finish assigning keys and check **Settings** for missing drivers or permissions. Select **Enable game output**, focus the game and check the input type it expects. After a reconnect, test the controls and enable output again.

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

When moving a preset between systems, check **Controls** for unsupported keys. Reassign or disable them before enabling game output. For example, the current macOS backend supports letters and numbers but has no function key mappings.

## Manual GitHub Actions

Pushes, tags and pull requests do not start a build. Run the checks above locally to conserve Actions minutes.

- For hosted checks, choose **Actions → CI → Run workflow** and select the branch. The default runs the frontend build and profile checks. Choose `linux` or `all` to include desktop Rust tests.
- To build a draft release, use `gh workflow run release.yml --ref <version-tag>` with an existing `v*` tag that contains the manual workflow. The release job skips branches and other tags. The tag must match the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. The job signs updater artifacts with the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Follow the [signing key backup and recovery guide](guides/SIGNING.md) before moving to another computer. Check the signatures and the Windows, Linux and macOS entries in `latest.json` before publishing the draft.

**Settings → Check for Updates** uses the latest public GitHub release. Select **Install and restart** to install an available version. A private repository or an unpublished draft cannot supply an anonymous update.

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
