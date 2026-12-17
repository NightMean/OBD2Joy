# Contributing Vehicle Profiles

Adding a new car to **OBD2Joy** only requires a JSON file under `profiles/<brand>/<model>.json` and an entry in `profiles/index.json` — no Rust or TypeScript changes needed.

## Design Rules

1. **Vehicles define signals only.** Do not include Xbox buttons or keyboard keys inside a vehicle profile; game controls live in user Binding Presets.
2. **Use `extends` for shared platforms.** If your car shares ECUs with an existing platform base (for example, `vag/mqb_base`), set `"extends": "vag/mqb_base"` and only add your car's identification metadata and extra/overridden signals.
3. **Follow the JSON Schema.** Every profile must conform to `profiles/schema/vehicle-profile.schema.json`.

## Recommended Workflow

1. Connect your ELM327/STN adapter to the car (ignition ON, parked).
2. Open the **Discovery** tab in the app:
   - For gateway-protected cars, scan UDS DID ranges (`tx` / `rx` headers) and use **Start Live Watch** while turning the wheel or pressing pedals.
   - For non-gateway or tapped CAN buses, enable **Passive CAN (ATMA)** and watch changing bytes.
3. Click **Save & Copy PR JSON** to generate a valid Schema v1 template.
4. Fill in `identification` (`vin_wmi`, optional `vin_regex`, and `ecu_fingerprints` from `22 F1 87`) so other owners of the same car get instant auto-detection.
5. Add the file to `profiles/<brand>/<model>.json`, register it in `profiles/index.json`, and open a Pull Request. CI validates the schema and manifest automatically.
