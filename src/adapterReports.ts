interface AdapterReport {
  model: string;
  connection: "bluetooth" | "usb";
  vehicle: string;
  rateHz?: string;
  estimated?: boolean;
}

export const adapterReports: readonly AdapterReport[] = [
  {
    model: "Vgate iCar Pro Bluetooth 5.0",
    connection: "bluetooth",
    vehicle: "Škoda Octavia Mk3 (5E)",
    rateHz: "3–5",
    estimated: true,
  },
];
