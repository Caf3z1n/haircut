import "server-only";
import {
  holdersChart,
  poolDailyOhlcv,
  poolTrades,
  tokenDailyOhlcv,
  tokenInfo,
  tokenPools,
  tokensMulti,
  topHolders,
  type TokenMarket,
} from "./coingecko";
import { HttpError } from "./http";
import { jupiterSellQuote } from "./jupiter";
import {
  avgLast,
  calibrate,
  conservativeMark,
  daysToExit,
  dropMigratedCurves,
  estimateSale,
  haircutPct,
  maxSellWithinImpact,
  modelGapFlag,
  riskFlags,
  unlistedShare,
} from "./model";
import { USDC_MINT, WSOL_MINT, uiAmount } from "./solana";
import { completedDays, top10Unlabelled } from "./parse";
import type { Calibration, LiquidityHistory, PoolLiquidity, RiskFlag, Source, TokenAnalysis, TokenInfo } from "./types";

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

function exitDays(paperUsd: number | null, volumeUsd: number | null): number | "never" | null {
  if (paperUsd === null || volumeUsd === null) return null;
  const d = daysToExit(paperUsd, volumeUsd, PARTICIPATION);
  return d === Infinity ? "never" : d;
}

/** True when the plan does not include the endpoint (CoinGecko answers 4xx). */
function planRefused(e: unknown) {
  return e instanceof HttpError && e.status >= 400 && e.status < 500 && e.status !== 429;
}

const short = (e: unknown) => (e as Error).message.slice(0, 80);

