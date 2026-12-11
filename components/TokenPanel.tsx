"use client";
import { useEffect, useRef } from "react";
import type { Holding, TokenAnalysis } from "@/lib/types";
import { days, pct, price, short, usd } from "@/lib/format";
import { SourceTag } from "./SourceTag";
import { Icon } from "./Icon";
import { CalibrationDots, HoldersDots, VolumeBars } from "./Charts";
import { Attribution } from "./Attribution";

export function liquidityClass(h: number | null): { label: string; cls: string } {
  if (h === null) return { label: "Unknown", cls: "neutral" };
  if (h < 0.02) return { label: "Deep", cls: "good" };
  if (h < 0.15) return { label: "Thin", cls: "warn" };
  return { label: "Illiquid", cls: "bad" };
}

const SEV_CLS = { high: "bad", medium: "warn", low: "neutral" } as const;

function calibrationVerdict(ratio: number | null): string {
  if (ratio === null) return "Not enough sells to compare.";
  if (ratio < 0.5) return "Recent sells moved the price less than the model predicts: liquidity near the price is deeper than the 50/50 approximation, so the model is conservative for small sizes. That says nothing about sizes far beyond the observed sells.";
  if (ratio > 2) return "Recent sells moved the price more than the model predicts: usable depth is thinner than the listed reserves, so treat the model as optimistic.";
  return `Observed and model impact agree within ${ratio >= 1 ? ratio.toFixed(1) : (1 / ratio).toFixed(1)}×.`;
}

