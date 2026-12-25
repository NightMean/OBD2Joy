export const connection = {
  connecting: "Connecting…",
  retry: "Try again",
  wait: "Wait until the connection attempt ends, then try again.",
  windowsSetup: "Plug in a USB adapter or pair a Bluetooth adapter in Windows, then select Refresh.",
  settings: "Open Bluetooth settings",
  notification: (name: string) => `If Windows asks to pair ${name}, open the notification and enter the adapter PIN if prompted.`,
  missed: "Missed the notification? Open Bluetooth settings and finish pairing. Close any other app using the adapter, then try again.",
  incoming: "This port waits for incoming connections. Pair the adapter in Windows, select Refresh and choose its outgoing port.",
  checking: "Checking the adapter and reading vehicle data…",
  delayed: "Still connecting. Check the adapter’s power and close other diagnostic apps.",
  missing: "No reply during scan",
  partial: "A missed reply can be temporary. Select Test controls to check the live readings.",
};
