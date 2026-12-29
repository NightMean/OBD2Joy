# Supported vehicles

| Vehicle | Inputs | State |
| --- | --- | --- |
| [Škoda Octavia Mk3 (5E), 2013–2020](vehicles/SKODA-OCTAVIA-MK3.md) | Steering, accelerator, brake, gear selector, light switch, fog lights, central lock, Auto Stop | Tested in a car with DSG |
| Other VW Group cars on the MQB platform, 2012–2022 | Steering, accelerator, brake | Not tested. Check every input, and steering first |
| Any other car with OBD-II | Accelerator | Generic profile. Steering and brake need a vehicle profile |

Each tested vehicle has its own page with its inputs, special behavior and limits. The app shows the same kind of information under **Vehicles → Vehicle tips** and **Technical details**.

## Select your vehicle

**Dashboard → Connect & identify** recommends a profile. If it is wrong, choose **Select vehicle manually** and search by make, model, platform or tested transmission, for example `Octavia DSG`. OBD2Joy does not detect your gearbox. A tested transmission describes the test car and does not exclude others.

A response from the car does not prove that a sensor is correct. Before you play, select **Test controls** and move each control separately. Hold the steering wheel still on each side of center and check that the angle stays steady.

## Update the vehicle list

**Vehicles → Sync from GitHub** downloads new and changed profiles. If the download fails, the previous list stays active. A profile that was removed from GitHub stays on your computer with a notice.

## Import and export a profile

Disconnect, then use **Vehicles → Import JSON**. This also works offline. An imported copy takes priority over later updates from GitHub, and it cannot mark itself as verified.

To test a profile that somebody proposed on GitHub:

1. Download the **Raw** JSON file from the proposed change.
2. Import it and check any question about replacing a profile.
3. Select **Use This Vehicle**, then test the controls in preview.

If the profile needs a base profile that you do not have, ask the contributor to use **Vehicles → Export JSON**. This saves a complete copy in Downloads. Check the notes and pictures for personal information before you share a file.

## Add your vehicle

A new car needs steering, accelerator and brake. All other controls are optional.

Follow the [Developer Tools guide](SIGNAL-DISCOVERY.md) to find the signals, then the [contribution steps](../CONTRIBUTING.md) to share the profile.
