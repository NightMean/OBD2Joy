# Use a CANable adapter

The [CANable](https://canable.io/) is a small open source adapter that connects a USB port to a CAN bus. OBD2Joy can use it instead of an ELM327 adapter.

> [!IMPORTANT]
> Nobody has tested a CANable with OBD2Joy in a car yet. The code follows the source of the CANable firmware and was tested with an emulated adapter only. If you try it, please [report the result](https://github.com/NightMean/OBD2Joy/issues).

## What you need

- A CANable, CANable Pro or CANable 2.0 with the **slcan** firmware. The original adapters come with it, but some copies do not. With the candleLight firmware, the adapter has no serial port, so OBD2Joy cannot find it. The [online updater](https://canable.io/updater/) can change the firmware.
- A cable or a plug for the OBD port of the car.

Other adapters with slcan firmware can work too.

## Connect it

1. Switch off the termination resistor of the adapter. The bus of the car already has its own. The [CANable guide](https://canable.io/getting-started.html) shows the switch or jumper.
2. Connect these pins:

   | OBD port | Adapter |
   | --- | --- |
   | Pin 6 | CANH |
   | Pin 14 | CANL |
   | Pin 5 | GND |

   Do not connect pin 16. It has the 12 V of the battery.
3. Connect the OBD plug to the car, then connect the adapter to the computer by USB.
4. In OBD2Joy, choose the port of the adapter.
5. If the car uses 500 kbit/s, as most cars do, select **Connect & identify**. For a car with 250 kbit/s, select **Choose a car manually**, then **Test controls**. The app finds out which type of adapter it is. The baud rate has no effect.

## Limits

- The car must use CAN with 500 or 250 kbit/s, as set in its vehicle profile. A profile with the protocol `auto` works only with an ELM327 adapter.
- **Connect & identify** and Developer Tools always use 500 kbit/s. A wrong speed disturbs the bus, so do not use them in a car with 250 kbit/s.
- The CANable firmware has no mode that only listens. Also while you watch passive CAN, the adapter confirms the messages on the bus, as every control unit does. The app sends no requests during this time.