export async function analyzeToken(mint: string, amountRaw: string, decimals: number): Promise<TokenAnalysis> {
  const sources: Record<string, Source> = {};
  const unavailable: string[] = [];
  const notes: string[] = [];
  const amount = uiAmount(BigInt(amountRaw), decimals);
  const isUsdc = mint === USDC_MINT;
  const isSol = mint === WSOL_MINT;

  let m: TokenMarket | null = null;
  try {
    const r = await market(mint);
    m = r.m;
    if (r.source) sources.price = r.source;
  } catch (e) {
    unavailable.push(`price (${short(e)})`);
  }
  const priceUsd = m?.priceUsd ?? null;
  const paperUsd = priceUsd !== null ? amount * priceUsd : null;

  // Independent CoinGecko calls run concurrently (the pacer still spaces them per plan).
  const skip = isUsdc || isSol;
  const [poolsR, infoR, tokOhlcvR, holdersR, chartR] = await Promise.allSettled([
    tokenPools(mint),
    tokenInfo(mint),
    tokenDailyOhlcv(mint, 31),
    skip ? Promise.reject(new Error("skipped")) : topHolders(mint),
    skip ? Promise.reject(new Error("skipped")) : holdersChart(mint),
  ]);

  let pools: PoolLiquidity[] = [];
  let poolsOk = false;
  if (poolsR.status === "fulfilled") {
    pools = poolsR.value.data.filter((p) => p.reserveUsd > 0);
    const d = dropMigratedCurves(pools);
    pools = d.pools;
    if (d.dropped) notes.push(`Ignored ${d.dropped} pump.fun bonding-curve pool(s): the token has migrated to an AMM, so the curve no longer trades.`);
    sources.pools = poolsR.value.source;
    poolsOk = true;
  } else unavailable.push(`pools (${short(poolsR.reason)})`);

  let info: TokenInfo | null = null;
  if (infoR.status === "fulfilled") {
    info = infoR.value.data;
    sources.info = infoR.value.source;
  } else unavailable.push(`token info (${short(infoR.reason)})`);

  let holders: TokenAnalysis["topHolders"] = null;
  if (holdersR.status === "fulfilled") {
    holders = holdersR.value.data.slice(0, 20).map(({ rank, address, label, percentage }) => ({ rank, address, label, percentage }));
    sources.topHolders = holdersR.value.source;
    const ex = top10Unlabelled(holdersR.value.data);
    if (info && ex !== null) info = { ...info, top10Pct: ex, top10Source: "top-holders-unlabelled" };
  } else if (!skip) {
    if (planRefused(holdersR.reason)) notes.push("Top holders need a CoinGecko Analyst (or higher) plan: not shown.");
    else unavailable.push(`top holders (${short(holdersR.reason)})`);
  }

  const top = pools.length ? pools.reduce((a, b) => (b.reserveUsd > a.reserveUsd ? b : a)) : null;

  // Liquidity over time: token OHLCV across all pools (Analyst+), else the deepest pool's OHLCV.
  let liquidity: LiquidityHistory | null = null;
  let scope: "token" | "pool" | null = null;
  let candles: { ts: number; close: number; volumeUsd: number }[] | null = null;
  if (tokOhlcvR.status === "fulfilled" && tokOhlcvR.value.data.length) {
    candles = tokOhlcvR.value.data;
    scope = "token";
    sources.ohlcv = tokOhlcvR.value.source;
  } else if (top) {
    if (tokOhlcvR.status === "rejected" && !planRefused(tokOhlcvR.reason)) unavailable.push(`token OHLCV (${short(tokOhlcvR.reason)})`);
    try {
      const r = await poolDailyOhlcv(top.address, mint, 31);
      candles = r.data;
      scope = "pool";
      sources.ohlcv = r.source;
    } catch (e) {
      unavailable.push(`pool OHLCV (${short(e)})`);
    }
  }
  // The volume-collapse flag compares the deepest pool's 24h volume with that pool's own daily series.
  let topPoolDaily: number[] | null = null;
  if (candles && scope) {
    const full = completedDays(candles, Date.now()).map((c) => c.volumeUsd);
    const a7 = avgLast(full, 7);
    const a30 = avgLast(full, 30);
    const tokenScope = scope === "token";
    liquidity = {
      scope,
      daily: candles.map((c) => ({ date: new Date(c.ts * 1000).toISOString().slice(0, 10), volumeUsd: c.volumeUsd, close: c.close })),
      daysToExitNow: isUsdc ? 0 : tokenScope ? exitDays(paperUsd, m?.volume24hUsd ?? null) : null,
      daysToExit7d: isUsdc ? 0 : tokenScope ? exitDays(paperUsd, a7) : null,
      daysToExit30d: isUsdc ? 0 : tokenScope ? exitDays(paperUsd, a30) : null,
      avgVolume7d: a7,
      avgVolume30d: a30,
      holders: null,
    };
    if (scope === "pool") topPoolDaily = full;
  }
  if (liquidity && chartR.status === "fulfilled" && chartR.value.data.length) {
    liquidity.holders = chartR.value.data;
    sources.holdersChart = chartR.value.source;
  }

  // Calibration trades of the deepest pool and, when the history is token-wide, that pool's own series.
  let calibration: Calibration | null = null;
  if (top && !isUsdc) {
    const [tradesR, poolOhlcvR] = await Promise.allSettled([
      poolTrades(top.address, mint),
      scope === "token" ? poolDailyOhlcv(top.address, mint, 31) : Promise.resolve(null),
    ]);
    if (tradesR.status === "fulfilled") {
      sources.trades = tradesR.value.source;
      calibration = { ...calibrate(tradesR.value.data, mint, top), period: tradesR.value.period };
    } else unavailable.push(`pool trades (${short(tradesR.reason)})`);
    if (poolOhlcvR.status === "fulfilled" && poolOhlcvR.value) {
      topPoolDaily = completedDays(poolOhlcvR.value.data, Date.now()).map((c) => c.volumeUsd);
      sources.poolOhlcv = poolOhlcvR.value.source;
    }
  }

  let realizableUsd: number | null = null;
  let sale = null;
  let maxSellAt1PctUsd: number | null = null;
  let maxSellAt5PctUsd: number | null = null;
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
  const unlistedRoute =
    jupiter.status === "ok" && jupiter.firstHops && poolsR.status === "fulfilled"
      ? unlistedShare(jupiter.firstHops, poolsR.value.data.map((p) => p.address))
      : null;

  // SOL is the network's base asset: pool-age and holder flags computed from wrapped-SOL pools
  // and token accounts are meaningless for it, so they are not raised.
  const flags: RiskFlag[] = skip
    ? []
    : riskFlags({
        pools,
        info,
        positionUsd: paperUsd,
        dailyVolumes: topPoolDaily,
        topPool24hVolume: top ? top.volume24hUsd : null,
        now: new Date(),
      });
  const gapFlag = modelGapFlag(realizableUsd, jupiter.status === "ok" ? jupiter.receiveUsd : null, 0.25, unlistedRoute);
  if (gapFlag) flags.push(gapFlag);

  const mark = isUsdc
    ? { usd: paperUsd, method: "face-value" as const }
    : conservativeMark(realizableUsd, jupiter.status === "ok" ? jupiter.receiveUsd : jupiter.status === "no-route" ? 0 : null);

  return {
    mint,
    symbol: m?.symbol ?? null,
    amount,
    priceUsd,
    paperUsd,
    realizableUsd,
    haircutPct: paperUsd !== null && realizableUsd !== null ? haircutPct(paperUsd, realizableUsd) : null,
    daysToExit: isUsdc ? 0 : exitDays(paperUsd, volume24hUsd),
    maxSellAt1PctUsd,
    maxSellAt5PctUsd,
    volume24hUsd,
    totalReserveUsd,
    sale,
    pools,
    info,
    volumeHistory: liquidity ? liquidity.daily.map(({ date, volumeUsd }) => ({ date, volumeUsd })) : null,
    calibration,
    jupiter,
    markUsd: mark.usd,
    markMethod: mark.method,
    unlistedRoute,
    liquidity,
    topHolders: holders,
    flags,
    notes,
    sources,
    unavailable,
  };
}
