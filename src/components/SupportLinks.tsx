import { support as t } from "../locales/en/support";
import { BuyMeACoffeeLogo, GitHubSponsorsLogo, KofiLogo } from "./BrandLogos";

/** The app may open only the addresses in src-tauri/capabilities/default.json. */
const LINKS = [
  { name: t.sponsors, url: "https://github.com/sponsors/NightMean", Logo: GitHubSponsorsLogo },
  { name: t.coffee, url: "https://www.buymeacoffee.com/nightmean", Logo: BuyMeACoffeeLogo },
  { name: t.kofi, url: "https://ko-fi.com/nightmean", Logo: KofiLogo },
];

export function SupportLinks({ onOpen }: { onOpen?: () => void }) {
  return <div className="support-links">
    {LINKS.map(({ name, url, Logo }) => <a key={name} className="btn" href={url} target="_blank" rel="noreferrer" onClick={onOpen}>
      <Logo/>{name}
    </a>)}
  </div>;
}
