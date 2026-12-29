import { Coffee, CupSoda, Heart } from "lucide-react";
import { support as t } from "../locales/en/support";

/** The app may open only the addresses in src-tauri/capabilities/default.json. */
const LINKS = [
  { name: t.sponsors, url: "https://github.com/sponsors/NightMean", Icon: Heart, color: "#f472b6" },
  { name: t.coffee, url: "https://www.buymeacoffee.com/nightmean", Icon: Coffee, color: "#fbbf24" },
  { name: t.kofi, url: "https://ko-fi.com/nightmean", Icon: CupSoda, color: "#f87171" },
];

export function SupportLinks({ onOpen }: { onOpen?: () => void }) {
  return <div className="support-links">
    {LINKS.map(({ name, url, Icon, color }) => <a key={name} className="btn" href={url} target="_blank" rel="noreferrer" onClick={onOpen}>
      <Icon size={17} color={color}/>{name}
    </a>)}
  </div>;
}
