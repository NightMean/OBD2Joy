# Map a vehicle with Developer Tools

Most users do not need this page — if your car is already in the **Vehicles** database (or shares a platform like VAG MQB), use **Connect & identify** on the **Dashboard**.

To troubleshoot a profile or add a new vehicle, turn on **Developer Tools** in **Settings**. Open **Developer** in the sidebar.

> [!TIP]
> Want an AI assistant (ChatGPT, Claude, Gemini) to walk you through this step-by-step? Paste [LLM-MAPPING-PROMPT.md](LLM-MAPPING-PROMPT.md) into your chat and share only the vehicle details and relevant control samples. A scan hides the VIN and serial numbers.

---

## 1. Key Terms (Plain English)

- **ECU (Control Unit):** A small computer inside your car. Steering, Engine, ABS/Brakes, and Climate Control are usually separate ECUs.
- **TX Header (Request ID):** The 3-character hex address you send a question *to* (for example, `7E0` = Engine ECU on almost all cars, `712` = Power Steering on VAG MQB).
- **RX Header (Response ID):** The 3-character hex address the ECU replies *from* (usually TX + `8` for standard OBD-II like `7E8`, or TX + `6A` on VAG MQB like `77C`).
- **OBD-II PID (`service: "01"`):** Standardized 2-hex-char sensor IDs (for example, `49` = Accelerator Pedal Position on most post-2008 cars).
- **UDS DID (`service: "22"`):** Manufacturer-specific 4-hex-char sensor IDs (for example, `1812` = steering wheel position on the tested Škoda Octavia Mk3).
- **Passive CAN (`ATMA`):** Listening to raw broadcast traffic on the CAN bus without sending requests. Works on older non-gateway cars or tapped internal CAN buses; modern gateway cars (like VAG MQB) block raw broadcasts on the OBD-II port.

---

## 2. Before You Start (Safety & Power)

1. **Park the car safely** (gear in Park/Neutral, handbrake engaged).
2. Keep propulsion off. Follow the vehicle manual for accessory power. Stop if the controls cannot be used safely.
3. **Always test in the preview first** so your car does not send unintended gamepad or keyboard inputs while you calibrate.

---

## 3. Find the signals

Find the steering angle, the accelerator and the brake first. A car needs all three before it can be added to the list. Everything else is optional.

### Step A — Check Standard Accelerator First
Most post-2008 cars already support **OBD-II Mode `01` PID `49`** on Engine ECU (`7E0` / `7E8`). Select a serial port on **Dashboard**, select **Choose a car manually** and select **Any other car**. Choose **Use this car → Test controls** and check the accelerator on the Dashboard. Select **Disconnect** before opening **Developer Tools**.

### Step B — Scan an ECU for Readable DIDs
1. Open **Developer Tools** (keep **Passive CAN** unchecked for gateway cars).
2. Use read-only UDS `22` on valid 11-bit (`700–7FF`, excluding `7DF`) or 29-bit physical (`xxDAxxxx`, e.g. `18DA10F1`/`18DAF110`) diagnostic pairs per the [read policy](../src-tauri/src/vehicle/policy.rs), with at most 256 DIDs per scan. Enter the target ECU's **TX Header** and **RX Header**, and a small **DID Range** (for example, `1800-1820`). Profiles can also use service `21` (2-digit local ID, common on Toyota/Lexus/Subaru).
3. Click **Scan Range** to see which DIDs respond and how many bytes they return.

### Step C — Watch Live Byte Changes
1. Put the responding DIDs into **DIDs / Range** and click **Start Live Watch**.
2. Slowly turn the steering wheel left and right (or press and release the brake pedal).
3. Watch the **Live Byte Changes** table — bytes that change are highlighted in amber. For steering, compare center, a held left turn, a held right turn and center again. On the Octavia Mk3, DID `1812` stayed steady at each position. The first two bytes are a signed big-endian number. Multiply by −0.1 for degrees, with left negative. The third byte was `01` in each capture. DID `180B` could return near zero with the wheel still turned.
4. **Watch out for false positives:**
   - **Steering torque / velocity:** Jumps while turning and drops back to `0` when you hold the wheel still at 90°. You want **angle**, which stays steady when you hold the wheel turned.
   - **Motor / rotor angle:** Stays offset (e.g., `-80°`) when the wheel is straight. Center should read near `0`.

### Step D — Export & Share Your Profile
1. Stop Live Watch. Enter the make and model. Choose a reading and give the control a name. For a button, select the byte and bit that changed. For a single-byte analog sensor, enter the measured minimum and maximum. Indices start at zero. Select **Add input**. Repeat for other inputs in the same transport mode.
2. Select **Export JSON** and choose where to save the profile. The app does not install it or submit it to GitHub. If no inputs exist, **Export template** creates an empty starting file.
3. For complex signals, choose **Copy AI instructions**. Review the text and the draft before sending it to your assistant. No adapter port, raw scan, or VIN is added automatically. Ask for a downloadable profile that matches the [schema](../profiles/schema/vehicle-profile.schema.json).
4. In **Vehicles**, open the menu with three dots and select **Add a profile from a file**. Select **Use this car** and check every control on the Dashboard. Save a previous copy to a file before you replace it. [Share the results](../CONTRIBUTING.md).
