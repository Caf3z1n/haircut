import "server-only";
import { poolDailyOhlcv, poolTrades, tokenInfo, tokenPools, tokensMulti, type TokenMarket } from "./coingecko";
import { jupiterSellQuote } from "./jupiter";
import {
  calibrate,
  daysToExit,
  dropMigratedCurves,
  estimateSale,
  haircutPct,
  maxSellWithinImpact,
  modelGapFlag,
  riskFlags,
} from "./model";
import { USDC_MINT, WSOL_MINT, uiAmount } from "./solana";
import { completedDays } from "./parse";
import type { Calibration, PoolLiquidity, RiskFlag, Source, TokenAnalysis, TokenInfo } from "./types";

// Market data from the portfolio call, reused for the per-token analysis (saves a call).
const marketMemo = new Map<string, { m: TokenMarket; source: Source; expires: number }>();

export function rememberMarkets(tokens: Map<string, TokenMarket>, source: Source) {
  const expires = Date.now() + 2 * 60_000;
  for (const [mint, m] of tokens) marketMemo.set(mint, { m, source, expires });
}

async function market(mint: string): Promise<{ m: TokenMarket | null; source: Source | null }> {
  const hit = marketMemo.get(mint);
  if (hit && hit.expires > Date.now()) return { m: hit.m, source: hit.source };
  const r = await tokensMulti([mint]);
  const m = r.tokens.get(mint) ?? null;
  if (m) rememberMarkets(r.tokens, r.sources[0]);
  return { m, source: r.sources[0] ?? null };
}

const PARTICIPATION = 0.1;

function exitDays(isUsdc: boolean, paperUsd: number | null, volume24hUsd: number | null): number | "never" | null {
  if (isUsdc) return 0;
  if (paperUsd === null || volume24hUsd === null) return null;
  const d = daysToExit(paperUsd, volume24hUsd, PARTICIPATION);
  return d === Infinity ? "never" : d;
}

export async function analyzeToken(mint: string, amountRaw: string, decimals: number): Promise<TokenAnalysis> {
  const sources: Record<string, Source> = {};
  const unavailable: string[] = [];
  const notes: string[] = [];
  const amount = uiAmount(BigInt(amountRaw), decimals);

  let m: TokenMarket | null = null;
  try {
    const r = await market(mint);
    m = r.m;
    if (r.source) sources.price = r.source;
  } catch (e) {
    unavailable.push(`price (${(e as Error).message.slice(0, 80)})`);
  }
  const priceUsd = m?.priceUsd ?? null;
  const paperUsd = priceUsd !== null ? amount * priceUsd : null;

  let pools: PoolLiquidity[] = [];
  let poolsOk = false;
  try {
    const r = await tokenPools(mint);
    pools = r.data.filter((p) => p.reserveUsd > 0);
    const d = dropMigratedCurves(pools);
    pools = d.pools;
    if (d.dropped) notes.push(`Ignored ${d.dropped} pump.fun bonding-curve pool(s): the token has migrated to an AMM, so the curve no longer trades.`);
    sources.pools = r.source;
    poolsOk = true;
  } catch (e) {
    unavailable.push(`pools (${(e as Error).message.slice(0, 80)})`);
  }

  let info: TokenInfo | null = null;
  try {
    const r = await tokenInfo(mint);
    info = r.data;
    sources.info = r.source;
  } catch (e) {
    unavailable.push(`token info (${(e as Error).message.slice(0, 80)})`);
  }

  const top = pools.length ? pools.reduce((a, b) => (b.reserveUsd > a.reserveUsd ? b : a)) : null;

  let volumeHistory: { date: string; volumeUsd: number }[] | null = null;
  let dailyVolumes: number[] | null = null;
  let calibration: Calibration | null = null;
  if (top) {
    try {
      const r = await poolDailyOhlcv(top.address, mint, 31);
      sources.ohlcv = r.source;
      const full = completedDays(r.data, Date.now());
      volumeHistory = r.data.map((c) => ({ date: new Date(c.ts * 1000).toISOString().slice(0, 10), volumeUsd: c.volumeUsd }));
      dailyVolumes = full.map((c) => c.volumeUsd);
    } catch (e) {
      unavailable.push(`pool OHLCV (${(e as Error).message.slice(0, 80)})`);
    }
    try {
      const r = await poolTrades(top.address, mint);
      sources.trades = r.source;
      calibration = calibrate(r.data, mint, top);
    } catch (e) {
      unavailable.push(`pool trades (${(e as Error).message.slice(0, 80)})`);
    }
  }

  let realizableUsd: number | null = null;
  let sale = null;
  let maxSellAt1PctUsd: number | null = null;
  let maxSellAt5PctUsd: number | null = null;
  const isUsdc = mint === USDC_MINT;
  if (paperUsd !== null && isUsdc) {
    realizableUsd = paperUsd;
    notes.push("USDC is the settlement currency: counted at face value, no sale needed.");
  } else if (paperUsd !== null && poolsOk) {
    sale = estimateSale(paperUsd, pools);
    realizableUsd = sale.receiveUsd;
    maxSellAt1PctUsd = maxSellWithinImpact(pools, 0.01);
    maxSellAt5PctUsd = maxSellWithinImpact(pools, 0.05);
    if (pools.length === 0) notes.push("No pool with reserves is listed, so the model realizable value is $0.");
    if (pools.length >= 20) notes.push("Only the top 20 pools returned by CoinGecko are used; long-tail pools beyond that are ignored (conservative).");
  }

  const volume24hUsd = m?.volume24hUsd ?? (poolsOk ? pools.reduce((s, p) => s + p.volume24hUsd, 0) : null);
  const totalReserveUsd = poolsOk ? pools.reduce((s, p) => s + p.reserveUsd, 0) : (m?.totalReserveUsd ?? null);

  const jupiter = await jupiterSellQuote(mint, amountRaw, realizableUsd);
  if (jupiter.source) sources.jupiter = jupiter.source;

  // SOL is the network's base asset: pool-age and holder flags computed from wrapped-SOL pools
  // and token accounts are meaningless for it, so they are not raised.
  const flags: RiskFlag[] = isUsdc || mint === WSOL_MINT
    ? []
    : riskFlags({
        pools,
        info,
        positionUsd: paperUsd,
        dailyVolumes,
        topPool24hVolume: top ? top.volume24hUsd : null,
        now: new Date(),
      });
  const gapFlag = modelGapFlag(realizableUsd, jupiter.status === "ok" ? jupiter.receiveUsd : null);
  if (gapFlag) flags.push(gapFlag);

  return {
    mint,
    symbol: m?.symbol ?? null,
    amount,
    priceUsd,
    paperUsd,
    realizableUsd,
    haircutPct: paperUsd !== null && realizableUsd !== null ? haircutPct(paperUsd, realizableUsd) : null,
    daysToExit: exitDays(isUsdc, paperUsd, volume24hUsd),
    maxSellAt1PctUsd,
    maxSellAt5PctUsd,
    volume24hUsd,
    totalReserveUsd,
    sale,
    pools,
    info,
    volumeHistory,
    calibration,
    jupiter,
    flags,
    notes,
    sources,
    unavailable,
  };
}
