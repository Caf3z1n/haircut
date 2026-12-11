"use client";
import type { Holding, TokenAnalysis } from "@/lib/types";
import { days, pct, price, short, usd } from "@/lib/format";
import { SourceTag } from "./SourceTag";

function VolumeChart({ data }: { data: { date: string; volumeUsd: number }[] }) {
  const rows = data.slice(-30);
  const max = Math.max(1, ...rows.map((r) => r.volumeUsd));
  const w = 460;
  const h = 90;
  const bw = w / Math.max(rows.length, 1);
  return (
    <svg viewBox={`0 0 ${w} ${h + 16}`} width="100%" role="img" aria-label="Daily volume of the deepest pool">
      {rows.map((r, i) => {
        const bh = (r.volumeUsd / max) * h;
        const isLast = i === rows.length - 1;
        return (
          <rect key={r.date} x={i * bw + 1} y={h - bh} width={Math.max(1, bw - 2)} height={bh} fill={isLast ? "#b4441f" : "#9aa0a6"}>
            <title>{`${r.date}${isLast ? " (partial day)" : ""}: ${usd(r.volumeUsd)}`}</title>
          </rect>
        );
      })}
      <text x={0} y={h + 13} fontSize={10} fill="#6b6f75">{rows[0]?.date}</text>
      <text x={w} y={h + 13} fontSize={10} fill="#6b6f75" textAnchor="end">{rows[rows.length - 1]?.date}</text>
    </svg>
  );
}

function CalibrationChart({ a }: { a: TokenAnalysis }) {
  const c = a.calibration!;
  const pts = c.points;
  if (pts.length === 0) return <p className="note">No sells with a usable reference price in the last 24h.</p>;
  const w = 460;
  const h = 150;
  const pad = 30;
  const xs = pts.map((p) => Math.log10(p.sizeUsd));
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs) + 1e-9;
  const ys = pts.flatMap((p) => [p.observedSlippage, p.modelSlippage]);
  const yMax = Math.max(0.002, ...ys);
  const yMin = Math.min(0, ...ys);
  const X = (v: number) => pad + ((v - x0) / (x1 - x0 || 1)) * (w - pad - 8);
  const Y = (v: number) => 8 + (1 - (v - yMin) / (yMax - yMin)) * (h - 8 - 18);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label="Observed vs model slippage per sell trade">
      <line x1={pad} x2={w - 8} y1={Y(0)} y2={Y(0)} stroke="#e4e2dc" />
      <text x={2} y={Y(yMax) + 4} fontSize={10} fill="#6b6f75">{pct(yMax)}</text>
      <text x={2} y={Y(0) + 4} fontSize={10} fill="#6b6f75">0%</text>
      {pts.map((p) => (
        <g key={p.txHash}>
          <line x1={X(Math.log10(p.sizeUsd))} x2={X(Math.log10(p.sizeUsd))} y1={Y(p.modelSlippage)} y2={Y(p.observedSlippage)} stroke="#e4e2dc" />
          <circle cx={X(Math.log10(p.sizeUsd))} cy={Y(p.modelSlippage)} r={3.5} fill="none" stroke="#1b1d1f">
            <title>{`model ${pct(p.modelSlippage, 2)} for ${usd(p.sizeUsd)}`}</title>
          </circle>
          <circle cx={X(Math.log10(p.sizeUsd))} cy={Y(p.observedSlippage)} r={3.5} fill="#b4441f">
            <title>{`observed ${pct(p.observedSlippage, 2)} for ${usd(p.sizeUsd)} (tx ${short(p.txHash)})`}</title>
          </circle>
        </g>
      ))}
      <text x={pad} y={h - 3} fontSize={10} fill="#6b6f75">{usd(10 ** x0, { compact: true })}</text>
      <text x={w - 8} y={h - 3} fontSize={10} fill="#6b6f75" textAnchor="end">{usd(10 ** x1, { compact: true })} sell size (log)</text>
    </svg>
  );
}

