# Contributing Vehicle Profiles

Add a JSON file under `profiles/<brand>/<model>.json`. Leave `profiles/index.json` unchanged, because a maintainer updates it when your car is merged. Use existing diagnostic routes where possible.

## Test in a real car

Test every control of the profile in a real car before you open a pull request. A simulated reading, a reading from a forum or an answer from an AI tool is not a test. The app shows no "Not tested" mark for a car in the list, so users expect that each control works.

Write these results in the pull request:

- The car: make, model, generation, model year and gearbox.
- The adapter and the operating system.
- Each control with its result on the Dashboard. For the steering, give the angle on both sides. For each pedal, give the reading when it is released and when it is fully pressed. For each lever or switch, name every position that you selected.
- Everything that the control also does in the car, for example "the button still locks the doors".

Remove a control that you could not test. A pull request without these results is not merged.

## Required controls

Every car in the list needs these readings, either in its own profile or inherited through `extends`:

- `steering_angle` (analog)
- `accelerator` (analog)
- `brake` (analog, or digital if the car reports only a brake switch)

Everything else is optional, including the clutch, the gear selector and buttons. The profile check refuses a car without the required controls. You can still add an incomplete profile on your own computer while you work on it.

## Control names

A layout finds a control by its name. The keys of a user work in your car only if your car uses the same names as the other cars. Use the names, kinds and position IDs from the [list of standard names](profiles/schema/control-names.json). Only `label` is visible in the app, so you can write there what the control is called in your car.

Run `npm run names` to compare your profile with the list. If your car has a control or a position that is not in the list, choose a new lowercase name and explain it in the pull request. Leave the list unchanged, because a maintainer adds the new name when your car is merged.

## Design Rules

1. **Vehicles define signals only.** Do not include Xbox buttons or keyboard keys inside a vehicle profile; keys and buttons belong to the layouts of the user.
2. **Use `extends` for shared platforms.** If your car shares ECUs with an existing platform base (for example, `vag/mqb_base`), set `"extends": "vag/mqb_base"` and only add your car's identification metadata and extra/overridden signals. Omit the entire `transport` object to inherit the parent settings. An explicit object replaces the parent settings and uses defaults for omitted fields.
3. **Record tested transmissions on the model.** If known, add `"tested_transmissions": ["DSG"]` under `meta` using the names of the transmissions you tested. Omit the field if unknown. The app shows it in **Vehicles** as **Supported gearbox**. It does not affect detection or carry over from a base profile.
4. **Describe available controls.** Use `clutch` for pedal travel (analog, with a calibrated range) or a pedal switch (digital). Use separate digital signals for paddle buttons. For bit-packed analog values (such as 12-bit or 14-bit steering angles), set optional `bit_shift` (LSB bit offset inside the decoded 1–4 byte word) and `bit_length` on a `numeric` decoder. If a control unit sends a fixed value while it has no reading, for example `7F FF` just after the ignition is switched on, set `no_reading` to that raw decimal value (32767), before `scale` and `bias`. Only include readings you can verify. A transmission label alone does not establish that an input is available.
5. **Follow the JSON Schema.** Every profile must conform to `profiles/schema/vehicle-profile.schema.json`. The app rejects unknown fields.
6. **Keep app versions in order.** `min_app_version` must not be lower than the value in any profile named by `extends`.

## Vehicle tips and pictures

Use **Developer Tools → Vehicle tips** to add a question and answer for a vehicle or an individual input. Explain where to find an unusual control and what the physical button also does in the car. **Vehicles** shows the answer without the question, so write an answer that is clear on its own. Leave out obvious controls and general setup instructions. Add a picture only when it clarifies the location. Use images you have permission to share. Remove personal information first.

Each profile can include up to 12 entries in `meta.tips`. Each entry has a `question` and an `answer`. An optional `signal` names a local or inherited input. Tips apply to the model that defines them. The editor embeds an optional JPEG in `jpeg` as up to 200,000 Base64 characters, without a URL prefix. The complete file must fit in 2 MiB. AI instructions exclude tips and images.

## Selector positions

Use `kind: "selector"` when the vehicle reports a distinct value for each physical position. Use a separate signal for each paddle or other independent switch. Give a gear lever the name `gear_selector`. Profiles describe readings only. A layout gives each position a key or a controller button.

This synthetic `decode` example illustrates the format. Obtain the actual source and codes from verified readings for that model.

```json
{
  "type": "selector",
  "byte_index": 0,
  "bit_mask": 15,
  "positions": [
    { "id": "neutral", "label": "Neutral", "value": 0 },
    { "id": "first", "label": "1st", "value": 1 },
    { "id": "second", "label": "2nd", "value": 2 },
    { "id": "third", "label": "3rd", "value": 3 },
    { "id": "reverse", "label": "Reverse", "value": 9 }
  ]
}
```

The decoder reads one byte at the zero-based index by default. Set `byte_length` to 2 for a two-byte position, most significant byte first. It applies the mask without shifting bits. The [Octavia light switch](profiles/vag/skoda_octavia_mk3.json) uses both bytes to distinguish `10 00` (parking lights, 4096) from `00 10` (dipped headlights, 16).

Use unique masked values. Use the [standard position IDs](profiles/schema/control-names.json), even when the raw codes differ. Include neutral if the vehicle reports it. An unknown code or a short payload clears the previous reading. The existing passive CAN timeout also applies. A control that only reports neutral cannot identify individual gears.

## Turn signals

If the car reports each flash of the lamps, add a digital input for each lamp and one selector with the source `lamps`. The app then shows only the selector and presses a key once, not at each flash. Bit 0 of the value is the first lamp and bit 1 is the second, so `3` means the hazard lights. Set `off_after_ms` longer than the dark part of a flash. See `turn_signals` in the [Octavia example](profiles/vag/skoda_octavia_mk3.json).

