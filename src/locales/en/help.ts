export const help = {
  title: "Help",
  search: "Search questions",
  searchAdapters: "Search by adapter or connection",
  clear: "Clear search",
  empty: "No matches. Try “Bluetooth”, “brake” or “Hz”.",
  adapters: "Supported OBD adapters",
  adapter: "Adapter model",
  connection: "Connection",
  connections: { bluetooth: "Bluetooth (SPP)", usb: "USB" },
  allConnections: "All connections",
  noAdapters: "No matching adapters.",
  reset: "Reset filters",
  previous: "Previous",
  next: "Next",
  range: (first: number, last: number, total: number) => `${first}–${last} of ${total}`,
  rate: "Reported rate",
  rateValue: (hz: string, estimated?: boolean) => estimated ? `${hz} Hz (estimate)` : `${hz} Hz`,
  noRate: "Not recorded",
  reportNote: "Update rates vary with the vehicle, profile and connection.",
  faq: "FAQ",
  hzTitle: "Controller update rate (Hz)",
  hzExplanation: "Hz counts completed controller updates per second. One update can include several vehicle readings.",
  interval: (ms: number) => `About ${ms} ms between updates at this rate.`,
  open: "View supported OBD adapters",
};

export const questions = [
  {
    question: "What does the polling rate (Hz) mean?",
    answer: `${help.hzExplanation} At 5 Hz, updates arrive about 200 ms apart. At 3 Hz, it takes about 333 ms. This can make steering feel uneven. Individual sensors may update less often. Hz alone cannot tell you the total delay in a game.`,
  },
  {
    question: "Why is my update rate low or steering slow?",
    answer: "The adapter, connection, vehicle response times and number of requests all affect the rate. Check for missing readings in preview and connection errors in Logs. Compare adapters with the same car, computer and profile. Changing a key binding leaves the vehicle requests unchanged.",
    keywords: "lag latency delay performance slow polling hz",
  },
  {
    question: "Which OBD-II adapters work?",
    answer: "See Supported OBD adapters for tested setups. Use an ELM327-compatible adapter that provides a serial port over USB or Bluetooth Classic (SPP). Check the exact model before buying. Bluetooth version alone cannot confirm support. OBD2Joy cannot connect directly to Bluetooth Low Energy (BLE) or Wi-Fi adapters.",
    keywords: "obd2 connector dongle STN wifi",
  },
  {
    question: "Why is my adapter missing or unable to connect?",
    answer: "Check adapter power. On Windows, open the pairing notification even if the adapter already appears in Dashboard. Enter the adapter PIN if asked. If the notification disappears, open Bluetooth settings and finish pairing. Select Refresh and choose the outgoing port. Close other diagnostic apps using the adapter. On Linux, add your user to the serial port group, usually dialout, if access is denied. For USB, reconnect the cable. Check Adapter speed against the manufacturer’s instructions if initialization fails.",
    keywords: "no serial ports found pairing busy ELM327 acknowledgement timeout failed",
  },
  {
    question: "Is my vehicle compatible?",
    answer: "Search Vehicles by make, model, platform or tested transmission. Check Enabled controls, then use Connect & identify on Dashboard. If detection picks the wrong model, choose Select vehicle manually. Use Test controls and check each input in preview. A response alone cannot confirm the correct mapping.",
    keywords: "supported cars database detect",
  },
  {
    question: "Does OBD2Joy detect my transmission?",
    answer: "No. Vehicles → Technical details lists the transmissions used to test a profile. For example, the Octavia Mk3 was tested with DSG. If you have a manual gearbox, check each control in preview. Your gearbox does not affect profile selection.",
    keywords: "automatic transmission gearbox DSG manual",
  },
  {
    question: "Why does only the accelerator work?",
    answer: "The generic OBD-II profile tries the accelerator only. Steering and brake need vehicle-specific readings. Check the selected profile in Vehicles. Unavailable means the profile lacks that enabled input. No reading means the app has no usable value for it.",
    keywords: "pedals steering wheel missing unsupported partial",
  },
  {
    question: "How do I add an unsupported vehicle?",
    answer: "Disconnect first. If you have a profile, use Vehicles → Import JSON. To create one, turn on Show Developer Tools in Settings. Open Developer Tools in the sidebar. Enter the make and model. Copy AI instructions for help, or stop Live Watch to add a button or single-byte analog input. Export the file, import it in Vehicles and test in preview.",
    keywords: "car create new profile scan CAN UDS",
  },
  {
    question: "Can I map Mute, A/C or another switch?",
    answer: "Look for Additional inputs on Dashboard. If your profile defines the input, use Controls → Add Binding, select Car Input and choose Keyboard or Xbox Button. Save the preset. A switch that stays on can hold the key down.",
    keywords: "button air conditioning climate",
  },
  {
    question: "Can I use a clutch pedal or shifter in a game?",
    answer: "Check Enabled controls in Vehicles. A clutch can report pedal travel or just on/off. For a gear selector, open Controls → Add Binding, choose the input and select a position. Assign a key or Xbox button for each gear. Leave neutral unmapped. The game must accept separate bindings for individual gears. Paddles use separate up and down bindings.",
    keywords: "H pattern gearbox gear shifter pedal shift selector",
  },
  {
    question: "Which control preset should I use?",
    answer: "Choose Xbox 360 for gradual steering and pedals. Keyboard sends on/off key presses. Hybrid keeps steering analog and sends key presses for the pedals. Check that the game supports the selected input types.",
    keywords: "WASD gamepad",
  },
  {
    question: "Can I turn the wheel less or press the pedals less?",
    answer: "Yes. Select Test controls, then Calibrate on Dashboard. Enter the steering angle that gives full steering, for example 90. Press each pedal fully and release it to set its range. The app saves this for each vehicle. Keyboard keys use the threshold in Controls instead.",
    keywords: "calibration calibrate steering range degrees rotation sensitivity brake weak",
  },
  {
    question: "Why is Enable game output disabled?",
    answer: "Finish assigning keys, then check that at least one enabled binding has a reading in preview. Check Settings for missing drivers or permissions. Windows controller output needs ViGEmBus. Linux needs access to /dev/uinput. On macOS, use Keyboard and allow Accessibility access.",
    keywords: "greyed out grayed out controller",
  },
  {
    question: "Preview works. Why doesn’t the game respond?",
    answer: "Select Enable game output, switch to the game and check its input settings. After a reconnect, test the controls and enable output again. For Parsec, select a 3s delay on Dashboard, click Tap A and focus the remote window before the countdown ends.",
    keywords: "remote streaming disconnected controller",
  },
  {
    question: "Does the app write to the car?",
    answer: "OBD2Joy sends diagnostic read requests to the vehicle. Profiles cannot issue arbitrary commands. Preview keeps game input off. Enable game output sends the mapped inputs to your computer. Use the app only while parked. It does not check the parking state.",
    keywords: "read only safety OBD CAN",
  },
  {
    question: "How can I report an adapter or a problem?",
    answer: "In preview, let the Hz reading settle and note the typical range over 30 seconds. Include the exact adapter model, connection, OS, app version, vehicle profile and enabled inputs. For errors, copy the Logs. They contain no VIN or other data that identifies the car.",
    keywords: "troubleshooting support benchmark",
  },
];
