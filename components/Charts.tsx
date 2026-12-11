"use client";
import type { TokenAnalysis } from "@/lib/types";
import { pct, short, usd } from "@/lib/format";

const INK = "#111215";
const GREY = "#c9ccd3";
const ACCENT = "#1f5eff";
const WARM = "#e0531f";
const MUTED = "#6b7280";

/** Daily volume as thin segmented bars, a dashed 30-day average line and the current day highlighted. */
export function VolumeBars({ data, avg30 }: { data: { date: string; volumeUsd: number }[]; avg30: number | null }) {
  const rows = data.slice(-31);
  const w = 560;
  const h = 120;
  const top = 18;
  const max = Math.max(1, ...rows.map((r) => r.volumeUsd), avg30 ?? 0);
  const slot = w / Math.max(rows.length, 1);
  const bw = Math.max(3, Math.min(9, slot - 5));
  const seg = 4; // px per segment
  const Y = (v: number) => top + (1 - v / max) * (h - top);
  return (
    <svg viewBox={`0 0 ${w} ${h + 18}`} width="100%" role="img" aria-label="Daily trading volume">
      {rows.map((r, i) => {
        const bh = (r.volumeUsd / max) * (h - top);
        const n = Math.max(1, Math.round(bh / seg));
        const x = i * slot + (slot - bw) / 2;
        const last = i === rows.length - 1;
        return (
          <g key={r.date}>
            <title>{`${r.date}${last ? " (current partial day)" : ""}: ${usd(r.volumeUsd)}`}</title>
            {Array.from({ length: n }).map((_, k) => (
              <rect key={k} x={x} y={h - (k + 1) * seg + 1} width={bw} height={seg - 1.5} rx={1} fill={last ? ACCENT : bh < 1 ? "#eceef1" : GREY} />
            ))}
          </g>
        );
      })}
      {avg30 !== null && avg30 > 0 && (
        <g>
          <line x1={0} x2={w} y1={Y(avg30)} y2={Y(avg30)} stroke={INK} strokeDasharray="3 4" strokeWidth={1} opacity={0.55} />
          <rect x={w - 118} y={Y(avg30) - 18} width={118} height={16} rx={8} fill="#fff" stroke="#d6d8dd" />
          <text x={w - 59} y={Y(avg30) - 7} fontSize={10} textAnchor="middle" fill={INK} fontFamily="var(--mono)">
            30d avg {usd(avg30, { compact: true })}
          </text>
        </g>
      )}
      <text x={0} y={h + 14} fontSize={10} fill={MUTED} fontFamily="var(--mono)">{rows[0]?.date}</text>
      <text x={w} y={h + 14} fontSize={10} fill={MUTED} textAnchor="end" fontFamily="var(--mono)">today</text>
    </svg>
  );
}

/** Holder count over time as a dot-matrix strip. */
export function HoldersDots({ data }: { data: { date: string; holders: number }[] }) {
  const rows = data.slice(-30);
  if (rows.length < 2) return null;
  const w = 560;
  const h = 64;
  const min = Math.min(...rows.map((r) => r.holders));
  const max = Math.max(...rows.map((r) => r.holders));
  const span = Math.max(1, max - min);
  const levels = 8;
  const slot = w / rows.length;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label="Holder count over 30 days">
      {rows.map((r, i) => {
        const lvl = Math.round(((r.holders - min) / span) * (levels - 1)) + 1;
        return (
          <g key={r.date}>
            <title>{`${r.date}: ${r.holders.toLocaleString("en-US")} holders`}</title>
            {Array.from({ length: levels }).map((_, k) => (
              <circle key={k} cx={i * slot + slot / 2} cy={h - 4 - k * 7.5} r={2.4} fill={k < lvl ? (i === rows.length - 1 ? ACCENT : INK) : "#e6e7ea"} opacity={k < lvl ? 0.85 : 1} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** Observed vs model slippage for the largest recent sells (log size axis). */
export function CalibrationDots({ a }: { a: TokenAnalysis }) {
  const pts = a.calibration?.points ?? [];
  if (pts.length === 0) return <p className="note">No sells with a usable reference price in the window.</p>;
  const w = 560;
  const h = 150;
  const pad = 34;
  const xs = pts.map((p) => Math.log10(p.sizeUsd));
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs) + 1e-9;
  const ys = pts.flatMap((p) => [p.observedSlippage, p.modelSlippage]);
  const yMax = Math.max(0.002, ...ys);
  const yMin = Math.min(0, ...ys);
  const X = (v: number) => pad + ((v - x0) / (x1 - x0 || 1)) * (w - pad - 10);
  const Y = (v: number) => 10 + (1 - (v - yMin) / (yMax - yMin)) * (h - 10 - 20);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label="Observed versus model price impact of recent sells">
      <line x1={pad} x2={w - 10} y1={Y(0)} y2={Y(0)} stroke="#e4e5e9" />
      <text x={0} y={Y(yMax) + 4} fontSize={10} fill={MUTED} fontFamily="var(--mono)">{pct(yMax)}</text>
      <text x={0} y={Y(0) + 4} fontSize={10} fill={MUTED} fontFamily="var(--mono)">0%</text>
      {pts.map((p) => {
        const x = X(Math.log10(p.sizeUsd));
        return (
          <g key={p.txHash}>
            <line x1={x} x2={x} y1={Y(p.modelSlippage)} y2={Y(p.observedSlippage)} stroke="#e4e5e9" />
            <circle cx={x} cy={Y(p.modelSlippage)} r={3.6} fill="#fff" stroke={INK} strokeWidth={1.3}>
              <title>{`model ${pct(p.modelSlippage, 2)} for ${usd(p.sizeUsd)}`}</title>
            </circle>
            <circle cx={x} cy={Y(p.observedSlippage)} r={3.6} fill={WARM}>
              <title>{`observed ${pct(p.observedSlippage, 2)} for ${usd(p.sizeUsd)} (tx ${short(p.txHash)})`}</title>
            </circle>
          </g>
        );
      })}
      <text x={pad} y={h - 4} fontSize={10} fill={MUTED} fontFamily="var(--mono)">{usd(10 ** x0, { compact: true })}</text>
      <text x={w - 10} y={h - 4} fontSize={10} fill={MUTED} textAnchor="end" fontFamily="var(--mono)">{usd(10 ** x1, { compact: true })} sell size</text>
    </svg>
  );
}

/** Paper value as a bar: realizable part solid, haircut part hatched. */
export function HatchBar({ paper, realizable, mark }: { paper: number; realizable: number; mark: number }) {
  if (!(paper > 0)) return null;
  const keep = Math.max(0, Math.min(1, mark / paper));
  const extra = Math.max(0, Math.min(1 - keep, (realizable - mark) / paper));
  const lost = Math.max(0, 1 - keep - extra);
  return (
    <div className="hatchbar" role="img" aria-label={`Conservative mark ${pct(keep)} of paper value, haircut ${pct(lost)}`}>
      <div className="keep" style={{ width: `${keep * 100}%` }} />
      {extra > 0.0005 && <div className="gap" style={{ width: `${extra * 100}%` }} title="Model above the conservative mark" />}
      <div className="lost" style={{ width: `${lost * 100}%` }} />
      {lost > 0.04 && (
        <span className="tag" style={{ left: `calc(${(keep + extra) * 100}% + 8px)` }}>
          −{pct(1 - realizable / paper)} haircut
        </span>
      )}
    </div>
  );
}
