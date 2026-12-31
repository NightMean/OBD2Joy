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
  simulate: boolean;
}

export function DiscoveryPage({ draft, onDraftChange, selectedPort, baudRate, simulate }: Props) {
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
        simulate,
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
          simulate,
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
              {showGuide ? "Hide Guide" : "How to Use"}
            </button>
            <label className="toggle">
              <input
                type="checkbox"
                checked={passiveCan}
                disabled={watching || scanning}
                onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ passiveCan: e.target.checked }); }}
              />
              Passive CAN (ATMA)
            </label>
          </div>
        </div>

        {showGuide && (
          <div className="help-box">
            {discovery.guide}
            <ul>
              <li><strong>TX / RX Header:</strong> The 3-character address of a car module (for example, <code>712 / 77C</code> for VAG Power Steering, <code>7E0 / 7E8</code> for Engine).</li>
              <li><strong>Scan Range:</strong> Probes a range of sensor IDs (DIDs) to list which ones reply.</li>
              <li><strong>Start Live Watch:</strong> Highlights changing bytes in amber as you turn the wheel or press pedals.</li>
              <li>{discovery.assistance}</li>
            </ul>
          </div>
        )}

        <div className="row" style={{ alignItems: "flex-end" }}>
          {!passiveCan ? (
            <>
              <div className="field" style={{ width: 100 }}>
                <label>TX Header</label>
                <input type="text" value={txHeader} disabled={watching || scanning} onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ txHeader: e.target.value }); }} />
              </div>
              <div className="field" style={{ width: 100 }}>
                <label>RX Header</label>
                <input type="text" value={rxHeader} disabled={watching || scanning} onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ rxHeader: e.target.value }); }} />
              </div>
              <div className="field" style={{ flex: 1, minWidth: 160 }}>
                <label>DIDs / Range</label>
                <input type="text" value={didSpec} onChange={(e) => { setNoReplies(false); onDraftChange({ didSpec: e.target.value }); }} />
              </div>
              <button className="btn" disabled={scanning || watching} onClick={handleScan}>
                <Search size={14} />
                {scanning ? "Scanning..." : "Scan Range"}
              </button>
            </>
          ) : (
            <>
              <div className="field" style={{ width: 140 }}>
                <label>CAN Filter (ATCF)</label>
                <input
                  type="text"
                  placeholder="e.g. 080"
                  value={canFilter}
                  disabled={watching || scanning} onChange={(e) => { setDiffs([]); setScanResults([]); setNoReplies(false); onDraftChange({ canFilter: e.target.value }); }}
                />
              </div>
              <div className="field" style={{ width: 140 }}>
                <label>CAN Mask (ATCM)</label>
                <input
                  type="text"
                  placeholder="e.g. 7F0"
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
            {watching ? "Stop Live Watch" : "Start Live Watch"}
          </button>
        </div>
      </div>

      {scanResults.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">Responding DIDs ({scanResults.length})</div>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>DID</th>
                <th>Bytes</th>
                <th>Hex</th>
                <th>u16 BE</th>
                <th>i16 BE</th>
                <th>ASCII</th>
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
          <div className="card-title">Live Byte Changes</div>
          <span className="muted">Move steering wheel, pedals, or buttons while watching</span>
        </div>
        {diffs.length === 0 ? (
          <div className="muted">No changes recorded yet.</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Bytes (highlighted = changed)</th>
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
