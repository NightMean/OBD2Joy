# OBD2Joy 0.8.0 beta

Turn your car into a game controller. OBD2Joy reads the steering wheel, pedals and buttons of a parked car through an OBD2 adapter, and turns them into Xbox 360 controller or keyboard input. This is the first public version.

**Use it only in a parked car with the parking brake on and the engine off. Never play while driving.**

## What it can do

- **Find the car:** **Connect & identify** recommends the vehicle profile. You can also choose the car yourself.
- **Show the controls live:** the Dashboard shows the steering wheel, the pedals, the gear selector and every switch, each with its key.
- **Play:** the game receives an Xbox 360 controller, keyboard keys or both. A preview shows everything before the output starts.
- **A layout for each game:** each layout has its own keys. A switch, a dial or a gear lever can have a key for each position.
- **Calibration for each car:** for example, 90° can give full steering, and a light press can give 100% brake.
- **Read only:** the app sends only read requests to the car. It blocks everything else, also for imported profiles.
- **Add a car:** Developer Tools help you find the signals of a car that is not in the list.

## Supported cars and adapters

- **Car:** [Škoda Octavia Mk3](https://github.com/NightMean/OBD2Joy/blob/main/docs/vehicles/SKODA-OCTAVIA-MK3.md), with 18 controls. Other cars do not work until somebody [adds a profile](https://github.com/NightMean/OBD2Joy/blob/main/docs/VEHICLES.md#add-your-vehicle) for them.
- **Adapter:** ELM327 v2.3 or later, or an STN adapter, with USB or classic Bluetooth. Tested with the Vgate iCar Pro Bluetooth 5.0. Adapters with only Bluetooth LE or Wi-Fi do not work.
- **CANable:** the open source adapter with the slcan firmware has support, but nobody has tested it in a car yet. Read the [guide](https://github.com/NightMean/OBD2Joy/blob/main/docs/CAN-ADAPTERS.md) first.

## Before you install

- **Windows:** the installer has no publisher certificate, so Windows can show "Windows protected your PC". Select **More info → Run anyway**. Controller output needs the [ViGEmBus driver](https://github.com/nefarius/ViGEmBus/releases).
- **macOS:** allow the app under **System Settings → Privacy & Security** after the first start attempt. Only keyboard output is available.
- **Linux:** the files may not start on older systems such as Ubuntu 22.04 or Debian 12.

## Known limits

- The app was tested in an Octavia Mk3 on Windows. The latest changes to the connection were tested only with simulated adapters.
- The Linux and macOS versions have not been tested in a car.
- The steering updates about 5 to 7 times per second, so it can feel uneven in fast games.
- **Connect & identify** can replace a vehicle that you selected before you connected the adapter.

Please report problems in [Issues](https://github.com/NightMean/OBD2Joy/issues).
