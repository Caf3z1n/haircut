"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Holding, PlanInfo, PortfolioResponse, TokenAnalysis } from "@/lib/types";
import { download, portfolioTotals, toCsv } from "@/lib/export";
import { amount, days, pct, price, short, usd } from "@/lib/format";
import { SourceTag } from "./SourceTag";
import { TokenDetail } from "./TokenDetail";
import { PRESETS } from "@/lib/presets";

const WalletConnect = dynamic(() => import("./WalletConnect"), { ssr: false });

const MIN_PAPER_USD = 1;
const SEV = { high: 0, medium: 1, low: 2 } as const;

function cutClass(h: number | null) {
  if (h === null) return "";
  return h < 0.02 ? "cut-low" : h < 0.15 ? "cut-mid" : "cut-high";
}

export default function App() {
  const [input, setInput] = useState("");
  const [plan, setPlan] = useState<PlanInfo | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioResponse | null>(null);
  const [analyses, setAnalyses] = useState<Record<string, TokenAnalysis | undefined>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [maxTokens, setMaxTokens] = useState(15);
  const run = useRef(0);

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((p) => {
        setPlan(p);
        if (p.maxTokens) setMaxTokens(p.maxTokens);
      })
      .catch(() => undefined);
  }, []);

  const analyzedMints = useMemo(() => {
    if (!portfolio) return [];
    return portfolio.holdings
      .filter((h) => h.paperUsd !== null && h.paperUsd >= MIN_PAPER_USD)
      .slice(0, maxTokens)
      .map((h) => h.mint);
  }, [portfolio, maxTokens]);

  const analyze = useCallback(async (wallet: string) => {
    const id = ++run.current;
    setLoading(true);
    setError(null);
    setPortfolio(null);
    setAnalyses({});
    setFailed({});
    setSelected(null);
    const u = new URL(window.location.href);
    u.searchParams.set("wallet", wallet);
    window.history.replaceState(null, "", u);
    try {
      const r = await fetch(`/api/portfolio?wallet=${encodeURIComponent(wallet)}`);
      const p = await r.json();
      if (!r.ok) throw new Error(p.error ?? `HTTP ${r.status}`);
      if (id !== run.current) return;
      setPortfolio(p);
      const mints = (p as PortfolioResponse).holdings
        .filter((h) => h.paperUsd !== null && h.paperUsd >= MIN_PAPER_USD)
        .slice(0, maxTokens);
      for (const h of mints) {
        if (id !== run.current) return;
        try {
          const tr = await fetch(`/api/token?mint=${h.mint}&amount=${h.amountRaw}&decimals=${h.decimals}`);
          const a = await tr.json();
          if (!tr.ok) throw new Error(a.error ?? `HTTP ${tr.status}`);
          if (id !== run.current) return;
          setAnalyses((prev) => ({ ...prev, [h.mint]: a }));
          setSelected((s) => s ?? h.mint);
        } catch (e) {
          if (id !== run.current) return;
          setFailed((prev) => ({ ...prev, [h.mint]: (e as Error).message }));
        }
      }
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    } finally {
      if (id === run.current) setLoading(false);
    }
  }, [maxTokens]);

  // Allow ?wallet= deep links (handy for the demo video and for judges).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    const w = new URL(window.location.href).searchParams.get("wallet");
    if (w) {
      started.current = true;
      setInput(w);
      analyze(w);
    }
  }, [analyze]);

  const onConnected = useCallback(
    (addr: string) => {
      setInput(addr);
      analyze(addr);
    },
    [analyze],
  );

  const totals = portfolio ? portfolioTotals(portfolio.holdings, analyses, analyzedMints) : null;
  const done = analyzedMints.filter((m) => analyses[m] || failed[m]).length;
  const progress = analyzedMints.length ? done / analyzedMints.length : 0;
  const finished = portfolio && !loading;
  const sel = portfolio?.holdings.find((h) => h.mint === selected);
  const selA = selected ? analyses[selected] : undefined;

  const exportJson = () => {
    if (!portfolio || !totals) return;
    const generatedAt = new Date().toISOString();
    const body = {
      generatedAt,
      attribution: "Data by CoinGecko API (onchain endpoints, GeckoTerminal). Executable quotes by Jupiter. Balances from Solana RPC.",
      wallet: portfolio.wallet,
      plan: portfolio.plan,
      totals,
      holdings: portfolio.holdings,
      analyses,
      failed,
      model: {
        sale: "Constant-product approximation per pool (reserve_in_usd split 50/50), optimal water-filling split across the top pools, assumed DEX fee tier.",
        daysToExit: "Position / (10% of 24h volume across all pools).",
        priceImpact: "Excludes fees; max sizes solved numerically on the same pool model.",
      },
    };
    download(`haircut-${portfolio.wallet}.json`, JSON.stringify(body, null, 2), "application/json");
  };
  const exportCsv = () => {
    if (!portfolio) return;
    download(`haircut-${portfolio.wallet}.csv`, toCsv(portfolio, analyses, new Date().toISOString()), "text/csv");
  };

  return (
    <div className="wrap">
      <header className="top">
        <div>
          <div className="brand">Hair<span>cut</span></div>
          <div className="tagline">What a Solana wallet is really worth if it had to sell today.</div>
        </div>
        <WalletConnect onAddress={onConnected} />
      </header>

      <div className="panel">
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) analyze(input.trim());
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Paste a Solana wallet address"
            spellCheck={false}
            aria-label="Solana wallet address"
          />
          <button className="btn" disabled={loading || !input.trim()}>
            {loading ? "Analyzing…" : "Analyze"}
          </button>
        </form>
        <div className="presets">
          <span className="small muted">Demo wallets:</span>
          {PRESETS.map((p) => (
            <button
              key={p.address}
              className="chip"
              title={p.address}
              onClick={() => {
                setInput(p.address);
                analyze(p.address);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        {plan && plan.plan === "public" && (
          <div className="banner">
            Running without a CoinGecko key: using GeckoTerminal&apos;s keyless public API (CoinGecko&apos;s onchain data, about 10 calls/min), so analysis is slow.
            Set <code>COINGECKO_API_KEY</code> (Demo or Pro) to use the CoinGecko API at full speed.
          </div>
        )}
        {error && <div className="error">{error}</div>}
      </div>

      {loading && !portfolio && (
        <div className="panel muted">Reading balances from Solana RPC and prices from CoinGecko…</div>
      )}

      {portfolio && totals && (
        <div className="panel">
          <div className="headline">
            <div>
              <div className="label">Paper value</div>
              <div className="big num">{usd(totals.paperUsd)}</div>
            </div>
            <div className="arrow">→</div>
            <div>
              <div className="label">Realizable if sold now</div>
              <div className="big num">{usd(totals.realizableUsd)}</div>
            </div>
            <div>
              <div className="label">Haircut</div>
              <div className="cut num">{pct(totals.haircutPct)}</div>
            </div>
          </div>
          <div className="subline">
            {totals.jupiterCount > 0 && (
              <>
                Ground truth: executable Jupiter quotes for the same {totals.jupiterCount} position{totals.jupiterCount > 1 ? "s" : ""} return{" "}
                <b className="num">{usd(totals.jupiterUsd)}</b> vs model <b className="num">{usd(totals.jupiterModelUsd)}</b> (paper{" "}
                {usd(totals.jupiterPaperUsd)}).{" "}
              </>
            )}
            {totals.analyzedCount} token{totals.analyzedCount === 1 ? "" : "s"} analysed
            {totals.excludedCount > 0 && <> · {totals.excludedCount} under {usd(MIN_PAPER_USD)} or beyond the top {maxTokens} not analysed ({usd(totals.excludedPaperUsd)} paper)</>}
            {portfolio.unpricedCount > 0 && <> · {portfolio.unpricedCount} without a CoinGecko price</>}
            {loading && <> · analysing {done}/{analyzedMints.length}…</>}
          </div>
          {loading && (
            <div className="progress">
              <div style={{ width: `${Math.max(4, progress * 100)}%` }} />
            </div>
          )}
          {portfolio.errors.map((e) => (
            <div className="error" key={e}>{e}</div>
          ))}
        </div>
      )}

      {portfolio && (
        <div className="panel">
          <div className="toolbar">
            <span className="small muted">
              Wallet <span className="num">{short(portfolio.wallet)}</span> · balances from Solana RPC
              <SourceTag source={portfolio.holdings[0]?.sources.balance} label="Balances" />
            </span>
            <span style={{ display: "flex", gap: 8 }}>
              <button className="btn ghost" onClick={exportCsv} disabled={!finished}>Export CSV</button>
              <button className="btn ghost" onClick={exportJson} disabled={!finished}>Export JSON</button>
            </span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="t">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Paper</th>
                  <th>Realizable (model)</th>
                  <th>Jupiter quote</th>
                  <th>Haircut</th>
                  <th>Days to exit</th>
                  <th>≤1% impact</th>
                  <th>Flags</th>
                </tr>
              </thead>
              <tbody>
                {portfolio.holdings.map((h) => (
                  <Row key={h.mint} h={h} a={analyses[h.mint]} err={failed[h.mint]} inScope={analyzedMints.includes(h.mint)} selected={selected === h.mint} onSelect={() => analyses[h.mint] && setSelected(h.mint)} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="attrib" style={{ marginTop: 10 }}>
            Prices, pools, volumes, trades and token info: on-chain data powered by{" "}
            <a href="https://www.geckoterminal.com?utm_source=haircut&utm_medium=referral" target="_blank" rel="noreferrer">GeckoTerminal</a>. Data by{" "}
            <a href="https://www.coingecko.com/en/api?utm_source=haircut&utm_medium=referral" target="_blank" rel="noreferrer">CoinGecko API</a>. Executable quotes:{" "}
            <a href="https://dev.jup.ag" target="_blank" rel="noreferrer">Jupiter</a> (read-only, nothing is signed).
          </div>
        </div>
      )}

      {sel && selA && <div style={{ marginTop: 16 }}><TokenDetail h={sel} a={selA} /></div>}

      <div className="panel" style={{ marginTop: 16 }}>
        <details className="method">
          <summary>Method and limits</summary>
          <ul className="small">
            <li><b>Paper value</b> = balance × CoinGecko onchain token price.</li>
            <li><b>Realizable (model)</b>: the whole position is sold now, split across the token&apos;s top pools (up to 20, from CoinGecko) so the last dollar earns the same in every pool (water-filling). Each pool is approximated as constant-product with half of <code>reserve_in_usd</code> on each side, minus an assumed DEX fee.</li>
            <li><b>Jupiter quote</b>: an executable ExactIn quote to USDC for the full balance, fetched read-only. It is the ground truth the model is checked against; the gap is shown per token.</li>
            <li><b>Calibration</b>: for the largest recent sells in the deepest pool, the observed price drop versus the previous trade is compared with the model&apos;s prediction for the same size.</li>
            <li><b>Days to exit</b> assumes selling at most 10% of the token&apos;s 24h volume (all pools) per day. <b>≤1% / ≤5% impact</b> sizes exclude fees.</li>
            <li><b>Limits</b>: concentrated-liquidity pools (Orca Whirlpool, Raydium CLMM, Meteora DLMM) can be deeper or shallower near the price than the 50/50 approximation; fee tiers are assumed; only the top 20 pools are used; liquidity changes block by block; USDC is assumed at $1; no MEV, transfer fees (Token-2022) or market-maker inventory are modelled. Missing data is shown as &quot;unavailable&quot;, never estimated.</li>
          </ul>
        </details>
      </div>

      <footer className="foot">
        <span>
          Data by <a href="https://www.coingecko.com/en/api?utm_source=haircut&utm_medium=referral" target="_blank" rel="noreferrer">CoinGecko API</a> · On-chain data provided by{" "}
          <a href="https://www.geckoterminal.com?utm_source=haircut&utm_medium=referral" target="_blank" rel="noreferrer">GeckoTerminal</a>
        </span>
        <span>{plan ? `CoinGecko plan: ${plan.plan}` : ""} · Not financial advice. Read-only: Haircut never signs or sends transactions.</span>
      </footer>
    </div>
  );
}

function Row({ h, a, err, inScope, selected, onSelect }: { h: Holding; a?: TokenAnalysis; err?: string; inScope: boolean; selected: boolean; onSelect: () => void }) {
  const pending = inScope && !a && !err;
  const j = a?.jupiter;
  return (
    <tr className={`${a ? "row" : ""} ${selected ? "sel" : ""}`} onClick={onSelect}>
      <td>
        <span className="tok">
          {h.imageUrl ? <img src={h.imageUrl} alt="" /> : <span className="ph" />}
          <span>
            <b>{h.symbol ?? short(h.mint)}</b>
            {h.program === "token-2022" && <span className="small muted"> · Token-2022</span>}
            <span className="small muted num" style={{ display: "block" }}>
              {amount(h.amount)} @ {price(h.priceUsd)}
            </span>
          </span>
        </span>
      </td>
      <td className="num">{usd(h.paperUsd)}<SourceTag source={h.sources.price} label="Price (paper value = balance × price)" /></td>
      {!inScope ? (
        <td className="small muted" colSpan={6} style={{ textAlign: "right" }}>
          {h.priceUsd === null ? "no CoinGecko price: not valued" : `not analysed (under ${usd(MIN_PAPER_USD)} or beyond top tokens)`}
        </td>
      ) : pending ? (
        <td className="small muted" colSpan={6} style={{ textAlign: "right" }}>analysing…</td>
      ) : err ? (
        <td className="small" colSpan={6} style={{ textAlign: "right", color: "#b3261e" }}>unavailable: {err.slice(0, 80)}</td>
      ) : a ? (
        <>
          <td className="num">{usd(a.realizableUsd)}<SourceTag label="Model inputs" sources={[a.sources.pools, a.sources.price]} /></td>
          <td className="num">
            {j!.status === "ok" ? usd(j!.receiveUsd) : j!.status === "no-route" ? "no route" : j!.status === "not-applicable" ? "n/a" : "unavailable"}
            {j!.source && <SourceTag source={j!.source} label="Jupiter quote" />}
          </td>
          <td className={`num cutcell ${cutClass(a.haircutPct)}`}>{pct(a.haircutPct)}</td>
          <td className="num">{days(a.daysToExit)}</td>
          <td className="num">{usd(a.maxSellAt1PctUsd, { compact: true })}</td>
          <td className="flagcell">
            <span className="flags">
              {[...a.flags].sort((x, y) => SEV[x.severity] - SEV[y.severity]).slice(0, 3).map((f) => (
                <span key={f.id} className={`flag ${f.severity}`} title={f.detail}>{f.label}</span>
              ))}
              {a.flags.length > 3 && <span className="flag low">+{a.flags.length - 3}</span>}
            </span>
          </td>
        </>
      ) : null}
    </tr>
  );
}
