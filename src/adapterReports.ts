interface AdapterReport {
  model: string;
  connection: "bluetooth" | "usb";
  rateHz?: string;
  estimated?: boolean;
}

export const adapterReports: readonly AdapterReport[] = [
  {
    model: "Vgate iCar Pro Bluetooth 5.0",
    connection: "bluetooth",
    rateHz: "3–5",
    estimated: true,
  },
];
