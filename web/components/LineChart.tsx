'use client';
import { useState } from 'react';

const W = 320, H = 180, LEFT = 48, RIGHT = 44, TOP = 14, BOTTOM = 26;

/** One measure over versions. One axis, starting at zero; three measures get three charts. */
export function LineChart({ title, points, format, max }: {
  title: string; points: { label: string; value: number }[]; format: (v: number) => string; max?: number;
}) {
  const [hover, setHover] = useState<number>();
  const top = max ?? (Math.max(...points.map((p) => p.value)) * 1.15 || 1);
  const step = (W - LEFT - RIGHT) / Math.max(1, points.length - 1);
  const x = (i: number) => (points.length === 1 ? (LEFT + W - RIGHT) / 2 : LEFT + i * step);
  const y = (v: number) => TOP + (1 - v / top) * (H - TOP - BOTTOM);
  const last = points.length - 1;

  return (
    <figure className="card m-0">
      <figcaption className="mb-1 font-medium">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${title} by version`} onMouseLeave={() => setHover(undefined)}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(top * f)} y2={y(top * f)} stroke="var(--line)" />
            <text x={LEFT - 6} y={y(top * f) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">{format(top * f)}</text>
          </g>
        ))}
        {hover !== undefined && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={H - BOTTOM} stroke="var(--muted)" />}
        <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} fill="none" stroke="var(--series)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <g key={p.label}>
            <circle cx={x(i)} cy={y(p.value)} r={4} fill="var(--series)" stroke="var(--surface)" strokeWidth="2" />
            <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--muted)">{p.label}</text>
            <rect x={x(i) - Math.max(step, 40) / 2} y={0} width={Math.max(step, 40)} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
          </g>
        ))}
        <text x={x(last) + 8} y={y(points[last]!.value) + 4} fontSize="11" fill="var(--ink)">{format(points[last]!.value)}</text>
      </svg>
      <p className="text-xs m-0" style={{ color: 'var(--muted)', minHeight: 16 }}>
        {hover === undefined ? ' ' : `${points[hover]!.label}: ${format(points[hover]!.value)}`}
      </p>
    </figure>
  );
}
