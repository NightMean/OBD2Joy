# Škoda Octavia Mk3 (5E), 2013–2020

Tested on a 5E with the EA288 TDI engine, a DSG gearbox and a Vgate iCar Pro Bluetooth 5.0 adapter. Other engines and the manual gearbox are not tested. [Profile file](../../profiles/vag/skoda_octavia_mk3.json)

> [!CAUTION]
> Move the gear selector out of Park only with the engine off, the ignition on and the parking brake firmly applied on level ground. Return it to Park when you finish.

## Inputs

| Input | Reading | Checked |
| --- | --- | --- |
| Steering wheel | Angle, −180° to 180° by default | Every cycle |
| Accelerator | Pedal travel | Every cycle |
| Brake | Brake pressure, 35 bar at full travel by default | Every cycle |
| Gear selector | `P`, `R`, `N`, `D`, `S`, `M`, `+`, `−` | Every cycle |
| Turn signals | Off, Left, Right, Hazard lights | Every cycle |
| Light switch | Off, Auto, Parking lights, Dipped headlights | Every fifth cycle |
| High beam | On while the high beam is on or flashes | Every fifth cycle |
| Fog lights | Off, Front fog, Front + rear fog | Every fifth cycle |
| Wipers | On while the front wipers move | Every fifth cycle |
| Front spray, Rear spray | On while the lever is held | Every fifth cycle |
| Climate control | On while it runs | Every fifth cycle |
| Air recirculation | On while the air flap is set to recirculation | Every fifth cycle |
| Driver seat heating, Passenger seat heating | Off, Level 1, Level 2, Level 3 | Every fifth cycle |
| Child lock | On when the button on the driver door is on | Every fifth cycle |
| Central lock | On when the car is locked | Every fifth cycle |
| Auto Stop | On when the amber light on the button is lit | Every fifth cycle |

The profile also contains engine speed and vehicle speed, which are off by default. It has no clutch, steering wheel buttons or climate controls.

See [Map and test controls](../CONTROLS.md) to assign a key or button to an input.

## Good to know

- **The controls still work in the car.** The light dial switches the real lights, the central lock button locks the doors, and the Auto Stop button changes the Start-Stop system.
- **Central lock and Auto Stop stay on.** They act as on/off switches in the car. For the same key at each press of the button, set a key for **Each change**.
- **Climate control, air recirculation, seat heating and child lock** also stay on until you press the button again. The app cannot read the temperature, AUTO or the rear window heating.
- **Turn signals:** The app presses the key once when the lamps start to flash, and not at each flash. The hazard lights have their own key and do not press the keys for left and right. It needs up to one second to notice that the flashing stopped. The app reads the lamps from the control units of the two front doors, not the lever or the hazard button. If the car flashes both sides for another reason, the app can also show the hazard lights.
- **Lights and fog lights:** Each position has its own key or button. The reading shows the position of the dial. It does not show whether a lamp is lit. Pull the dial out one or two steps for the fog lights.
- **One request for steering and pedals:** With an **ELM327**, the app can read the steering angle, accelerator and brake in one request. It can read the gear selector and turn signals in another. All control units in the car receive these read-only requests. If an answer is missing, the app asks that control unit again. With a **CANable**, it asks each control unit separately.
- **High beam:** It works when you push the lever away and when you pull it to flash.
- **Wipers:** The reading comes from the front wipers and not from the lever, so it does not show the speed. At the interval position, each wipe counts as on. The rear wiper has no reading.
- **Controls without a key** are checked less often while the game output is on, so their tiles can be a few seconds late. This keeps the steering fast.
- **Quick changes can be missed** on inputs that are checked every fifth cycle, such as a short flash of the high beam or a short spray. Hold the lever for about one second.
- **Sequential shifting:** Map **Shift up (+)** and **Shift down (−)** on **Gear selector**.
- **Brake and adapter:** The brake reading has more than one part. The adapter must support ISO-TP flow control with a custom address.
- **Engine off:** The steering wheel is heavier. The brake pedal becomes stiff after a few presses and reaches about 15–20 bar, so the gauge stays below 100%. Use [Calibrate](../CONTROLS.md#calibrate-the-steering-and-pedals) with the engine off to get 100% at the pressure that you can reach, and to need less steering.
- **Battery:** A long session with the ignition on and the engine off drains the 12 V battery. Turn off the lights and the climate control.
