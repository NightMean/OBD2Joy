import { discovery } from "../locales/en/discovery";
import { useEffect, useRef, useState } from "react";
import { Radio, Search, Square, HelpCircle } from "lucide-react";
import { api } from "../api";
import { ProfileBuilder, type ProfileDraft } from "../components/ProfileBuilder";
import type { DiscoveredDid, SnifferDiffEvent } from "../types";

export interface DeveloperDraft extends ProfileDraft {
  passiveCan: boolean;
  txHeader: string;
  rxHeader: string;
  didSpec: string;
  canFilter: string;
  canMask: string;
}

export const NEW_DRAFT: DeveloperDraft = {
  make: "", model: "", signals: {}, tips: [],
  passiveCan: false, txHeader: "712", rxHeader: "77C", didSpec: "1800-1820,F187", canFilter: "", canMask: "",
};

interface Props {
  draft: DeveloperDraft;
  onDraftChange: (patch: Partial<DeveloperDraft>) => void;
  selectedPort: string;
  baudRate: number;
}

export function DiscoveryPage({ draft, onDraftChange, selectedPort, baudRate }: Props) {
  const { passiveCan, txHeader, rxHeader, didSpec, canFilter, canMask } = draft;

  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<DiscoveredDid[]>([]);
  const [noReplies, setNoReplies] = useState(false);
  const generation = useRef(0);
  const [watching, setWatching] = useState(false);
  const [diffs, setDiffs] = useState<SnifferDiffEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(true);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    api.onDiscoveryDiff((ev) => {
      setDiffs((prev) => [ev, ...prev].slice(0, 60));
    }).then((fn) => {
      if (disposed) fn(); else unlisten = fn;
    });
    return () => {
      disposed = true;
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- This is a counter, and the cleanup must stop the newest scan.
      generation.current++;
      unlisten?.();
      void api.stopSniffer().catch(e => console.error("Could not stop Live Watch", e));
    };
  }, []);

  const handleScan = async () => {
    setScanning(true);
    setError(null);
    setScanResults([]);
    setNoReplies(false);
    try {
      const res = await api.scanUdsDids({
        port_name: selectedPort || null,
        baud_rate: baudRate,
        tx_header: txHeader,
        rx_header: rxHeader,
        did_spec: didSpec,
      });
      setScanResults(res);
      setNoReplies(res.length === 0);
    } catch (e) {
      setError(String(e));
    } finally {
      setScanning(false);
    }
  };

  const handleToggleWatch = async () => {
    setError(null);
    setNoReplies(false);
    if (watching) {
      try { await api.stopSniffer(); generation.current++; setWatching(false); }
      catch (e) { setError(String(e)); }
    } else {
      setDiffs([]);
      const current = ++generation.current;
      setWatching(true);
      try {
        await api.startSniffer({
          port_name: selectedPort || null,
          baud_rate: baudRate,
          passive_can: passiveCan,
          tx_header: txHeader,
          rx_header: rxHeader,
          did_spec: didSpec,
          can_filter: canFilter,
          can_mask: canMask,
        }, () => {
          if (current !== generation.current) return;
          setWatching(false);
          setError(discovery.stopped);
        });
      } catch (e) {
        if (current !== generation.current) return;
        setWatching(false);
        setError(String(e));
      }
    }
  };

  return (
    <>
      {error && <div className="alert err">{error}</div>}
      {noReplies && <div role="status" className="alert warn">{discovery.noReplies}</div>}

      <div className="card">
        <div className="card-header">
          <div className="card-title">{discovery.page}</div>
          <div className="row" style={{ gap: 12 }}>
            <button
              className="btn btn-sm"
              onClick={() => setShowGuide((v) => !v)}
            >
              <HelpCircle size={13} />
              {showGuide ? discovery.hideGuide : discovery.showGuide}
            </button>
            <label className="toggle">
              <input
                type="checkbox"
                checked={passiveCan}
                disabled={watching || scanning}
                onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ passiveCan: e.target.checked }); }}
              />
              {discovery.passive}
            </label>
          </div>
        </div>

        {showGuide && (
          <div className="help-box">
            {discovery.guide}
            <ul>
              <li><strong>{discovery.headers}</strong> {discovery.headersHelp.split("`").map((text, i) => i % 2 ? <code key={i}>{text}</code> : text)}</li>
              <li><strong>{discovery.scan}:</strong> {discovery.scanHelp}</li>
              <li><strong>{discovery.startWatch}:</strong> {discovery.watchHelp}</li>
              <li>{discovery.assistance}</li>
            </ul>
          </div>
        )}

        <div className="row" style={{ alignItems: "flex-end" }}>
          {!passiveCan ? (
            <>
              <div className="field" style={{ width: 100 }}>
                <label>{discovery.txHeader}</label>
                <input type="text" value={txHeader} disabled={watching || scanning} onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ txHeader: e.target.value }); }} />
              </div>
              <div className="field" style={{ width: 100 }}>
                <label>{discovery.rxHeader}</label>
                <input type="text" value={rxHeader} disabled={watching || scanning} onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ rxHeader: e.target.value }); }} />
              </div>
              <div className="field" style={{ flex: 1, minWidth: 160 }}>
                <label>{discovery.range}</label>
                <input type="text" value={didSpec} onChange={(e) => { setNoReplies(false); onDraftChange({ didSpec: e.target.value }); }} />
              </div>
              <button className="btn" disabled={scanning || watching} onClick={handleScan}>
                <Search size={14} />
                {scanning ? discovery.scanning : discovery.scan}
              </button>
            </>
          ) : (
            <>
              <div className="field" style={{ width: 140 }}>
                <label>{discovery.filter}</label>
                <input
                  type="text"
                  placeholder={discovery.example("080")}
                  value={canFilter}
                  disabled={watching || scanning} onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ canFilter: e.target.value }); }}
                />
              </div>
              <div className="field" style={{ width: 140 }}>
                <label>{discovery.mask}</label>
                <input
                  type="text"
                  placeholder={discovery.example("7F0")}
                  value={canMask}
                  disabled={watching || scanning} onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ canMask: e.target.value }); }}
                />
              </div>
            </>
          )}

          <button
            className={`btn ${watching ? "btn-danger" : "btn-primary"}`}
            disabled={scanning}
            onClick={handleToggleWatch}
          >
            {watching ? <Square size={14} /> : <Radio size={14} />}
            {watching ? discovery.stopWatch : discovery.startWatch}
          </button>
        </div>
      </div>

      {scanResults.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">{discovery.responding(scanResults.length)}</div>
          </div>
          <table className="table">
            <thead>
              <tr>
                {discovery.columns.map(name => <th key={name}>{name}</th>)}
              </tr>
            </thead>
            <tbody>
              {scanResults.map((r) => (
                <tr key={r.did}>
                  <td className="mono">0x{r.did}</td>
                  <td className="mono">{r.length}</td>
                  {r.hidden ? <td className="muted" colSpan={4}>{discovery.hidden}</td> : <>
                    <td className="mono">{r.hex}</td>
                    <td className="mono">{r.u16_be ?? "—"}</td>
                    <td className="mono">{r.i16_be ?? "—"}</td>
                    <td className="mono muted">{r.ascii}</td>
                  </>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div className="card-title">{discovery.changes}</div>
          <span className="muted">{discovery.changesHint}</span>
        </div>
        {diffs.length === 0 ? (
          <div className="muted">{discovery.noChanges}</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{discovery.sourceColumn}</th>
                <th>{discovery.bytesColumn}</th>
              </tr>
            </thead>
            <tbody>
              {diffs.slice(0, 20).map((d, idx) => (
                <tr key={`${d.source_id}-${idx}`}>
                  <td className="mono">{d.source_id}</td>
                  <td>
                    {d.bytes.map((b, bi) => (
                      <span
                        key={bi}
                        className={`byte-pill ${d.changed_indices.includes(bi) ? "changed" : ""}`}
                      >
                        {b.toString(16).toUpperCase().padStart(2, "0")}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ProfileBuilder draft={draft} onDraftChange={onDraftChange} passive={passiveCan} tx={txHeader} rx={rxHeader} filter={canFilter} mask={canMask}
        disabled={watching || scanning} readings={diffs} />
    </>
  );
}
