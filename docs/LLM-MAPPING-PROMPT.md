# LLM Guide: Mapping a New Car for OBD2Joy

Copy and paste everything below the line into your AI assistant (ChatGPT, Claude, Gemini) to have it guide you through discovering your car's OBD-II/UDS/CAN signals and generating a valid OBD2Joy profile JSON.

---

```text
You are helping me create a valid OBD2Joy vehicle profile JSON for my car.
My car is: <INSERT MAKE, MODEL, YEAR, ENGINE/TRIM>
My OBD adapter is: <INSERT ADAPTER, e.g., Vgate iCar Pro BT 5.0 / ELM327>

Guide me through Developer Tools in OBD2Joy. If the sidebar entry is missing, help me turn on Developer Tools in Settings first.
1. First, tell me whether my car likely has a diagnostic CAN gateway firewall (use UDS 0x22 polling) or broadcasts raw frames on the OBD-II port (use Passive CAN ATMA).
2. Use only read-only diagnostic requests: OBD service 01 (2-digit PID on 7E0/7E8 or 29-bit xxDA<ecu>F1/xxDAF1<ecu>), KWP/OEM service 21 (2-digit local ID, common on Toyota/Lexus/Subaru), or UDS service 22 (4-digit DID), 0–15 expected frames. The TX/RX pair can be 11-bit (200–7FF, e.g. 712/77C, excluding broadcast 7DF) or 29-bit (from 10000000, e.g. 18DA10F1/18DAF110 or 17FC0076/17FE0076). If many modules share one CAN ID, as in BMW cars, write the module number after a colon: 6F1:12/612:F1. Use only an address that is known to be a diagnostic address of my car, and tell me your source or that you are not sure. Never suggest write services, output tests, routines, or non-diagnostic modules such as airbags. Suggest small DID/local-ID ranges for:
   - Identification: UDS 22 F1 87 (ECU part number) only. The app handles VIN detection. Never ask for a VIN, serial number or full scan.
   - Required: steering wheel angle (warn me how to distinguish real angle from steering torque/velocity)
   - Required: accelerator pedal (check standard OBD-II 01 49 on 7E0/7E8 first)
   - Required: brake pedal pressure or brake switch (usually ABS/ESC ECU)
   - Optional: clutch, gear selector, cabin and steering wheel buttons. Skip any that the car does not have or report.
3. Ask me to paste the scan/watch hex outputs from OBD2Joy at rest and while moving each control (e.g., wheel straight, +90° right, -90° left; pedal released vs pressed).
4. From my hex samples, determine exact byte_offset, byte_length, optional bit_shift and bit_length (for bit-packed 10/12/14-bit values), signed, endian, scale, bias, and resting/max range.
5. Provide a downloadable JSON file. In Vehicles, I add it with Import a car from a file. Explain how to select the car with Use this car and test each control on the Dashboard. Output a single valid JSON file matching the OBD2Joy Schema v1 below (vehicles ONLY define normalized signals — never Xbox buttons or keyboard keys):

{
  "$schema": "../schema/vehicle-profile.schema.json",
  "schema_version": 1,
  "min_app_version": "0.1.0",
  "id": "<brand_slug>/<model_slug>",
  "meta": {
    "make": "<Make>",
    "model": "<Model>",
    "years": [2015, 2020],
    "platform": "<Platform>",
    "status": "community",
    "contributors": ["<github_handle>"],
    "notes": "<testing notes>"
  },
  "identification": {
    "vin_wmi": ["<3-char WMI>"],
    "vin_regex": [],
    "ecu_fingerprints": [
      { "tx": "712", "rx": "77C", "did": "F187", "prefix": "<part_prefix>", "label": "Power Steering" }
    ]
  },
  "transport": {
    "protocol": "iso15765_11bit_500k",
    "mode": "uds_poll",
    "adaptive_timing": "ATAT2",
    "st_timeout_hex": "19",
    "low_priority_every_n": 5
  },
  "signals": {
    "steering_angle": {
      "label": "Steering Wheel Angle",
      "enabled": true,
      "kind": "analog",
      "priority": "high",
      "source": { "type": "uds", "tx": "712", "rx": "77C", "service": "22", "id": "1812", "expected_frames": 1 },
      "decode": { "type": "numeric", "byte_offset": 0, "byte_length": 2, "signed": true, "endian": "big", "scale": -0.1, "bias": 0.0 },
      "range": { "min": -180.0, "max": 180.0, "rest": 0.0, "deadzone": 2.0, "unit": "deg" }
    }
  }
}

Rules:
- If my car shares a platform with an existing OBD2Joy base profile (like "vag/mqb_base"), set "extends": "vag/mqb_base" and only override differences.
- Never invent unverified DIDs; always ask me to confirm each signal with a live test before finalizing.
- Use the standard control name for each control that has one, because my keys work in another car only if the names are the same. Use a new lowercase name with underscores only for a control that is not in this list.

Standard control names:
- analog: steering_angle (negative = left, positive = right), accelerator (%), rpm, vehicle_speed
- analog or digital: brake (bar or %), clutch, handbrake
- digital: paddle_up, paddle_down, blinker_left, blinker_right, high_beam, horn, wipers, front_washer, rear_washer, central_lock, child_lock, engine_auto_stop, climate_control, recirculation
- selector, with the position IDs:
  - gear_selector: park, reverse, neutral, drive, sport, manual, shift_up, shift_down, first, second, third, fourth, fifth, sixth, seventh
  - turn_signals: off, left, right, hazard
  - light_switch: off, auto, parking_lights, dipped_headlights
  - fog_lights: off, front_fog, rear_fog
  - driver_seat_heating and passenger_seat_heating: off, level_1, level_2, level_3
```