export function TokenPanel({ h, a, onClose }: { h: Holding; a: TokenAnalysis; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const j = a.jupiter;
  const liq = liquidityClass(a.haircutPct);
  const L = a.liquidity;
  const totalReserve = a.pools.reduce((s, p) => s + p.reserveUsd, 0);
  const quoteText = j.status === "ok" ? usd(j.receiveUsd) : j.status === "no-route" ? "$0" : j.status === "not-applicable" ? "n/a" : "unavailable";
  const holdersTrend = L?.holders && L.holders.length > 1 ? L.holders[L.holders.length - 1].holders / L.holders[0].holders - 1 : null;

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`${h.symbol ?? "Token"} detail`}>
        <div className="drawer-head">
          {h.imageUrl ? <img src={h.imageUrl} alt="" /> : <span className="ph" />}
          <div>
            <h2>
              {h.symbol ?? short(h.mint)} <span className={`pill ${liq.cls}`} style={{ verticalAlign: 2 }}><span className="pd" />{liq.label}</span>
            </h2>
            <div className="small muted">
              {h.name} ·{" "}
              <a className="mono" href={`https://www.geckoterminal.com/solana/tokens/${h.mint}?utm_source=haircut&utm_medium=referral`} target="_blank" rel="noreferrer">
                {short(h.mint)}
              </a>
              {h.program === "token-2022" ? " · Token-2022" : ""}
            </div>
          </div>
          <button ref={closeRef} className="iconbtn" onClick={onClose} aria-label="Close detail">
            <Icon name="close" />
          </button>
        </div>

        <div className="drawer-body">
          <div className="trio">
            <div className="card mini">
              <div className="label">Paper value</div>
              <div className="v">{usd(a.paperUsd)}<SourceTag label="Price" source={a.sources.price} /></div>
              <div className="s mono">{price(a.priceUsd)} × {h.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}</div>
            </div>
            <div className={`card mini ${a.markMethod === "model" ? "is-mark" : ""}`}>
              <div className="label">Model · sell all now</div>
              <div className="v">{usd(a.realizableUsd)}<SourceTag label="Pools used by the model" source={a.sources.pools} /></div>
              <div className="s"><span className="delta down">−{pct(a.haircutPct)}</span> vs paper</div>
            </div>
            <div className={`card mini ${a.markMethod === "jupiter-quote" ? "is-mark" : ""}`}>
              <div className="label">Jupiter quote</div>
              <div className="v">{quoteText}<SourceTag label="Jupiter quote (read-only, not executed)" source={j.source} /></div>
              <div className="s">
                {j.status === "ok"
                  ? `model ${j.modelGapPct !== null && j.modelGapPct >= 0 ? "+" : ""}${pct(j.modelGapPct)} vs quote`
                  : j.message}
              </div>
            </div>
          </div>
          <p className="note" style={{ marginTop: -4 }}>
            <span className="markv">Conservative mark {usd(a.markUsd)}</span> · the lower of the model and the executable quote
            {a.markMethod ? ` (here: ${a.markMethod === "jupiter-quote" ? "Jupiter quote" : a.markMethod === "face-value" ? "face value" : "model"})` : ""}.
          </p>

          {a.flags.length > 0 && (
            <div className="card sec">
              <h3><Icon name="shield" /> Risk flags</h3>
              <ul className="flaglist">
                {a.flags.map((f) => (
                  <li key={f.id}>
                    <span><span className={`pill ${SEV_CLS[f.severity]}`}><span className="pd" />{f.label}</span></span>
                    <span>{f.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="card sec">
            <h3><Icon name="clock" /> Exit <span className="label">10% of daily volume</span></h3>
            <dl className="kv">
              <dt>Days to exit at today&apos;s 24h volume</dt>
              <dd>{days(a.daysToExit)}</dd>
              {L?.scope === "token" && (
                <>
                  <dt>… at the 7-day average volume</dt>
                  <dd>{days(L.daysToExit7d)}</dd>
                  <dt>… at the 30-day average volume</dt>
                  <dd>{days(L.daysToExit30d)}</dd>
                </>
              )}
              <dt>Largest sale at ≤1% price impact</dt>
              <dd>{usd(a.maxSellAt1PctUsd)}<SourceTag source={a.sources.pools} label="From pool reserves" /></dd>
              <dt>Largest sale at ≤5% price impact</dt>
              <dd>{usd(a.maxSellAt5PctUsd)}</dd>
              <dt>24h volume · listed reserves (top {a.pools.length} pools)</dt>
              <dd>{usd(a.volume24hUsd, { compact: true })} · {usd(totalReserve, { compact: true })}</dd>
            </dl>
            <p className="note">Price-impact sizes exclude pool fees; the sell-all estimate includes them.</p>
          </div>

          {L && (
            <div className="card sec">
              <h3>
                <Icon name="chart" /> Liquidity over time
                <span className="label">{L.scope === "token" ? "all pools" : "deepest pool"} · 31d</span>
              </h3>
              <div className="stats3">
                <div><div className="label">24h volume</div><div className="v">{usd(a.volume24hUsd, { compact: true })}</div></div>
                <div><div className="label">7d avg / day</div><div className="v">{usd(L.avgVolume7d, { compact: true })}</div></div>
                <div><div className="label">30d avg / day</div><div className="v">{usd(L.avgVolume30d, { compact: true })}</div></div>
              </div>
              <VolumeBars data={L.daily} avg30={L.avgVolume30d} />
              <p className="note">
                Daily USD volume{L.scope === "token" ? " across all pools" : " of the deepest pool"}; the blue bar is the current partial UTC day.
                CoinGecko does not publish historical pool reserves, so the haircut itself cannot be recomputed for past dates; exit time can.
                <SourceTag source={a.sources.ohlcv} label="OHLCV (day)" />
              </p>
              {L.holders && L.holders.length > 1 && (
                <>
                  <div className="label" style={{ marginTop: 14, marginBottom: 6 }}>
                    Holders · {L.holders[L.holders.length - 1].holders.toLocaleString("en-US")}{" "}
                    {holdersTrend !== null && <span className={`delta ${holdersTrend < 0 ? "down" : "up"}`}>{holdersTrend >= 0 ? "+" : ""}{pct(holdersTrend)} in {L.holders.length} days</span>}
                  </div>
                  <HoldersDots data={L.holders} />
                  <p className="note">Holder count (CoinGecko beta).<SourceTag source={a.sources.holdersChart} label="Holders chart" /></p>
                </>
              )}
            </div>
          )}

          <div className="card sec">
            <h3><Icon name="layers" /> How the model splits the sale <span className="label">water-filling</span></h3>
            {a.sale && a.sale.allocations.length > 0 ? (
              <div className="split">
                <div className="split-row label"><span>Pool</span><span>Sell</span><span>Receive</span></div>
                {a.sale.allocations.slice(0, 7).map((al) => (
                  <div className="split-row" key={al.pool.address} title={al.pool.address}>
                    <span>
                      <span className="nm">{al.pool.name}</span>
                      <span className="meta">{al.pool.dex} · fee {pct(al.pool.feeRate, 2)}* · reserve {usd(al.pool.reserveUsd, { compact: true })}</span>
                      <div className="rbar"><div style={{ width: `${Math.min(100, (al.sellUsd / a.sale!.sellUsd) * 100)}%` }} /></div>
                    </span>
                    <span>{usd(al.sellUsd, { compact: true })}</span>
                    <span>{usd(al.receiveUsd, { compact: true })}</span>
                  </div>
                ))}
                {a.sale.allocations.length > 7 && <p className="note">+ {a.sale.allocations.length - 7} smaller pools</p>}
              </div>
            ) : (
              <p className="note">No pool allocation (no listed pool with reserves, or price unavailable).</p>
            )}
            <p className="note">* Fee tier assumed per DEX (not returned by the API). Each pool is approximated as constant-product with half its reserve on each side.</p>
            {j.status === "ok" && j.routeLabels.length > 0 && (
              <p className="note">
                Jupiter routes through {j.routeLabels.join(", ")}
                {a.unlistedRoute && a.unlistedRoute.percent >= 1 ? `; ${a.unlistedRoute.percent.toFixed(0)}% of the first hop uses pools CoinGecko does not list for this token.` : "."}
              </p>
            )}
          </div>

          {a.calibration && (
            <div className="card sec">
              <h3><Icon name="check" /> Model vs observed sells <span className="label">deepest pool · {a.calibration.period ?? "24h"}</span></h3>
              <CalibrationDots a={a} />
              <p className="note">
                <span style={{ color: "var(--warm)" }}>●</span> observed price drop of each sell vs the previous trade · ○ model cost for the same size. Median of the {a.calibration.points.length} largest of{" "}
                {a.calibration.sellsConsidered} sells: observed {pct(a.calibration.medianObserved, 2)} vs model {pct(a.calibration.medianModel, 2)}. {calibrationVerdict(a.calibration.ratio)}{" "}
                {a.calibration.note}
                <SourceTag source={a.sources.trades} label="Pool trades" />
              </p>
            </div>
          )}

          <div className="card sec">
            <h3><Icon name="shield" /> Token security and holders</h3>
            {a.info ? (
              <dl className="kv">
                <dt>Mint authority</dt>
                <dd>{a.info.mintAuthority ?? "unavailable"}</dd>
                <dt>Freeze authority</dt>
                <dd>{a.info.freezeAuthority ?? "unavailable"}<SourceTag source={a.sources.info} label="Token info" /></dd>
                <dt>Holders</dt>
                <dd>{a.info.holdersCount?.toLocaleString("en-US") ?? "unavailable"}</dd>
                <dt>{a.info.top10Source === "top-holders-unlabelled" ? "Top 10 holders, excluding labelled pools/exchanges" : "Top 10 holders"}</dt>
                <dd>{a.info.top10Pct !== null ? `${a.info.top10Pct.toFixed(1)}%` : "unavailable"}</dd>
              </dl>
            ) : (
              <p className="note">Token info unavailable.</p>
            )}
            {a.topHolders && a.topHolders.length > 0 && (
              <div className="holders" style={{ marginTop: 12 }}>
                {a.topHolders.slice(0, 8).map((x) => (
                  <div className="holder" key={x.address + x.rank}>
                    <span className="rk">#{x.rank}</span>
                    <span className="addr">{x.address}</span>
                    <span>{x.label ? <span className="pill neutral">{x.label}</span> : null}</span>
                    <span>{x.percentage.toFixed(2)}%</span>
                  </div>
                ))}
                <p className="note">Top holders (CoinGecko beta).<SourceTag source={a.sources.topHolders} label="Top holders" /></p>
              </div>
            )}
          </div>

          {(a.notes.length > 0 || a.unavailable.length > 0) && (
            <div>
              {a.notes.map((n) => <p className="note" key={n}>{n}</p>)}
              {a.unavailable.map((n) => <p className="note" key={n} style={{ color: "var(--bad)" }}>Unavailable: {n}</p>)}
            </div>
          )}
          <Attribution />
        </div>
      </aside>
    </>
  );
}
