# OBD2Joy 0.1.0 beta

First beta of OBD2Joy. It turns the steering wheel, pedals and cabin buttons of a parked car into a game controller or keyboard.

**Use it only in a parked car with the parking brake on and the engine off. Never play while driving.**

## What works

- Vehicle detection, a live Dashboard and output as Xbox 360 controller, keyboard or both.
- A separate layout with its own keys for each game.
- The virtual controller is connected as soon as the car is. It moves only while the game output is on.
- Vehicle profile for the [Škoda Octavia Mk3](https://github.com/NightMean/OBD2Joy/blob/main/docs/vehicles/SKODA-OCTAVIA-MK3.md). Steering and pedals may also work in other VW Group cars on the MQB platform, but this is not tested. In all other cars only the accelerator can work until somebody adds a profile.
- Calibration of the steering range and the pedals for each car. For example, 90° can give full steering.
- Options to start with the computer, start minimized and connect when the app opens.
- Developer Tools to find the signals of a new car.

## Before you install

- **Windows:** the installer has no publisher certificate, so Windows can show "Windows protected your PC". Select **More info → Run anyway**. Controller output needs the [ViGEmBus driver](https://github.com/nefarius/ViGEmBus/releases).
- **macOS:** allow the app under **System Settings → Privacy & Security** after the first start attempt. Only keyboard output is available.
- **Linux:** the files may not start on older systems such as Ubuntu 22.04 or Debian 12.

## Known limits

- An earlier version was tested in an Octavia Mk3 on Windows. This build was tested only with simulated data.
- The Linux and macOS versions have not been tested in use.
- With the generic profile and the ignition off, **Disconnect** can take up to 8 seconds.
- **Connect & identify** can replace a vehicle that you selected before you connected the adapter.

Please report problems in [Issues](https://github.com/NightMean/OBD2Joy/issues).
