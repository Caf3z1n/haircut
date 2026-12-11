import type { Holding, PortfolioResponse, TokenAnalysis } from "./types";

export interface Totals {
  paperUsd: number;
  realizableUsd: number;
  haircutPct: number | null;
  analyzedCount: number;
  /** Sum of executable Jupiter quotes over tokens where a quote (or no-route) was obtained. */
  jupiterUsd: number;
  /** Paper value of the tokens covered by `jupiterUsd`. */
  jupiterPaperUsd: number;
  /** Model realizable value of the same tokens, for an apples-to-apples gap. */
  jupiterModelUsd: number;
  jupiterCount: number;
  excludedPaperUsd: number;
  excludedCount: number;
  /** Sum of per-token conservative marks (lower of model and executable quote). */
  markUsd: number;
}

/** Portfolio totals over analysed tokens only. Pure, unit tested. */
export function portfolioTotals(
  holdings: Holding[],
  analyses: Record<string, TokenAnalysis | undefined>,
  analyzedMints: string[],
): Totals {
  const set = new Set(analyzedMints);
  const t: Totals = {
    paperUsd: 0,
    realizableUsd: 0,
    haircutPct: null,
    analyzedCount: 0,
    jupiterUsd: 0,
    jupiterPaperUsd: 0,
    jupiterModelUsd: 0,
    jupiterCount: 0,
    excludedPaperUsd: 0,
    excludedCount: 0,
    markUsd: 0,
  };
  for (const h of holdings) {
    const a = analyses[h.mint];
    if (!set.has(h.mint)) {
      if (h.paperUsd !== null) {
        t.excludedPaperUsd += h.paperUsd;
        t.excludedCount++;
      }
      continue;
    }
    if (!a || a.paperUsd === null || a.realizableUsd === null) continue;
    t.paperUsd += a.paperUsd;
    t.realizableUsd += a.realizableUsd;
    t.markUsd += a.markUsd ?? a.realizableUsd;
    t.analyzedCount++;
    const j = a.jupiter;
    if (j.status === "ok" && j.receiveUsd !== null) {
      t.jupiterUsd += j.receiveUsd;
    } else if (j.status === "not-applicable") {
      t.jupiterUsd += a.realizableUsd;
    } else if (j.status !== "no-route") {
      continue; // unavailable: not covered
    }
    t.jupiterPaperUsd += a.paperUsd;
    t.jupiterModelUsd += a.realizableUsd;
    t.jupiterCount++;
  }
  t.haircutPct = t.paperUsd > 0 ? 1 - t.realizableUsd / t.paperUsd : null;
  return t;
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(p: PortfolioResponse, analyses: Record<string, TokenAnalysis | undefined>, generatedAt: string): string {
  const head = [
    "mint", "symbol", "amount", "price_usd", "paper_usd", "realizable_usd_model", "haircut_pct_model",
    "jupiter_receive_usd", "jupiter_status", "conservative_mark_usd", "mark_method", "unlisted_route_pct", "model_vs_jupiter_gap_pct", "days_to_exit_10pct_volume",
    "max_sell_1pct_impact_usd", "max_sell_5pct_impact_usd", "volume_24h_usd", "total_reserve_usd",
    "flags", "price_source", "price_fetched_at", "pools_source", "pools_fetched_at", "jupiter_source", "jupiter_fetched_at",
  ];
  const rows = p.holdings.map((h) => {
    const a = analyses[h.mint];
    return [
      h.mint, h.symbol, h.amount, h.priceUsd, h.paperUsd, a?.realizableUsd, a?.haircutPct,
      a?.jupiter.receiveUsd, a?.jupiter.status, a?.markUsd, a?.markMethod, a?.unlistedRoute?.percent, a?.jupiter.modelGapPct, a?.daysToExit,
      a?.maxSellAt1PctUsd, a?.maxSellAt5PctUsd, a?.volume24hUsd ?? h.volume24hUsd, a?.totalReserveUsd ?? h.totalReserveUsd,
      a?.flags.map((f) => f.id).join("|"), h.sources.price?.url, h.sources.price?.fetchedAt,
      a?.sources.pools?.url, a?.sources.pools?.fetchedAt, a?.sources.jupiter?.url, a?.sources.jupiter?.fetchedAt,
    ]
      .map(csvCell)
      .join(",");
  });
  return [
    `# Haircut report for ${p.wallet}. On-chain data provided by GeckoTerminal (https://www.geckoterminal.com). Powered by CoinGecko API (https://www.coingecko.com/en/api/). Generated ${generatedAt}`,
    head.join(","),
    ...rows,
  ].join("\n");
}

export function download(name: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
