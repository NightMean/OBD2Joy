import { vehicles as t } from "../locales/en/vehicles";

/** A sentence with a link to the guide for a new car. */
export const AddYourCar = ({ text }: { text: string }) => <>{text} <a className="guide-link" target="_blank" rel="noreferrer"
  href="https://github.com/NightMean/OBD2Joy/blob/main/docs/VEHICLES.md#add-your-vehicle">{t.addYourCar}</a></>;
