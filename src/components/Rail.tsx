import { Car, CircleHelp, Gauge, ScrollText, Settings, SlidersHorizontal, Wrench, type LucideIcon } from "lucide-react";
import appIcon from "../../assets/icon.svg";
import { frame as t } from "../locales/en/frame";

export type Page = "dashboard" | "controls" | "vehicles" | "logs" | "settings" | "developer" | "help";

interface Props {
  page: Page;
  developer: boolean;
  errors: number;
  update: boolean;
  onOpen: (page: Page) => void;
}

export function Rail({ page, developer, errors, update, onOpen }: Props) {
  const item = (id: Page, Icon: LucideIcon) => (
    <button key={id} type="button" className="rail-item" aria-current={page === id ? "page" : undefined} onClick={() => onOpen(id)}>
      <Icon size={22}/>
      <span>{t[id]}</span>
      {id === "logs" && errors > 0 && <span className="rail-count" aria-label={t.errors(errors)}>{errors > 99 ? "99+" : errors}</span>}
      {id === "settings" && update && <span className="rail-dot" role="img" aria-label={t.update}/>}
    </button>
  );
  return (
    <nav className="rail">
      <img src={appIcon} alt="OBD2Joy"/>
      {item("dashboard", Gauge)}
      {item("controls", SlidersHorizontal)}
      {item("vehicles", Car)}
      <div className="spacer"/>
      {developer && item("developer", Wrench)}
      {item("logs", ScrollText)}
      {item("settings", Settings)}
      {item("help", CircleHelp)}
    </nav>
  );
}
