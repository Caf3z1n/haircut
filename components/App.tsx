"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Holding, PlanInfo, PortfolioResponse, TokenAnalysis } from "@/lib/types";
import { download, portfolioTotals, toCsv } from "@/lib/export";
import { amount, days, pct, price, short, usd } from "@/lib/format";
import { PRESETS } from "@/lib/presets";
import { SourceTag } from "./SourceTag";
import { TokenPanel, liquidityClass } from "./TokenPanel";
import { HatchBar } from "./Charts";
import { Icon } from "./Icon";
import { Attribution, CG_API_URL, GT_URL } from "./Attribution";

const WalletConnect = dynamic(() => import("./WalletConnect"), {
  ssr: false,
  loading: () => (
    <button className="btn" disabled>
      Connect wallet
    </button>
  ),
});

const MIN_PAPER_USD = 1;
const SEV = { high: 0, medium: 1, low: 2 } as const;
const SEV_CLS = { high: "bad", medium: "warn", low: "neutral" } as const;

type Status = PlanInfo & { maxTokens?: number };

export default function App() {
  const [input, setInput] = useState("");
  const [plan, setPlan] = useState<Status | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioResponse | null>(null);
  const [analyses, setAnalyses] = useState<Record<string, TokenAnalysis | undefined>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"positions" | "method">("positions");
  const [copied, setCopied] = useState(false);
  const maxTokens = plan?.maxTokens ?? 15;
  const run = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then(setPlan)
      .catch(() => undefined);
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const analyzedMints = useMemo(() => {
    if (!portfolio) return [];
    return portfolio.holdings.filter((h) => h.paperUsd !== null && h.paperUsd >= MIN_PAPER_USD).slice(0, maxTokens).map((h) => h.mint);
  }, [portfolio, maxTokens]);

  const analyze = useCallback(
    async (wallet: string) => {
      const id = ++run.current;
      setLoading(true);
      setError(null);
      setPortfolio(null);
      setAnalyses({});
      setFailed({});
      setSelected(null);
      setTab("positions");
      const u = new URL(window.location.href);
      u.searchParams.set("wallet", wallet);
      window.history.replaceState(null, "", u);
      try {
        const r = await fetch(`/api/portfolio?wallet=${encodeURIComponent(wallet)}`);
        const p = await r.json();
        if (!r.ok) throw new Error(p.error ?? `HTTP ${r.status}`);
        if (id !== run.current) return;
        setPortfolio(p);
        const scope = (p as PortfolioResponse).holdings.filter((h) => h.paperUsd !== null && h.paperUsd >= MIN_PAPER_USD).slice(0, maxTokens);
        // Two tokens at a time: fast on paid plans, still paced server-side on Demo/public.
        let next = 0;
        const worker = async () => {
          while (next < scope.length) {
            const h = scope[next++];
            if (id !== run.current) return;
            try {
              const tr = await fetch(`/api/token?mint=${h.mint}&amount=${h.amountRaw}&decimals=${h.decimals}`);
              const a = await tr.json();
              if (!tr.ok) throw new Error(a.error ?? `HTTP ${tr.status}`);
              if (id !== run.current) return;
              setAnalyses((prev) => ({ ...prev, [h.mint]: a }));
            } catch (e) {
              if (id !== run.current) return;
              setFailed((prev) => ({ ...prev, [h.mint]: (e as Error).message }));
            }
          }
        };
        await Promise.all([worker(), worker()]);
      } catch (e) {
        if (id === run.current) setError((e as Error).message);
      } finally {
        if (id === run.current) setLoading(false);
      }
    },
    [maxTokens],
  );

  const started = useRef(false);
  useEffect(() => {
    if (started.current || !plan) return;
    const w = new URL(window.location.href).searchParams.get("wallet");
    if (w) {
      started.current = true;
      setInput(w);
      analyze(w);
    }
  }, [analyze, plan]);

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
  const finished = !!portfolio && !loading;
  const sel = portfolio?.holdings.find((h) => h.mint === selected);
  const selA = selected ? analyses[selected] : undefined;
  const preset = PRESETS.find((p) => p.address === portfolio?.wallet);
  const counts = { good: 0, warn: 0, bad: 0 };
  for (const m of analyzedMints) {
    const a = analyses[m];
    if (a) {
      const c = liquidityClass(a.haircutPct).cls;
      if (c in counts) counts[c as keyof typeof counts]++;
    }
  }
  const kv = (n: number) => (totals && totals.analyzedCount > 0 ? usd(n) : "…");
  const gapPct = totals && totals.jupiterUsd > 0 ? totals.jupiterModelUsd / totals.jupiterUsd - 1 : null;

  const exportJson = () => {
    if (!portfolio || !totals) return;
    const body = {
      generatedAt: new Date().toISOString(),
      attribution: "On-chain data provided by GeckoTerminal (https://www.geckoterminal.com). Powered by CoinGecko API (https://www.coingecko.com/en/api/). Executable quotes by Jupiter. Balances from Solana RPC.",
      wallet: portfolio.wallet,
      plan: portfolio.plan,
      totals,
      holdings: portfolio.holdings,
      analyses,
      failed,
      method: {
        sale: "Constant-product approximation per pool (reserve_in_usd split 50/50), optimal water-filling split across the top pools, assumed DEX fee tier.",
        conservativeMark: "Per token, the lower of the model and the executable Jupiter quote.",
        daysToExit: "Position / (10% of 24h volume across all pools).",
        priceImpact: "Excludes fees; max sizes solved numerically on the same pool model.",
      },
    };
    download(`haircut-${portfolio.wallet}.json`, JSON.stringify(body, null, 2), "application/json");
  };
  const exportCsv = () => portfolio && download(`haircut-${portfolio.wallet}.csv`, toCsv(portfolio, analyses, new Date().toISOString()), "text/csv");
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="shell">
      <aside className="side" aria-label="Navigation">
        <div className="brand">
          <span className="mark"><Icon name="scissors" size={15} /></span>
          Haircut
        </div>
        <nav className="nav-group" aria-label="Demo wallets">
          <div className="label">Demo wallets</div>
          {PRESETS.map((p) => (
            <button
              key={p.address}
              className={`nav-item ${portfolio?.wallet === p.address ? "active" : ""}`}
              onClick={() => {
                setInput(p.address);
                analyze(p.address);
              }}
              title={p.source}
            >
              <Icon name="wallet" />
              <span>
                {p.label}
                <span className="sub">{short(p.address)}</span>
              </span>
              {portfolio?.wallet === p.address && <span className="count">{analyzedMints.length}</span>}
            </button>
          ))}
          {portfolio && !preset && (
            <button className="nav-item active">
              <Icon name="wallet" />
              <span>
                This wallet
                <span className="sub">{short(portfolio.wallet)}</span>
              </span>
              <span className="count">{analyzedMints.length}</span>
            </button>
          )}
        </nav>
        <nav className="nav-group" aria-label="Views">
          <div className="label">Views</div>
          <button className={`nav-item ${tab === "positions" ? "active" : ""}`} onClick={() => setTab("positions")}>
            <Icon name="table" /> Positions
            {portfolio && <span className="count">{portfolio.holdings.length}</span>}
          </button>
          <button className={`nav-item ${tab === "method" ? "active" : ""}`} onClick={() => setTab("method")}>
            <Icon name="book" /> Method &amp; limits
          </button>
        </nav>
        <div className="side-foot">
          <span>
            <span className={`dot ${plan?.hasKey ? "on" : "off"}`} />
            CoinGecko API · {plan ? (plan.plan === "pro" ? "paid plan" : plan.plan === "demo" ? "Demo key" : "keyless") : "…"}
          </span>
          <span>
            On-chain data provided by <a href={GT_URL} target="_blank" rel="noreferrer">GeckoTerminal</a>
          </span>
          <span>Read-only. Never signs or sends transactions.</span>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="crumb">
            Haircut <span className="faint">/</span> Wallet <span className="faint">/</span> <b className="mono">{portfolio ? short(portfolio.wallet) : "none"}</b>
          </div>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (input.trim()) analyze(input.trim());
            }}
          >
            <Icon name="search" />
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Paste a Solana wallet address"
              spellCheck={false}
              aria-label="Solana wallet address"
            />
            <span className="kbd">Ctrl K</span>
          </form>
          <div className="actions">
            <WalletConnect onAddress={onConnected} />
            <button className="btn" onClick={share} disabled={!portfolio}>
              <Icon name="link" /> {copied ? "Copied" : "Share"}
            </button>
            <button className="btn" onClick={exportCsv} disabled={!finished}>
              <Icon name="download" /> CSV
            </button>
            <button className="btn" onClick={exportJson} disabled={!finished}>
              <Icon name="download" /> JSON
            </button>
            <button className="btn primary" disabled={loading || !input.trim()} onClick={() => input.trim() && analyze(input.trim())}>
              {loading ? "Analyzing…" : "Analyze"}
            </button>
          </div>
        </header>

        <main className="content">
          <div className="title-row">
            <div>
              <h1>What this wallet is worth if it had to sell today</h1>
              <p>Paper value lies for long-tail tokens. Haircut sells every position against its real pools and checks the answer against executable quotes.</p>
              {preset && (
                <p className="small muted" style={{ marginTop: 6 }}>
                  <span className="pill neutral">Demo wallet</span> {preset.source}
                </p>
              )}
            </div>
          </div>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === "positions"} className={`tab ${tab === "positions" ? "active" : ""}`} onClick={() => setTab("positions")}>
              <Icon name="table" /> Positions
            </button>
            <button role="tab" aria-selected={tab === "method"} className={`tab ${tab === "method" ? "active" : ""}`} onClick={() => setTab("method")}>
              <Icon name="book" /> Method &amp; limits
            </button>
          </div>

          {plan && plan.plan === "public" && (
            <div className="banner">
              No CoinGecko key configured: running on GeckoTerminal&apos;s keyless public API (about 10 calls/min), so analysis is slow. Set <code>COINGECKO_API_KEY</code> to use the CoinGecko API.
            </div>
          )}
          {error && <div className="error">{error}</div>}

          {tab === "method" ? (
            <Method />
          ) : !portfolio ? (
            <div className="card empty">
              {loading ? (
                <>
                  <h2>Reading the wallet…</h2>
                  <p>Balances from Solana RPC, prices from CoinGecko.</p>
                </>
              ) : (
                <>
                  <Icon name="wallet" size={28} />
                  <h2>Paste a Solana address, connect a wallet, or try a demo wallet</h2>
                  <p>Haircut reads balances, then values each token by selling it into its pools as listed by CoinGecko.</p>
                  <div className="chips">
                    {PRESETS.map((p) => (
                      <button
                        key={p.address}
                        className="btn"
                        onClick={() => {
                          setInput(p.address);
                          analyze(p.address);
                        }}
                      >
                        <Icon name="wallet" /> {p.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            totals && (
              <>
                <div className="kpis">
                  <div className="card kpi">
                    <div className="k"><span className="ico" style={{ background: "#f1f1f3" }}><Icon name="coins" size={13} /></span>Paper value</div>
                    <div className="v">{kv(totals.paperUsd)}</div>
                    <div className="d">price × balance, {totals.analyzedCount} tokens</div>
                  </div>
                  <div className="card kpi">
                    <div className="k"><span className="ico" style={{ background: "#fff1ea", color: "var(--warm)" }}><Icon name="scissors" size={13} /></span>Realizable if sold now</div>
                    <div className="v">{kv(totals.realizableUsd)}</div>
                    <div className="d"><span className="delta down">−{pct(totals.haircutPct)}</span> haircut · model</div>
                  </div>
                  <div className="card kpi">
                    <div className="k"><span className="ico" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}><Icon name="shield" size={13} /></span>Conservative mark</div>
                    <div className="v">{kv(totals.markUsd)}</div>
                    <div className="d">
                      <span className="delta down">−{pct(totals.paperUsd > 0 ? 1 - totals.markUsd / totals.paperUsd : null)}</span> lower of model and quote
                    </div>
                  </div>
                  <div className="card kpi">
                    <div className="k"><span className="ico" style={{ background: "var(--good-bg)", color: "var(--good)" }}><Icon name="check" size={13} /></span>Executable check (Jupiter)</div>
                    <div className="v">{totals.analyzedCount === 0 ? "…" : totals.jupiterCount ? usd(totals.jupiterUsd) : "unavailable"}</div>
                    <div className="d">
                      {gapPct !== null && <span className={`delta ${Math.abs(gapPct) <= 0.03 ? "up" : "down"}`}>model {gapPct >= 0 ? "+" : ""}{pct(gapPct)}</span>}
                      on {totals.jupiterCount} quoted tokens
                    </div>
                  </div>
                </div>

                <div className="card hero">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10, gap: 12, flexWrap: "wrap" }}>
                    <span className="label">Paper value breakdown</span>
                    <span className="small muted">
                      {loading ? `analysing ${done}/${analyzedMints.length}…` : `${totals.analyzedCount} analysed`}
                      {totals.excludedCount > 0 && ` · ${totals.excludedCount} positions under ${usd(MIN_PAPER_USD)} or beyond the top ${maxTokens} not analysed (${usd(totals.excludedPaperUsd)})`}
                      {portfolio.unpricedCount > 0 && ` · ${portfolio.unpricedCount} without a CoinGecko price`}
                    </span>
                  </div>
                  <HatchBar paper={totals.paperUsd} realizable={totals.realizableUsd} mark={totals.markUsd} />
                  <div className="legend">
                    <span><i style={{ background: "var(--ink)" }} />Conservative mark {usd(totals.markUsd)}</span>
                    {totals.realizableUsd > totals.markUsd && <span><i style={{ background: "#9fb6ff" }} />Model above the quote {usd(totals.realizableUsd - totals.markUsd)}</span>}
                    <span><i className="h" />Lost to slippage and fees {usd(totals.paperUsd - Math.max(totals.realizableUsd, totals.markUsd))}</span>
                  </div>
                  {loading && (
                    <div className="progress">
                      <div style={{ width: `${Math.max(4, progress * 100)}%` }} />
                    </div>
                  )}
                  {portfolio.errors.map((e) => (
                    <div className="error" key={e} style={{ marginTop: 10 }}>{e}</div>
                  ))}
                </div>

                <div className="card">
                  <div className="card-head">
                    <h2>Positions</h2>
                    <div className="pills">
                      <span className="pill good"><span className="pd" />Deep {counts.good}</span>
                      <span className="pill warn"><span className="pd" />Thin {counts.warn}</span>
                      <span className="pill bad"><span className="pd" />Illiquid {counts.bad}</span>
                      <span className="small muted" style={{ marginLeft: 6 }}>
                        Balances via Solana RPC<SourceTag source={portfolio.holdings[0]?.sources.balance} label="Balances" />
                      </span>
                    </div>
                  </div>
                  <div className="tablewrap">
                    <table className="t">
                      <thead>
                        <tr>
                          <th>Token</th>
                          <th style={{ textAlign: "left" }}>Liquidity</th>
                          <th>Paper</th>
                          <th>Model</th>
                          <th>Jupiter quote</th>
                          <th>Haircut</th>
                          <th>Days to exit</th>
                          <th>≤1% impact</th>
                          <th>Flags</th>
                        </tr>
                      </thead>
                      <tbody>
                        {portfolio.holdings.map((h) => (
                          <Row
                            key={h.mint}
                            h={h}
                            a={analyses[h.mint]}
                            err={failed[h.mint]}
                            inScope={analyzedMints.includes(h.mint)}
                            selected={selected === h.mint}
                            onSelect={() => analyses[h.mint] && setSelected(h.mint)}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="attrib" style={{ justifyContent: "space-between" }}>
                    <span>
                      <span className="markv" /> marks the conservative value per token · Deep &lt; 2% haircut · Thin 2–15% · Illiquid ≥ 15%
                    </span>
                    <span style={{ display: "flex", gap: 14 }}>
                      <span>On-chain data provided by <a href={GT_URL} target="_blank" rel="noreferrer">GeckoTerminal</a></span>
                      <span>Powered by <a href={CG_API_URL} target="_blank" rel="noreferrer">CoinGecko API</a></span>
                    </span>
                  </div>
                </div>
              </>
            )
          )}
        </main>
      </div>

      {sel && selA && <TokenPanel h={sel} a={selA} onClose={() => setSelected(null)} />}
    </div>
  );
}

function Row({ h, a, err, inScope, selected, onSelect }: { h: Holding; a?: TokenAnalysis; err?: string; inScope: boolean; selected: boolean; onSelect: () => void }) {
  const pending = inScope && !a && !err;
  const j = a?.jupiter;
  const liq = a ? liquidityClass(a.haircutPct) : null;
  return (
    <tr
      className={`${a ? "row" : ""} ${selected ? "sel" : ""}`}
      onClick={onSelect}
      tabIndex={a ? 0 : -1}
      onKeyDown={(e) => {
        if (a && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelect();
        }
      }}
      aria-label={a ? `Open ${h.symbol ?? "token"} detail` : undefined}
    >
      <td>
        <span className="tok">
          {h.imageUrl ? <img src={h.imageUrl} alt="" /> : <span className="ph" />}
          <span>
            <b>{h.symbol ?? short(h.mint)}</b>
            {h.program === "token-2022" && <span className="faint small"> · T-2022</span>}
            <span className="sub">{amount(h.amount)} @ {price(a?.priceUsd ?? h.priceUsd)}</span>
          </span>
        </span>
      </td>
      <td style={{ textAlign: "left" }}>{liq ? <span className={`pill ${liq.cls}`}><span className="pd" />{liq.label}</span> : null}</td>
      <td>
        {usd(a?.paperUsd ?? h.paperUsd)}
        <SourceTag source={a?.sources.price ?? h.sources.price} label="Price (paper value = balance × price)" />
      </td>
      {!inScope ? (
        <td className="small faint" colSpan={6} style={{ textAlign: "right" }}>
          {h.priceUsd === null ? "no CoinGecko price · not valued" : `not analysed · under ${usd(MIN_PAPER_USD)} or beyond the top positions`}
        </td>
      ) : pending ? (
        <td className="small muted" colSpan={6} style={{ textAlign: "right" }}>analysing…</td>
      ) : err ? (
        <td className="small" colSpan={6} style={{ textAlign: "right", color: "var(--bad)" }}>unavailable: {err.slice(0, 80)}</td>
      ) : a ? (
        <>
          <td>
            <span className={a.markMethod === "model" ? "markv" : ""}>{usd(a.realizableUsd)}</span>
            <SourceTag label="Model inputs" sources={[a.sources.pools, a.sources.price]} />
          </td>
          <td>
            <span className={a.markMethod === "jupiter-quote" ? "markv" : ""}>
              {j!.status === "ok" ? usd(j!.receiveUsd) : j!.status === "no-route" ? "no route" : j!.status === "not-applicable" ? "n/a" : "unavailable"}
            </span>
            {j!.source && <SourceTag source={j!.source} label="Jupiter quote" />}
          </td>
          <td style={{ fontWeight: 600, color: liq?.cls === "bad" ? "var(--bad)" : liq?.cls === "warn" ? "var(--warn)" : "var(--good)" }}>{pct(a.haircutPct)}</td>
          <td>{days(a.daysToExit)}</td>
          <td>{usd(a.maxSellAt1PctUsd, { compact: true })}</td>
          <td className="flagcell">
            <span className="pills">
              {[...a.flags]
                .sort((x, y) => SEV[x.severity] - SEV[y.severity])
                .slice(0, 2)
                .map((f) => (
                  <span key={f.id} className={`pill ${SEV_CLS[f.severity]}`} title={f.detail}>
                    {f.label}
                  </span>
                ))}
              {a.flags.length > 2 && <span className="pill neutral" title={a.flags.slice(2).map((f) => f.label).join(", ")}>+{a.flags.length - 2}</span>}
            </span>
          </td>
        </>
      ) : null}
    </tr>
  );
}

function Method() {
  return (
    <div className="method-body">
      <div className="card">
        <h3>Paper value</h3>
        <p>Balance × CoinGecko onchain token price. Balances come from Solana JSON-RPC (native SOL, SPL Token and Token-2022).</p>
        <h3 style={{ marginTop: 12 }}>Realizable (model)</h3>
        <p>
          The whole position is sold now, split across the token&apos;s top pools (up to 20, from CoinGecko) so the last dollar earns the same in every pool
          (water-filling). Each pool is a constant-product approximation with half of <code>reserve_in_usd</code> on each side, minus an assumed DEX fee.
        </p>
        <h3 style={{ marginTop: 12 }}>Conservative mark</h3>
        <p>Per token, the lower of the model and the executable Jupiter quote for the full balance. It is the figure to mark a position at.</p>
      </div>
      <div className="card">
        <h3>How the model is checked</h3>
        <ul>
          <li>Executable Jupiter quote to USDC for the same amount (read-only), shown next to the model with the gap.</li>
          <li>Recent sells in the deepest pool (CoinGecko trades): observed price drop vs the model for the same size.</li>
          <li>A flag when model and quote differ by more than 25%, naming unlisted pools Jupiter routes through.</li>
        </ul>
        <h3 style={{ marginTop: 12 }}>Exit metrics</h3>
        <p>Days to exit assumes selling at most 10% of the daily volume. ≤1% / ≤5% impact sizes exclude fees. With a paid key the 7- and 30-day versions use CoinGecko&apos;s all-pool token OHLCV.</p>
      </div>
      <div className="card" style={{ gridColumn: "1 / -1" }}>
        <h3>Limits</h3>
        <ul>
          <li>Concentrated-liquidity pools (Orca Whirlpool, Raydium CLMM, Meteora DLMM) can hold more or less depth near the price than the 50/50 approximation. The Jupiter column is there to catch it.</li>
          <li>Fee tiers are assumed per DEX; only the top 20 pools are used; liquidity changes block by block; USDC is counted at $1.</li>
          <li>Not modelled: MEV, Token-2022 transfer fees, off-chain market makers, centralised exchanges, selling over several days.</li>
          <li>CoinGecko does not publish historical pool reserves, so past haircuts are not recomputed; past exit times are.</li>
          <li>Missing data is shown as &quot;unavailable&quot;, never estimated. Not financial advice.</li>
        </ul>
      </div>
      <div className="card" style={{ gridColumn: "1 / -1", padding: 0 }}>
        <Attribution />
      </div>
    </div>
  );
}
