import { CheckCircle2, AlertTriangle, Info, RefreshCw, ExternalLink, ArrowRight } from "lucide-react";
import appIcon from "../../assets/icon.svg";
import type { PrerequisiteItem } from "../types";

interface Props {
  prerequisites: PrerequisiteItem[];
  onRefresh: () => void;
  onFinish: () => void;
}

export function WelcomeScreen({ prerequisites, onRefresh, onFinish }: Props) {
  const missing = prerequisites.filter((p) => p.status === "missing");

  return (
    <div style={{ minHeight: "100dvh", display: "flex", padding: 24, background: "var(--bg)" }}>
      <div className="center-stage">
        <div className="row" style={{ gap: 14 }}>
          <img src={appIcon} alt="OBD2Joy" style={{ width: 44, height: 44, display: "block", flexShrink: 0 }} />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em" }}>
              Welcome to OBD2Joy
            </h1>
            <p className="muted">
              Turn your car&apos;s steering wheel, pedals, and buttons into a game controller or keyboard.
            </p>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div className="card-title">System Check</div>
            <button className="btn btn-sm" onClick={onRefresh}>
              <RefreshCw size={13} />
              Re-check
            </button>
          </div>

          <div className="prereq-list">
            {prerequisites.length === 0 ? (
              <div className="prereq-row">
                <div className="row" style={{ gap: 10 }}>
                  <CheckCircle2 size={18} color="#22c55e" />
                  <span style={{ fontSize: 13 }}>No external drivers required on this system.</span>
                </div>
              </div>
            ) : (
              prerequisites.map((item) => (
                <div key={item.id} className="prereq-row">
                  <div className="row" style={{ alignItems: "flex-start", gap: 10, flex: 1 }}>
                    {item.status === "ready" ? (
                      <CheckCircle2 size={18} color="#22c55e" style={{ marginTop: 2, flexShrink: 0 }} />
                    ) : item.status === "missing" ? (
                      <AlertTriangle size={18} color="#eab308" style={{ marginTop: 2, flexShrink: 0 }} />
                    ) : (
                      <Info size={18} color="#f97316" style={{ marginTop: 2, flexShrink: 0 }} />
                    )}
                    <div className="prereq-info">
                      <div className="row" style={{ gap: 8 }}>
                        <strong style={{ fontSize: 13 }}>{item.name}</strong>
                        <span
                          className={`badge ${
                            item.status === "ready"
                              ? "verified"
                              : item.status === "missing"
                              ? "missing"
                              : "generic"
                          }`}
                        >
                          {item.status === "ready"
                            ? "Installed"
                            : item.status === "missing"
                            ? "Not Installed"
                            : item.required_for}
                        </span>
                      </div>
                      <span className="muted">{item.detail}</span>
                    </div>
                  </div>
                  {item.action_url && (
                    <a
                      href={item.action_url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-sm btn-primary"
                    >
                      <ExternalLink size={13} />
                      {item.action_label ?? "Install"}
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn btn-primary" onClick={onFinish}>
            {missing.length > 0 ? "Continue (Keyboard / Preview Mode)" : "Get Started"}
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
