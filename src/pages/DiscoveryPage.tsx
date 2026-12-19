import { useEffect, useState } from "react";
import { Radio, Search, Square, Download, HelpCircle } from "lucide-react";
import { api } from "../api";
import type { DiscoveredDid, SnifferDiffEvent, VehicleProfile } from "../types";

interface Props {
  selectedPort: string;
  baudRate: number;
  simulate: boolean;
  onProfileSaved: () => void;
}

export function DiscoveryPage({ selectedPort, baudRate, simulate, onProfileSaved }: Props) {
  const [passiveCan, setPassiveCan] = useState(false);
  const [txHeader, setTxHeader] = useState("712");
  const [rxHeader, setRxHeader] = useState("77C");
  const [didSpec, setDidSpec] = useState("1800-1820,F187");
  const [canFilter, setCanFilter] = useState("");
  const [canMask, setCanMask] = useState("");

  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<DiscoveredDid[]>([]);
  const [watching, setWatching] = useState(false);
  const [diffs, setDiffs] = useState<SnifferDiffEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(true);

  // Quick profile export fields
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    api.onDiscoveryDiff((ev) => {
      setDiffs((prev) => [ev, ...prev].slice(0, 60));
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const handleScan = async () => {
    setScanning(true);
    setError(null);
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
    } catch (e) {
      setError(String(e));
    } finally {
      setScanning(false);
    }
  };

  const handleToggleWatch = async () => {
    setError(null);
    if (watching) {
      await api.stopSniffer();
      setWatching(false);
    } else {
      setDiffs([]);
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
        });
        setWatching(true);
      } catch (e) {
        setError(String(e));
      }
    }
  };

  const handleExportTemplate = async () => {
    const slug = (s: string) =>
      s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "custom";
    const id = `${slug(make)}/${slug(model)}`;
    const draft: VehicleProfile = {
      schema_version: 1,
      min_app_version: "0.1.0",
      id,
      meta: {
        make: make.trim() || "Custom Make",
        model: model.trim() || "Custom Model",
        status: "community",
        contributors: [],
        notes: "Created with OBD2Joy Discovery Wizard.",
      },
      identification: {
        vin_wmi: [],
        vin_regex: [],
        ecu_fingerprints: [],
      },
      transport: {
        protocol: "iso15765_11bit_500k",
        mode: passiveCan ? "passive_can" : "uds_poll",
        adaptive_timing: "ATAT2",
        st_timeout_hex: "19",
        low_priority_every_n: 5,
        passive_can_filter: canFilter,
        passive_can_mask: canMask,
      },
      signals: {},
    };
    try {
      const json = await api.saveUserProfile(draft);
      await navigator.clipboard?.writeText(json);
      setExportMsg(`Saved template '${id}' locally. Add signal definitions and identification before importing the completed profile.`);
      onProfileSaved();
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <>
      {error && <div className="alert err">{error}</div>}
      {exportMsg && <div className="alert">{exportMsg}</div>}

      <div className="card">
        <div className="card-header">
          <div className="row" style={{ gap: 8 }}>
            <div className="card-title">Signal Discovery (Advanced)</div>
            <span className="badge compatible">For Unsupported Cars</span>
          </div>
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
                disabled={watching}
                onChange={(e) => setPassiveCan(e.target.checked)}
              />
              Passive CAN (ATMA)
            </label>
          </div>
        </div>

        {showGuide && (
          <div className="help-box">
            <strong>Only needed if your car is not in the Vehicles list yet.</strong> This tool finds raw sensor addresses in your car&apos;s computers (ECUs):
            <ul>
              <li><strong>TX / RX Header:</strong> The 3-character address of a car module (for example, <code>712 / 77C</code> for VAG Power Steering, <code>7E0 / 7E8</code> for Engine).</li>
              <li><strong>Scan Range:</strong> Probes a range of sensor IDs (DIDs) to list which ones reply.</li>
              <li><strong>Start Live Watch:</strong> Highlights changing bytes in amber as you turn the wheel or press pedals.</li>
              <li><strong>Need help?</strong> Read <code>guides/SIGNAL-DISCOVERY.md</code> or paste <code>guides/LLM-MAPPING-PROMPT.md</code> into an AI assistant to guide you step by step.</li>
            </ul>
          </div>
        )}

        <div className="row" style={{ alignItems: "flex-end" }}>
          {!passiveCan ? (
            <>
              <div className="field" style={{ width: 100 }}>
                <label>TX Header</label>
                <input type="text" value={txHeader} onChange={(e) => setTxHeader(e.target.value)} />
              </div>
              <div className="field" style={{ width: 100 }}>
                <label>RX Header</label>
                <input type="text" value={rxHeader} onChange={(e) => setRxHeader(e.target.value)} />
              </div>
              <div className="field" style={{ flex: 1, minWidth: 160 }}>
                <label>DIDs / Range</label>
                <input type="text" value={didSpec} onChange={(e) => setDidSpec(e.target.value)} />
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
                  onChange={(e) => setCanFilter(e.target.value)}
                />
              </div>
              <div className="field" style={{ width: 140 }}>
                <label>CAN Mask (ATCM)</label>
                <input
                  type="text"
                  placeholder="e.g. 7F0"
                  value={canMask}
                  onChange={(e) => setCanMask(e.target.value)}
                />
              </div>
            </>
          )}

          <button
            className={`btn ${watching ? "btn-danger" : "btn-primary"}`}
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
                  <td className="mono">{r.hex}</td>
                  <td className="mono">{r.u16_be ?? "—"}</td>
                  <td className="mono">{r.i16_be ?? "—"}</td>
                  <td className="mono muted">{r.ascii}</td>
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

      <div className="card">
        <div className="card-header">
          <div className="card-title">Create a vehicle profile template</div>
        </div>
        <p className="muted" style={{ marginBottom: 12 }}>
          Choose a unique make and model. This template replaces any local profile with the same ID.
        </p>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ flex: 1 }}>
            <label>Make</label>
            <input
              type="text"
              placeholder="e.g. Ford"
              value={make}
              onChange={(e) => setMake(e.target.value)}
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Model</label>
            <input
              type="text"
              placeholder="e.g. Focus Mk4"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" onClick={handleExportTemplate}>
            <Download size={14} /> Save &amp; Copy Template
          </button>
        </div>
      </div>
    </>
  );
}
