export function BarList({
  rows,
  unit = "",
}: {
  rows: Array<{ label: string; value: number }>;
  unit?: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <div className="bars">
      {rows.map((row) => (
        <div className="bar-row" key={row.label}>
          <span>{row.label}</span>
          <div className="bar" aria-hidden>
            <span style={{ width: `${(row.value / max) * 100}%` }} />
          </div>
          <span>
            {row.value.toLocaleString("ko-KR")}
            {unit}
          </span>
        </div>
      ))}
    </div>
  );
}

export function Sparkline({
  points,
  label,
  compact = false,
}: {
  points: Array<{ x: string; y: number }>;
  label: string;
  compact?: boolean;
}) {
  if (points.length < 2) return <p className="muted small">표시할 시계열이 없습니다.</p>;
  const width = 640;
  const height = compact ? 72 : 140;
  const ys = points.map((point) => point.y);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const span = Math.max(compact ? 0.05 : 1, max - min);
  const coords = points.map((point, index) => {
    const x = (index / (points.length - 1)) * (width - 16) + 8;
    const y = height - 16 - ((point.y - min) / span) * (height - 32);
    return `${x},${y}`;
  });
  return (
    <svg className={compact ? "spark spark-compact" : "spark"} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <polyline fill="none" stroke={compact ? "var(--series)" : "var(--primary)"} strokeWidth="3" points={coords.join(" ")} />
      <text x="8" y="14" fontSize="12" fill="var(--muted)">
        {max.toLocaleString("ko-KR")}
      </text>
      <text x="8" y={height - 4} fontSize="12" fill="var(--muted)">
        {min.toLocaleString("ko-KR")}
      </text>
    </svg>
  );
}
