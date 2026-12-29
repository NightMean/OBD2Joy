# Supported vehicles

| Vehicle | Inputs | State |
| --- | --- | --- |
| [Škoda Octavia Mk3 (5E), 2013–2020](vehicles/SKODA-OCTAVIA-MK3.md) | Steering, accelerator, brake, gear selector, light switch, fog lights, central lock, Auto Stop | Works with the DSG gearbox |
| Other VW Group cars on the MQB platform, 2012–2022 | Steering, accelerator, brake | Not tested. Check every input, and steering first |
| Any other car with OBD-II | Accelerator | Basic. Steering and brake need a profile made for the car |

Each listed car has its own page with its inputs, special behavior and limits. The app shows the same kind of information in **Vehicles** and beside each control in **Controls**.

## Select your vehicle

**Dashboard → Connect & identify** recommends a profile. If it is wrong, select **Choose a car manually** and search by make, model, platform or gearbox, for example `Octavia DSG`. OBD2Joy does not detect your gearbox. With a different gearbox, the other controls can still work.

A response from the car does not prove that a sensor is correct. Before you play, select **Test controls** and move each control separately. Hold the steering wheel still on each side of center and check that the angle stays steady.

## Get new car profiles

**Vehicles → Get new car profiles** downloads new and changed profiles from GitHub. If the download fails, the previous list stays active. A profile that is no longer on GitHub stays on your computer.

## Add a profile from a file

Disconnect from the car. In **Vehicles**, open the menu with three dots and select **Add a profile from a file**. This also works offline. Your copy has priority over later versions from GitHub.

To test a profile that somebody proposed on GitHub:

1. Download the **Raw** JSON file from the proposed change.
2. Add it and answer the question about an existing profile.
3. Select **Use this car**, then test each control on the Dashboard.

If the profile needs a base profile that you do not have, ask the contributor to select **Save this profile to a file** in the same menu. This saves a complete copy in Downloads. Check the notes and pictures for personal information before you share a file.

## Add your vehicle

A new car needs steering, accelerator and brake. All other controls are optional. Test every control in the real car, because an untested car is not added.

Follow the [Developer Tools guide](SIGNAL-DISCOVERY.md) to find the signals, then the [contribution steps](../CONTRIBUTING.md) to share the profile.