function calibrationVerdict(ratio: number | null): string {
  if (ratio === null) return ".";
  if (ratio < 0.5) return ": recent sells moved the price less than the model predicts (liquidity near the price is deeper than the 50/50 approximation; the model is conservative for small sizes).";
  if (ratio > 2) return ": recent sells moved the price more than the model predicts (usable depth is thinner than listed reserves; the model is optimistic).";
  return `: within ${ratio >= 1 ? `${ratio.toFixed(1)}×` : `${(1 / ratio).toFixed(1)}×`} of each other.`;
}

export function TokenDetail({ h, a }: { h: Holding; a: TokenAnalysis }) {
  const j = a.jupiter;
  const totalReserve = a.pools.reduce((s, p) => s + p.reserveUsd, 0);
  return (
    <div className="panel">
      <div className="toolbar">
        <div>
          <b style={{ fontSize: 17 }}>{h.symbol ?? short(h.mint)}</b> <span className="muted">{h.name}</span>{" "}
          <a className="small muted" href={`https://www.geckoterminal.com/solana/tokens/${h.mint}?utm_source=haircut&utm_medium=referral`} target="_blank" rel="noreferrer">
            {short(h.mint)} ↗
          </a>
        </div>
        <span className="attrib">
          On-chain data powered by <a href="https://www.geckoterminal.com?utm_source=haircut&utm_medium=referral" target="_blank" rel="noreferrer">GeckoTerminal</a> via{" "}
          <a href="https://www.coingecko.com/en/api?utm_source=haircut&utm_medium=referral" target="_blank" rel="noreferrer">CoinGecko API</a>
        </span>
      </div>

      <div className="compare" style={{ marginBottom: 16 }}>
        <div>
          <div className="k">Paper value</div>
          <div className="v num">{usd(a.paperUsd)}<SourceTag label="Price" source={a.sources.price} /></div>
          <div className="small muted num">{price(a.priceUsd)} × {h.amount.toLocaleString("en-US", { maximumFractionDigits: 4 })}</div>
        </div>
        <div>
          <div className="k">Model: sell all now</div>
          <div className="v num">{usd(a.realizableUsd)}<SourceTag label="Pools used by the model" source={a.sources.pools} /></div>
          <div className="small muted">haircut {pct(a.haircutPct)}</div>
        </div>
        <div>
          <div className="k">Jupiter executable quote</div>
          <div className="v num">
            {j.status === "ok" ? usd(j.receiveUsd) : j.status === "no-route" ? "$0 (no route)" : j.status === "not-applicable" ? "n/a" : "unavailable"}
            <SourceTag label="Jupiter quote (read-only, not executed)" source={j.source} />
          </div>
          <div className="small muted">
            {j.status === "ok"
              ? `model ${j.modelGapPct !== null && j.modelGapPct >= 0 ? "+" : ""}${pct(j.modelGapPct)} vs quote · impact ${pct(j.priceImpactPct, 2)}`
              : j.message}
          </div>
        </div>
      </div>

      <div className="detail">
        <div className="card">
          <h3>Exit</h3>
          <dl className="kv">
            <dt>Days to exit (≤10% of 24h volume/day)</dt>
            <dd>{days(a.daysToExit)}</dd>
            <dt>24h volume, all pools</dt>
            <dd>{usd(a.volume24hUsd)}<SourceTag source={a.sources.price} label="24h volume" /></dd>
            <dt>Max sale at ≤1% price impact</dt>
            <dd>{usd(a.maxSellAt1PctUsd)}<SourceTag source={a.sources.pools} label="From pool reserves" /></dd>
            <dt>Max sale at ≤5% price impact</dt>
            <dd>{usd(a.maxSellAt5PctUsd)}</dd>
            <dt>Listed pool reserves (top {a.pools.length})</dt>
            <dd>{usd(totalReserve)}</dd>
          </dl>
          <p className="note">Price impact excludes pool fees; the sell-all estimate includes them.</p>

          <h3 style={{ marginTop: 16 }}>How the model splits the sale</h3>
          {a.sale && a.sale.allocations.length > 0 ? (
            <div>
              <div className="pool small muted"><span>Pool</span><span>Sell</span><span>Receive</span><span>Reserve</span></div>
              {a.sale.allocations.slice(0, 8).map((al) => (
                <div className="pool num" key={al.pool.address}>
                  <span title={al.pool.address}>
                    {al.pool.name}
                    <span className="muted small" style={{ display: "block" }}>{al.pool.dex} · fee {pct(al.pool.feeRate, 2)}*</span>
                    <div className="bar"><div style={{ width: `${Math.min(100, (al.sellUsd / a.sale!.sellUsd) * 100)}%` }} /></div>
                  </span>
                  <span>{usd(al.sellUsd, { compact: true })}</span>
                  <span>{usd(al.receiveUsd, { compact: true })}</span>
                  <span>{usd(al.pool.reserveUsd, { compact: true })}</span>
                </div>
              ))}
              {a.sale.allocations.length > 8 && <p className="note">+ {a.sale.allocations.length - 8} smaller pools</p>}
              <p className="note">* Fee tier assumed per DEX (CoinGecko does not return it). Each pool is treated as constant-product with half its reserve on each side.</p>
            </div>
          ) : (
            <p className="note">No pool allocation (no listed pool with reserves, or price unavailable).</p>
          )}
          {j.status === "ok" && j.routeLabels.length > 0 && <p className="note">Jupiter routed through: {j.routeLabels.join(", ")}.</p>}
        </div>

        <div className="card">
          <h3>Risk flags</h3>
          {a.flags.length === 0 ? (
            <p className="note">No flags raised.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5 }}>
              {a.flags.map((f) => (
                <li key={f.id}>
                  <span className={`flag ${f.severity}`}>{f.label}</span> {f.detail}
                </li>
              ))}
            </ul>
          )}
          {a.info ? (
            <p className="note">
              Mint authority: {a.info.mintAuthority ?? "unavailable"} · Freeze authority: {a.info.freezeAuthority ?? "unavailable"} · Holders:{" "}
              {a.info.holdersCount?.toLocaleString("en-US") ?? "unavailable"} · Top 10: {a.info.top10Pct !== null ? `${a.info.top10Pct.toFixed(1)}%` : "unavailable"}
              <SourceTag source={a.sources.info} label="Token info" />
            </p>
          ) : (
            <p className="note">Token info (authorities, holders) unavailable.</p>
          )}

          <h3 style={{ marginTop: 16 }}>Deepest pool: daily volume</h3>
          {a.volumeHistory && a.volumeHistory.length > 0 ? (
            <>
              <VolumeChart data={a.volumeHistory} />
              <p className="note">Last bar is the current partial UTC day.<SourceTag source={a.sources.ohlcv} label="Pool OHLCV (day)" /></p>
            </>
          ) : (
            <p className="note">Pool OHLCV unavailable.</p>
          )}

          <h3 style={{ marginTop: 16 }}>Model vs observed trades (deepest pool, 24h)</h3>
          {a.calibration ? (
            <>
              <CalibrationChart a={a} />
              <p className="note">
                <span style={{ color: "#b4441f" }}>●</span> observed price drop of each sell vs the previous trade · ○ model cost for the same size. Median of the {a.calibration.points.length} largest of {a.calibration.sellsConsidered} sells:
                observed {pct(a.calibration.medianObserved, 2)} vs model {pct(a.calibration.medianModel, 2)}
                {calibrationVerdict(a.calibration.ratio)} {a.calibration.note}
                <SourceTag source={a.sources.trades} label="Pool trades" />
              </p>
            </>
          ) : (
            <p className="note">Trades unavailable.</p>
          )}
        </div>
      </div>
      {(a.notes.length > 0 || a.unavailable.length > 0) && (
        <div style={{ marginTop: 12 }}>
          {a.notes.map((n) => <p className="note" key={n}>{n}</p>)}
          {a.unavailable.map((n) => <p className="note" key={n} style={{ color: "#b3261e" }}>Unavailable: {n}</p>)}
        </div>
      )}
    </div>
  );
}
