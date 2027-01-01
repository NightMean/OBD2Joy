## What changed?

Describe what users can now do and how you checked it.

## Vehicle contributions

Skip this section for unrelated changes.

A car is added only if you tested every control in a real car. See [Test in a real car](https://github.com/NightMean/OBD2Joy/blob/main/CONTRIBUTING.md#test-in-a-real-car).

- [ ] I tested every control of this profile in the real car. No reading is simulated or taken from another source.
- [ ] The car has steering, accelerator and brake.
- [ ] The files and pictures contain no personal data, such as a VIN, and I may share them.
- [ ] The profile has the status `community` and contains no keys or controller buttons.
- [ ] I added a page under `docs/vehicles/` and linked it from `docs/VEHICLES.md`.
- [ ] I did not change `profiles/index.json`.
- [ ] I ran `npm run names` and used the standard name of each control that has one.
- [ ] I ran `cargo test --locked --manifest-path profile-check/Cargo.toml`.

**Car:** make, model, generation, model year, gearbox

**Adapter and operating system:**

| Control | Result in the car | Also does in the car |
| --- | --- | --- |
| Steering | Full left: … ° / full right: … ° | |
| Accelerator | Released: … / fully pressed: … | |
| Brake | Released: … / fully pressed: … | |

Testers can download the raw JSON file from the changed files and add it in **Vehicles**.
