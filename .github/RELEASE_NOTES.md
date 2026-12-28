# OBD2Joy 0.1.0 beta

First beta of OBD2Joy. It turns the steering wheel, pedals and cabin buttons of a parked car into a game controller or keyboard.

**Use it only in a parked car with the parking brake on and the engine off. Never play while driving.**

## Which file do I need?

| System | File |
| --- | --- |
| Windows 10/11 | `OBD2Joy_0.1.0_x64-setup.exe` |
| Ubuntu 24.04 and newer | `.deb` |
| Fedora and openSUSE | `.rpm` |
| Other Linux systems | `.AppImage` |
| macOS (Apple silicon and Intel) | `.dmg` |

The `.sig` files, the `.app.tar.gz` file and `latest.json` are for the update function in the app. You do not need to download them.

## What works

- Vehicle detection, live preview and output as Xbox 360 controller, keyboard or both.
- Vehicle profile for the [Škoda Octavia Mk3](https://github.com/NightMean/OBD2Joy/blob/main/guides/vehicles/SKODA-OCTAVIA-MK3.md). Steering and pedals may also work in other VW Group cars on the MQB platform, but this is not tested. In all other cars only the accelerator can work until somebody adds a profile.
- Developer Tools to find the signals of a new car.

## Before you install

- **Windows:** the installer has no publisher certificate, so Windows can show "Windows protected your PC". Select **More info → Run anyway**. Xbox 360 output needs the [ViGEmBus driver](https://github.com/nefarius/ViGEmBus/releases).
- **macOS:** allow the app under **System Settings → Privacy & Security** after the first start attempt. Only keyboard output is available.
- **Linux:** the files may not start on older systems such as Ubuntu 22.04 or Debian 12.

## Known limits

- An earlier version was tested in an Octavia Mk3 on Windows. This build was tested only with simulated data.
- The Linux and macOS versions have not been tested in use.
- With the generic profile and the ignition off, **Disconnect** can take up to 8 seconds.
- **Connect & identify** can replace a vehicle that you selected before you connected the adapter.

Please report problems in [Issues](https://github.com/NightMean/OBD2Joy/issues). Remove VINs and personal information from logs first.
