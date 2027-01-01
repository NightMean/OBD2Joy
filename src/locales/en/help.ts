import type { Page } from "../../components/Rail";

export const help = {
  search: "Search help",
  topic: "Topic",
  all: "All",
  topics: { connecting: "Connecting", car: "Your car", controls: "Controls", game: "In the game", speed: "Speed", adapters: "Tested adapters" },
  empty: "No answer found.",
  open: {
    dashboard: "Open Dashboard", controls: "Open Controls", vehicles: "Open Vehicles", logs: "Open Logs", settings: "Open Settings",
  } as Partial<Record<Page, string>>,
  adapter: "Adapter",
  connection: "Connection",
  connections: { bluetooth: "Bluetooth", usb: "USB" },
  rate: "Updates per second",
  rateValue: (hz: string, estimated?: boolean) => estimated ? `${hz} (estimate)` : hz,
  noRate: "Not recorded",
  rateNote: "The speed also depends on the car.",
};

export type Topic = keyof typeof help.topics;

export interface Question {
  topic: Topic;
  question: string;
  answer?: string;
  steps?: string[];
  note?: string;
  /** A page of the app, or the list of tested adapters. */
  link?: Page | "adapters";
  /** Other words that people search for. */
  words?: string;
}

export const questions: Question[] = [
  {
    topic: "connecting", question: "Which adapters work?",
    answer: "Use an ELM327 adapter with USB or Bluetooth Classic (SPP). Bluetooth LE and Wi-Fi adapters do not work.",
    steps: ["Look at the tested adapters first.", "Check the exact model before you buy. The Bluetooth version alone does not tell you if it works."],
    note: "The CANable USB adapter with slcan firmware has support too, but nobody has tested it in a car yet.",
    link: "adapters", words: "obd2 connector dongle stn wifi ble buy can slcan candlelight",
  },
  {
    topic: "connecting", question: "The app does not find my adapter",
    steps: ["Check that the adapter has power.", "Plug in a USB adapter, or pair a Bluetooth adapter in the settings of your computer. Enter the PIN if you see a request.",
      "Select Refresh on the Dashboard and choose the port of the adapter. For Bluetooth on Windows, choose the outgoing port.", "Close other apps that use the adapter."],
    note: "On Linux, add your user to the dialout group if access is denied.",
    link: "dashboard", words: "missing serial port com pairing busy timeout failed connect usb",
  },
  {
    topic: "connecting", question: "Does the app change anything in the car?",
    answer: "No. The app sends only read requests to the car.",
    note: "Use the app only while the car is parked. The app does not check this.",
    words: "safe safety write can driving",
  },
  {
    topic: "car", question: "Does my car work?",
    steps: ["Search for your car in Vehicles. Only the cars in the list work.", "Connect and check each control on the Dashboard.", "If the app picked the wrong car, select the correct one in Vehicles."],
    link: "vehicles", words: "compatible supported detect list",
  },
  {
    topic: "car", question: "Does the gearbox matter?",
    answer: "The app does not detect it. Vehicles shows the supported gearbox. If you have a different one, check each control on the Dashboard first.",
    link: "vehicles", words: "automatic manual dsg transmission",
  },
  {
    topic: "car", question: "How do I add a new car?",
    steps: ["Turn on Developer Tools in Settings, then disconnect from the car.", "Open Developer in the sidebar.", "Enter the make and model, then add the controls.",
      "Export the profile and import it in Vehicles.", "Check every control on the Dashboard."],
    note: "If you already have a file, select Import a car from a file in Vehicles.",
    link: "settings", words: "create profile unsupported scan uds can json import",
  },
  {
    topic: "controls", question: "Can I have different keys for each game?",
    steps: ["Select the layout name at the top of the Dashboard.", "Add a new layout and enter the name of the game.", "Choose the keys for this game in Controls."],
    note: "The wheel and pedal calibration stays with the car, so you do it only once.",
    link: "dashboard", words: "layout mapping binding",
  },
  {
    topic: "controls", question: "Can I turn the wheel less or press less?",
    steps: ["Select the wheel or a pedal on the Dashboard, then select Calibrate.", "For the wheel, turn it or type the angle for full steering, for example 90°.", "For the pedals, press each one as hard as you want for 100%, or type the value."],
    note: "This is only for a stick or trigger. Keys have their own point in Controls. The app saves the calibration for each car.",
    link: "dashboard", words: "calibration sensitivity range degrees rotation brake weak 100%",
  },
  {
    topic: "controls", question: "Can I use the gears and the clutch?",
    steps: ["Open Controls and select the gear selector.", "Give each gear its own key.", "Leave neutral empty."],
    note: "The game must support a key for each gear. Some cars report the clutch only as on or off.",
    link: "controls", words: "h pattern shifter paddles pedal manual",
  },
  {
    topic: "controls", question: "Can I use another switch in the car?",
    answer: "Yes, if the profile of your car has it. Select it in Controls and record a key for each state that you need. For a key that switches something on and off in the game, use Each change.",
    link: "controls", words: "button lights wiper horn mute air conditioning",
  },
  {
    topic: "controls", question: "Controller or keys?",
    answer: "A controller gives gradual steering and pedals. A key is only on or off. You can mix both.",
    note: "On macOS, only keys work.",
    link: "controls", words: "xbox 360 keyboard wasd gamepad",
  },
  {
    topic: "game", question: "I cannot enable game output",
    steps: ["Give at least one control a key.", "Check on the Dashboard that this control moves.", "Check the controller driver in Settings."],
    note: "Linux needs access to /dev/uinput. macOS needs Accessibility access.",
    link: "settings", words: "disabled grey gray vigembus permission",
  },
  {
    topic: "game", question: "The game does not respond",
    steps: ["Select Enable game output.", "Switch to the game and check its input settings.", "If the game sees no controller, start the game again while the car is connected.", "If the game runs as administrator, also start OBD2Joy as administrator. Windows blocks keys to such a game.", "If this does not help, select Press A in the game, then switch to the game."],
    note: "Press A in the game also helps with Parsec. You can change the waiting time in Settings.",
    link: "dashboard", words: "remote streaming controller not detected",
  },
  {
    topic: "game", question: "How do I report a problem?",
    steps: ["Copy the build information in Settings.", "In Logs, turn on Verbose logging and repeat the problem.", "Export the logs. They contain nothing that identifies your car.", "Add the adapter model and your car, then open an issue on GitHub."],
    link: "logs", words: "bug error support",
  },
  {
    topic: "speed", question: "What does Hz mean?",
    answer: "It is how often the app updates the controls each second. At 5 Hz, a new value comes about every 200 ms. At 3 Hz, it is about every 333 ms.",
    words: "rate frequency polling",
  },
  {
    topic: "speed", question: "Why is the steering slow?",
    answer: "The adapter, the connection and the car set the speed. Your keys do not change it.",
    steps: ["Check Logs for missing replies.", "Try a different tested adapter with the same car and computer."],
    link: "logs", words: "lag latency delay performance hz",
  },
];