## Read-only checks

Use OBD service `01` (two-digit PID on `7E0/7E8` or 29-bit `xxDA<ecu>F1`/`xxDAF1<ecu>`), OEM/KWP service `21` (two-digit local ID), or UDS `22` (four-digit DID) on a TX/RX pair from the table below, as enforced in the [Rust read policy](src-tauri/src/vehicle/policy.rs). Write services, routines, and arbitrary adapter commands are blocked in Rust, and frame counts are bounded to `0–15`. A new vehicle, module or read ID needs no Rust change if the car answers these services on a CAN bus with 500 or 250 kbit/s. Cars that use only another connection, such as K-line or Ethernet, do not work. Confirm each state and return to the starting state on hardware before submitting a profile.

| Address | Example | Used by |
| :--- | :--- | :--- |
| 11-bit, `700`–`7FF` | `712` / `77C` | Most cars |
| 11-bit, `200`–`6FF` | `6B4` / `694`, `61A` / `483`, `24B` / `64B` | Some Peugeot, Citroën, Fiat, Smart and General Motors cars |
| 11-bit with a module number | `6F1:12` / `612:F1`, `750:0F` / `758:0F` | BMW, MINI, some Toyota modules |
| 29-bit, `xxDAxxxx` | `18DA10F1` / `18DAF110` | Honda, Fiat, Chrysler, Renault and others |
| 29-bit, from `10000000` | `17FC0076` / `17FE0076` | Newer VW Group cars |

These examples come from other open source projects. Only the Octavia addresses were tested with this app. If many modules share one CAN ID, write the number of the module after a colon. In the RX header, write the first data byte of the reply, which is usually the tester `F1`. This needs an adapter with the commands `ATCEA` and, for a reply number other than `F1`, `ATCER`.

Broadcast addresses such as `7DF` and the lowest CAN IDs are blocked. Outside `700`–`7FF`, `xxDAxxxx` and `17FCxxxx`, the app first listens for 1.5 seconds. It does not use an address that the car itself sends, or that the adapter cannot check. These addresses need a fixed `protocol`, not `auto`. Switch the ignition on before you connect, because a sleeping car sends nothing. Without a reply for 10 seconds, the app listens again.

To make a car faster, `combined_reads` can name up to three inputs that one UDS `22` request reads. This works only if all their modules listen to the same address `tx`, and only with addresses from `700` to `7FF` without a module number. If all inputs of a request come from one module, the app sends it to the address of that module instead. Requests with only `low` priority inputs take turns, one in each cycle. While the game output is on, a turn without any input that has a key is used less often. The inputs of a request must come from different modules, or all from one module. Different modules can have the same ID, such as the left and the right door. For different modules, only one input can have a reply of more than one frame, and if a module knows more than one of the IDs, put its own input first. Name only one of the inputs that share an ID, because the others get the same reply. The app uses a separate read for each input that does not answer. See the [Octavia example](profiles/vag/skoda_octavia_mk3.json), and test it in the car.

Run `cargo test --locked --manifest-path profile-check/Cargo.toml` from the repository root. CI uses the same Rust loader and read policy as the app, including inherited and disabled signals. Passing this check does not verify a physical sensor or a vehicle model.

## Test a contribution before review

Open the proposed profile in the pull request and download the raw JSON. In **Vehicles**, select **Import a car from a file**, then select **Use this car**. If it needs a new base, add that file first or ask for a complete file. Check each control on the Dashboard. Your copy has priority over later versions from GitHub. Save an existing copy to a file before you replace it.

To reproduce readings without the car, add a small file under `profile-check/samples/<brand>/<model>.json`. See the [Octavia example](profile-check/samples/vag/skoda_octavia_mk3.json). Use decimal payload bytes after the response header, a signal ID and the expected decoded value. Use numbers for analog readings, raw selector codes and rotary counters, booleans for switches, and `null` for bytes that contain no reading. Omit VINs, device identifiers, timestamps and unrelated bytes. Preserve byte offsets. The profile check above runs the production decoder against these samples. This checks decoding, not the physical identity of the sensor.

## Recommended Workflow

1. Connect your ELM327/STN adapter to the car (ignition ON, parked).
2. Turn on **Developer Tools** in **Settings**, then open **Developer** in the sidebar.
   - For gateway-protected cars, scan UDS DID ranges (`tx` / `rx` headers) and use **Start Live Watch** while turning the wheel or pressing pedals.
   - For non-gateway or tapped CAN buses, enable **Passive CAN (ATMA)** and watch changing bytes.
3. Stop Live Watch and enter the make and model. Add the confirmed inputs or select **Copy AI instructions** for help. Follow the [Developer Tools guide](docs/SIGNAL-DISCOVERY.md) to save a complete JSON file and test it in the car.
4. Drafts without identification need manual selection. Detection prioritizes vehicle model matches and shared ECU checks within a limit of 12 identification reads. Fill in `identification` (`vin_wmi`, optional `vin_regex`, and `ecu_fingerprints` from `22 F1 87`) so other owners of the same car get instant auto-detection.
5. Add the file to `profiles/<brand>/<model>.json`, without a change to `profiles/index.json`. Add a page for the car under `docs/vehicles/` with its inputs, special behavior and limits, like the [Octavia Mk3 page](docs/vehicles/SKODA-OCTAVIA-MK3.md), and link it from [Supported vehicles](docs/VEHICLES.md). Run the local read-only checks, then open a pull request with your test results. Pushes and pull requests do not start CI. A maintainer can start **Vehicle profile check** with the number of your pull request. It checks the vehicle files with the code from `main`.
