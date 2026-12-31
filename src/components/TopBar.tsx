import type { ReactNode } from "react";
import { Square, Unplug } from "lucide-react";
import { frame as t } from "../locales/en/frame";
import type { TelemetrySnapshot } from "../types";
import { EnableOutput } from "./EnableOutput";

interface Props {
  car: string;
  /** A short message that replaces the connection state. */
  notice?: string;
  telemetry: TelemetrySnapshot;
  canEnable: boolean;
  /** Controls of the open page. */
  children?: ReactNode;
  onEnable: () => void;
  onStop: () => void;
  onDisconnect: () => void;
}

export function TopBar({ car, notice, telemetry, canEnable, children, onEnable, onStop, onDisconnect }: Props) {
  const { running, live, connected, status, error, hz } = telemetry;
  const state = notice ?? (!running ? status : live ? t.live : connected ? t.preview : status);
  return (
    <header className="topbar">
      <div className="car-state">
        <b title={car}>{car}</b>
        <span className={live ? "live" : error ? "error" : ""} title={connected ? t.hzTitle : undefined}>
          <i/>{state}{!notice && connected && hz > 0 && `, ${t.hz(hz)}`}
        </span>
      </div>
      <div className="topbar-actions">
        {children}
        {running && <>
          <button type="button" className="btn" onClick={onDisconnect}><Unplug size={17}/>{t.disconnect}</button>
          {live
            ? <button type="button" className="btn btn-stop" onClick={onStop}><Square size={17}/>{t.stop}</button>
            : <EnableOutput disabled={!canEnable} onEnable={onEnable}/>}
        </>}
      </div>
    </header>
  );
}
