// Progress ring, used on the dashboard hero. SVG so it stays crisp at any size
// and needs no chart library.

export function Ring({
  value,
  size = 132,
  stroke = 11,
  caption = 'done',
  from = '#7ef0b6',
  to = '#7c5cff',
  track = 'rgba(255,255,255,0.12)',
  id = 'ring',
}: {
  value: number;
  size?: number;
  stroke?: number;
  caption?: string;
  from?: string;
  to?: string;
  track?: string;
  id?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = (clamped / 100) * c;

  return (
    <div className="ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <defs>
          <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          style={{ transition: 'stroke-dasharray 0.5s ease' }}
        />
      </svg>
      <div className="ring-center">
        <div className="pct">{Math.round(clamped)}%</div>
        <div className="cap">{caption}</div>
      </div>
    </div>
  );
}
