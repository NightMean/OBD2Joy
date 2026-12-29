import { Star } from "lucide-react";
import appIcon from "../../assets/icon.svg";
import { support as t } from "../locales/en/support";
import { Dialog } from "./Dialog";
import { SupportLinks } from "./SupportLinks";
import "./support.css";

interface Props {
  hours: number;
  onLater: () => void;
  /** Also after a link was opened, because the user gave an answer. */
  onNever: () => void;
}

export function SupportPrompt({ hours, onLater, onNever }: Props) {
  return <Dialog label={t.question} className="support-prompt" onClose={onLater}>
    <div className="support-hours"><img src={appIcon} alt=""/><b>{t.hours(hours)}</b><span>{t.played}</span></div>
    <div className="support-ask">
      <div><h2>{t.question}</h2><p>{t.text}</p></div>
      <div className="support-options">
        <SupportLinks onOpen={onNever}/>
        <a className="btn" href="https://github.com/NightMean/OBD2Joy" target="_blank" rel="noreferrer" onClick={onNever}><Star size={17} color="#fbbf24"/>{t.star}</a>
      </div>
      <div className="support-answer">
        <button type="button" className="support-never" onClick={onNever}>{t.never}</button>
        <button type="button" className="btn" onClick={onLater}>{t.later}</button>
      </div>
    </div>
  </Dialog>;
}
