interface Props {
  angleDeg: number;
  steerX: number;
}

export function SteeringWheelSvg({ angleDeg, steerX }: Props) {
  const norm = Math.max(-1, Math.min(1, steerX / 32767));
  const barWidth = Math.abs(norm) * 100;
  const barLeft = norm >= 0 ? 110 : 110 - barWidth;

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
      <svg
        width="220"
        height="182"
        viewBox="0 0 220 182"
        style={{ maxWidth: "100%", height: "auto" }}
        aria-label="Steering wheel angle"
      >
        {/* Subtle calibration ticks at -90, 0, +90 */}
        <line x1="110" y1="6" x2="110" y2="14" stroke="#525663" strokeWidth="2" />
        <line x1="30" y1="86" x2="38" y2="86" stroke="#3a3d47" strokeWidth="2" />
        <line x1="182" y1="86" x2="190" y2="86" stroke="#3a3d47" strokeWidth="2" />

        <g transform={`translate(110 86) rotate(${angleDeg})`}>
          <circle cx="0" cy="0" r="64" fill="none" stroke="#24262e" strokeWidth="14" />
          <circle cx="0" cy="0" r="64" fill="none" stroke="#484b57" strokeWidth="1.5" />
          <line
            x1="0"
            y1="-56"
            x2="0"
            y2="-72"
            stroke="#f97316"
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          <line x1="-58" y1="0" x2="58" y2="0" stroke="#2e313b" strokeWidth="10" strokeLinecap="round" />
          <line x1="0" y1="0" x2="0" y2="58" stroke="#2e313b" strokeWidth="10" strokeLinecap="round" />
          <circle cx="0" cy="0" r="18" fill="#18191e" stroke="#484b57" strokeWidth="2" />
          <circle cx="0" cy="0" r="4" fill="#f97316" />
        </g>

        <rect x="10" y="164" width="200" height="8" rx="4" fill="#101114" stroke="#2a2c35" />
        <rect x={barLeft} y="164" width={barWidth} height="8" rx="4" fill="#f97316" />
        <line x1="110" y1="160" x2="110" y2="176" stroke="#7c808f" strokeWidth="1.5" />
      </svg>
      <div className="mono" style={{ fontSize: 13.5, display: "flex", gap: 10, alignItems: "center" }}>
        <span>
          {angleDeg >= 0 ? "+" : ""}
          {angleDeg.toFixed(1)}°
        </span>
        <span className="muted">Stick X: {steerX}</span>
      </div>
    </div>
  );
}
