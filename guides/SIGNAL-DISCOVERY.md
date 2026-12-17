# Signal Discovery Guide (Mapping an Unsupported Car)

Most users do not need this page — if your car is already in the **Vehicles** database (or shares a platform like VAG MQB), use **Auto-Detect** on the **Drive** screen.

Use **Advanced → Signal Discovery** only when your car is not yet supported and you want to create a new vehicle profile.

> [!TIP]
> Want an AI assistant (ChatGPT, Claude, Gemini) to walk you through this step-by-step? Paste [LLM-MAPPING-PROMPT.md](LLM-MAPPING-PROMPT.md) into your chat and share your car's make, model, year, and scan output.

---

## 1. Key Terms (Plain English)

- **ECU (Control Unit):** A small computer inside your car. Steering, Engine, ABS/Brakes, and Climate Control are usually separate ECUs.
- **TX Header (Request ID):** The 3-character hex address you send a question *to* (for example, `7E0` = Engine ECU on almost all cars, `712` = Power Steering on VAG MQB).
- **RX Header (Response ID):** The 3-character hex address the ECU replies *from* (usually TX + `8` for standard OBD-II like `7E8`, or TX + `6A` on VAG MQB like `77C`).
- **OBD-II PID (`service: "01"`):** Standardized 2-hex-char sensor IDs (for example, `49` = Accelerator Pedal Position on most post-2008 cars).
- **UDS DID (`service: "22"`):** Manufacturer-specific 4-hex-char sensor IDs (for example, `180B` = Steering Wheel Angle on VAG MQB Power Steering).
- **Passive CAN (`ATMA`):** Listening to raw broadcast traffic on the CAN bus without sending requests. Works on older non-gateway cars or tapped internal CAN buses; modern gateway cars (like VAG MQB) block raw broadcasts on the OBD-II port.

---

## 2. Before You Start (Safety & Power)

1. **Park the car safely** (gear in Park/Neutral, handbrake engaged).
2. **Ignition ON (Engine OFF) vs. Engine Running:**
   - Ignition ON wakes up most ECUs, but power steering assist is off (heavy wheel) and the brake booster loses vacuum after 2–3 presses.
   - Ignition ON draws ~10–15A from the 12V battery. Turn off headlights/HVAC or idle the engine outdoors for long sessions.
3. **Always test in Preview Only mode first** so your car does not send unintended gamepad or keyboard inputs while you calibrate.

---

## 3. Step-by-Step Discovery Workflow

### Step A — Check Standard Accelerator First
Most post-2008 cars already support **OBD-II Mode `01` PID `49`** on Engine ECU (`7E0` / `7E8`). Select **Generic OBD-II Standard Fallback** on the Drive page and press the gas pedal to confirm.

### Step B — Scan an ECU for Readable DIDs
1. Open **Advanced → Signal Discovery** (keep **Passive CAN** unchecked for gateway cars).
2. Enter the target ECU's **TX Header** and **RX Header**, and a small **DID Range** (for example, `1800-1820`).
3. Click **Scan Range** to see which DIDs respond and how many bytes they return.

### Step C — Watch Live Byte Changes
1. Put the responding DIDs into **DIDs / Range** and click **Start Live Watch**.
2. Slowly turn the steering wheel left and right (or press and release the brake pedal).
3. Watch the **Live Byte Changes** table — bytes that change are highlighted in amber.
4. **Watch out for false positives:**
   - **Steering torque / velocity:** Jumps while turning and drops back to `0` when you hold the wheel still at 90°. You want **angle**, which stays steady when you hold the wheel turned.
   - **Motor / rotor angle:** Stays offset (e.g., `-80°`) when the wheel is straight. Center should read near `0`.

### Step D — Export & Share Your Profile
1. Enter your car's **Make** and **Model** at the bottom of the Discovery page and click **Save & Copy PR JSON**.
2. Fill in `signals` (decoded byte offset, length, signedness, endianness, scale) and `identification` (`vin_wmi`, `ecu_fingerprints` from `22 F1 87`) following [vehicle-profile.schema.json](../profiles/schema/vehicle-profile.schema.json).
3. Test it via **Vehicles → Import JSON** in **Preview Only** mode, then open a Pull Request (see [CONTRIBUTING.md](../CONTRIBUTING.md)).
