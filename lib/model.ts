// Pure liquidation math. No I/O here: everything is unit tested in tests/model.test.ts.
//
// Model: every pool is approximated as a constant-product (x*y=k) pool whose two sides
// are each worth half of the pool's reserve_in_usd at the current spot price. Selling
// `x` USD worth of the token (valued at spot) into such a pool returns
//     out = Rq * x(1-f) / (Rt + x(1-f))            with Rt = Rq = reserve/2
// A full position is split across pools by water-filling: the sale is allocated so that
// the marginal output of the last dollar sold is the same in every pool that receives
// flow, which is the optimal split for concave pool curves.

import type {
  Calibration,
  CalibrationPoint,
  PoolAllocation,
  PoolLiquidity,
  RiskFlag,
  SaleEstimate,
  TokenInfo,
} from "./types";

export interface CpPool {
  /** Token-side depth in USD at spot (reserve/2). */
  rt: number;
  /** Quote-side depth in USD (reserve/2). */
  rq: number;
  fee: number;
}

export function toCpPool(p: Pick<PoolLiquidity, "reserveUsd" | "feeRate">): CpPool {
  const half = Math.max(0, p.reserveUsd) / 2;
  return { rt: half, rq: half, fee: clampFee(p.feeRate) };
}

function clampFee(f: number): number {
  if (!Number.isFinite(f) || f < 0) return 0;
  return Math.min(f, 0.99);
}

/** USD received for selling `xUsd` (valued at spot) into one constant-product pool. */
export function cpOut(xUsd: number, pool: CpPool): number {
  if (xUsd <= 0 || pool.rt <= 0 || pool.rq <= 0) return 0;
  const xin = xUsd * (1 - pool.fee);
  return (pool.rq * xin) / (pool.rt + xin);
}

/** Marginal USD out per extra USD sold, at cumulative sale x. */
export function cpMarginal(xUsd: number, pool: CpPool): number {
  if (pool.rt <= 0 || pool.rq <= 0) return 0;
  const g = 1 - pool.fee;
  const d = pool.rt + g * Math.max(0, xUsd);
  return (g * pool.rq * pool.rt) / (d * d);
}

/** Amount sold into `pool` when the common marginal output level is `lambda`. */
function allocAtLevel(lambda: number, pool: CpPool): number {
  if (pool.rt <= 0 || pool.rq <= 0) return 0;
  const g = 1 - pool.fee;
  if (g <= 0) return 0;
  if (cpMarginal(0, pool) <= lambda) return 0;
  const d = Math.sqrt((g * pool.rq * pool.rt) / lambda);
  return Math.max(0, (d - pool.rt) / g);
}

/**
 * Optimal split of a sale of `totalUsd` across pools (water-filling).
 * Returns the amount sold into each pool, in the same order.
 */
export function waterFill(totalUsd: number, pools: CpPool[]): number[] {
  const n = pools.length;
  if (totalUsd <= 0 || n === 0) return new Array(n).fill(0);
  const live = pools.map((p) => p.rt > 0 && p.rq > 0 && p.fee < 1);
  if (!live.some(Boolean)) return new Array(n).fill(0);

  let hi = Math.max(...pools.map((p, i) => (live[i] ? cpMarginal(0, p) : 0)));
  let lo = hi;
  const sumAt = (l: number) => pools.reduce((s, p, i) => s + (live[i] ? allocAtLevel(l, p) : 0), 0);
  // Find a lower bound where the allocation exceeds the target.
  let guard = 0;
  while (sumAt(lo) < totalUsd && guard++ < 400) lo /= 2;
  // Bisect in log space.
  for (let i = 0; i < 200; i++) {
    const mid = Math.sqrt(lo * hi);
    if (sumAt(mid) > totalUsd) lo = mid;
    else hi = mid;
    if (hi / lo - 1 < 1e-12) break;
  }
  const raw = pools.map((p, i) => (live[i] ? allocAtLevel(hi, p) : 0));
  // Rescale tiny residual so allocations sum exactly to the sale.
  const s = raw.reduce((a, b) => a + b, 0);
  return s > 0 ? raw.map((x) => (x * totalUsd) / s) : raw;
}

/**
 * A pump.fun bonding curve stops trading once the token migrates to an AMM (PumpSwap or
 * Raydium), but its last reserves can still be listed. Drop curves when a migrated pool exists.
 */
export function dropMigratedCurves(pools: PoolLiquidity[]): { pools: PoolLiquidity[]; dropped: number } {
  const migrated = pools.some((p) => p.dex === "pumpswap" || p.dex.startsWith("raydium"));
  if (!migrated) return { pools, dropped: 0 };
  const kept = pools.filter((p) => p.dex !== "pump-fun");
  return { pools: kept, dropped: pools.length - kept.length };
}

/** Estimate the proceeds of selling `sellUsd` (spot value) across `pools`. */
export function estimateSale(sellUsd: number, pools: PoolLiquidity[]): SaleEstimate {
  const cp = pools.map(toCpPool);
  const alloc = waterFill(sellUsd, cp);
  const allocations: PoolAllocation[] = pools.map((pool, i) => ({
    pool,
    sellUsd: alloc[i],
    receiveUsd: cpOut(alloc[i], cp[i]),
  }));
  const receiveUsd = allocations.reduce((s, a) => s + a.receiveUsd, 0);
  return {
    sellUsd,
    receiveUsd,
    costPct: sellUsd > 0 ? 1 - receiveUsd / sellUsd : 0,
    allocations: allocations.filter((a) => a.sellUsd > 0).sort((a, b) => b.sellUsd - a.sellUsd),
  };
}

/** Price impact (excluding fees) of an optimally routed sale of `sellUsd`. */
export function priceImpact(sellUsd: number, pools: PoolLiquidity[]): number {
  if (sellUsd <= 0) return 0;
  const noFee = pools.map((p) => ({ ...p, feeRate: 0 }));
  const est = estimateSale(sellUsd, noFee);
  return est.costPct;
}

/**
 * Largest sale (USD at spot) whose price impact, excluding pool fees, stays <= `impact`.
 * With zero-fee constant-product pools of total depth T = sum(Rt), the optimal split is
 * proportional to depth and impact = x/(T+x), so the answer is T*impact/(1-impact).
 * We still solve numerically so the function stays correct if the pool model changes.
 */
export function maxSellWithinImpact(pools: PoolLiquidity[], impact: number): number {
  if (impact <= 0 || impact >= 1) return 0;
  const depth = pools.reduce((s, p) => s + Math.max(0, p.reserveUsd) / 2, 0);
  if (depth <= 0) return 0;
  let lo = 0;
  let hi = depth * 1000;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (priceImpact(mid, pools) <= impact) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-9 * Math.max(1, hi)) break;
  }
  return lo;
}

/** Days needed to exit if selling at most `participation` of the 24h volume per day. */
export function daysToExit(positionUsd: number, volume24hUsd: number, participation = 0.1): number | null {
  if (!(positionUsd >= 0) || !Number.isFinite(positionUsd)) return null;
  if (positionUsd === 0) return 0;
  if (!(volume24hUsd > 0) || !(participation > 0)) return Infinity;
  return positionUsd / (volume24hUsd * participation);
}

export function haircutPct(paperUsd: number, realizableUsd: number): number | null {
  if (!(paperUsd > 0)) return null;
  return 1 - realizableUsd / paperUsd;
}

export function median(xs: number[]): number | null {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// ---------------------------------------------------------------------------
// Calibration against observed trades
// ---------------------------------------------------------------------------

export interface RawTrade {
  tx_hash: string;
  block_timestamp: string;
  block_number?: number;
  kind?: string;
  from_token_address: string;
  to_token_address: string;
  price_from_in_usd: string;
  price_to_in_usd: string;
  volume_in_usd: string;
}

function tokenPriceInTrade(t: RawTrade, mint: string): number | null {
  if (t.from_token_address === mint) return Number(t.price_from_in_usd);
  if (t.to_token_address === mint) return Number(t.price_to_in_usd);
  return null;
}

/**
 * Compare the model with what recent sells actually did to the price in one pool.
 * For each sell of the token, observed slippage = (previous trade's token price - this
 * trade's execution price) / previous price. The model's prediction for that sale is the
 * single-pool constant-product cost (impact + fee) for the same USD size.
 * Only the largest sells are kept (small sells are dominated by noise).
 */
export function calibrate(
  trades: RawTrade[],
  mint: string,
  pool: PoolLiquidity,
  maxPoints = 20,
): Calibration {
  const cp = toCpPool(pool);
  const ordered = [...trades].sort((a, b) => {
    const ta = Date.parse(a.block_timestamp);
    const tb = Date.parse(b.block_timestamp);
    if (ta !== tb) return ta - tb;
    return (a.block_number ?? 0) - (b.block_number ?? 0);
  });
  const points: CalibrationPoint[] = [];
  let sells = 0;
  for (let i = 1; i < ordered.length; i++) {
    const t = ordered[i];
    if (t.from_token_address !== mint) continue;
    sells++;
    const ref = tokenPriceInTrade(ordered[i - 1], mint);
    const exec = Number(t.price_from_in_usd);
    const size = Number(t.volume_in_usd);
    if (!ref || !(ref > 0) || !(exec > 0) || !(size > 0)) continue;
    const modelOut = cpOut(size, cp);
    points.push({
      txHash: t.tx_hash,
      time: t.block_timestamp,
      sizeUsd: size,
      observedSlippage: (ref - exec) / ref,
      modelSlippage: size > 0 ? 1 - modelOut / size : 0,
    });
  }
  const top = points.sort((a, b) => b.sizeUsd - a.sizeUsd).slice(0, maxPoints);
  const mo = median(top.map((p) => p.observedSlippage));
  const mm = median(top.map((p) => p.modelSlippage));
  const ratio = mo !== null && mm !== null && mm > 0 ? mo / mm : null;
  const depths = top.map((p) => impliedDepth(p.sizeUsd, p.observedSlippage, pool.feeRate));
  const medDepth = top.length >= 5 ? medianWithInf(depths) : null;
  const listed = Math.max(0, pool.reserveUsd) / 2;
  return {
    depthFactor: medDepth !== null && listed > 0 ? medDepth / listed : null,
    poolAddress: pool.address,
    sellsConsidered: sells,
    points: top,
    medianObserved: mo,
    medianModel: mm,
    ratio,
    note:
      top.length < 5
        ? "Too few recent sells in this pool to calibrate; treat the comparison as anecdotal."
        : "Observed moves are noisy: aggregator routing, other trades in the same block and SOL price changes all add error.",
  };
}

// ---------------------------------------------------------------------------
// Risk flags
// ---------------------------------------------------------------------------

export interface FlagInputs {
  pools: PoolLiquidity[];
  info: TokenInfo | null;
  positionUsd: number | null;
  /** Daily volumes of the deepest pool, oldest first, excluding the current partial day. */
  dailyVolumes: number[] | null;
  /** 24h volume of the deepest pool. */
  topPool24hVolume: number | null;
  now: Date;
}

export const FLAG_THRESHOLDS = {
  singlePoolShare: 0.8,
  youngPoolDays: 30,
  volumeCollapseRatio: 0.3,
  holderTop10Pct: 50,
  positionVsDepth: 0.1,
};

export function riskFlags(x: FlagInputs): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const pools = x.pools.filter((p) => p.reserveUsd > 0);
  const total = pools.reduce((s, p) => s + p.reserveUsd, 0);

  if (pools.length === 0) {
    flags.push({ id: "no-pools", severity: "high", label: "No liquid pool", detail: "CoinGecko lists no pool with reserves for this token." });
  } else {
    const top = pools.reduce((a, b) => (b.reserveUsd > a.reserveUsd ? b : a));
    const share = top.reserveUsd / total;
    if (share >= FLAG_THRESHOLDS.singlePoolShare) {
      flags.push({
        id: "single-pool",
        severity: "medium",
        label: "Single-pool liquidity",
        detail: `${(share * 100).toFixed(0)}% of listed liquidity sits in ${top.name} (${top.dex}).`,
      });
    }
    if (top.createdAt) {
      const ageDays = (x.now.getTime() - Date.parse(top.createdAt)) / 86_400_000;
      if (ageDays >= 0 && ageDays < FLAG_THRESHOLDS.youngPoolDays) {
        flags.push({
          id: "young-pool",
          severity: "medium",
          label: "Young pool",
          detail: `Deepest pool was created ${ageDays.toFixed(1)} days ago.`,
        });
      }
    }
    if (x.positionUsd && x.positionUsd > FLAG_THRESHOLDS.positionVsDepth * total) {
      flags.push({
        id: "position-vs-liquidity",
        severity: "high",
        label: "Position large vs liquidity",
        detail: `Position is ${((x.positionUsd / total) * 100).toFixed(0)}% of all listed pool reserves.`,
      });
    }
  }

  if (x.info) {
    if (isPresent(x.info.freezeAuthority)) {
      flags.push({ id: "freeze-authority", severity: "high", label: "Freeze authority", detail: "The mint keeps a freeze authority: holder accounts can be frozen." });
    }
    if (isPresent(x.info.mintAuthority)) {
      flags.push({ id: "mint-authority", severity: "medium", label: "Mint authority", detail: "The mint keeps a mint authority: supply can be inflated." });
    }
    if (x.info.isHoneypot === true || x.info.isHoneypot === "yes") {
      flags.push({ id: "honeypot", severity: "high", label: "Honeypot", detail: "CoinGecko marks this token as a honeypot." });
    }
    if (x.info.top10Pct !== null && x.info.top10Pct > FLAG_THRESHOLDS.holderTop10Pct) {
      flags.push({
        id: "holder-concentration",
        severity: "low",
        label: "Concentrated holders",
        detail:
          x.info.top10Source === "top-holders-unlabelled"
            ? `The 10 largest holders not labelled as pools or exchanges own ${x.info.top10Pct.toFixed(0)}% of supply (CoinGecko top holders, beta).`
            : `Top 10 holders own ${x.info.top10Pct.toFixed(0)}% of supply (CoinGecko beta data; may include pools and exchanges).`,
      });
    }
  }

  if (x.dailyVolumes && x.dailyVolumes.length >= 3 && x.topPool24hVolume !== null) {
    const last7 = x.dailyVolumes.slice(-7);
    const avg = last7.reduce((a, b) => a + b, 0) / last7.length;
    if (avg > 0 && x.topPool24hVolume < FLAG_THRESHOLDS.volumeCollapseRatio * avg) {
      flags.push({
        id: "volume-collapse",
        severity: "medium",
        label: "Volume collapsing",
        detail: `Deepest pool traded $${fmt(x.topPool24hVolume)} in 24h vs a ${last7.length}-day average of $${fmt(avg)}.`,
      });
    }
  }
  return flags;
}

/** CoinGecko returns "no" for revoked authorities; anything else non-empty is present. */
function isPresent(v: string | null): boolean {
  if (v === null || v === undefined) return false;
  const s = String(v).trim().toLowerCase();
  return s !== "" && s !== "no" && s !== "null" && s !== "none";
}

function fmt(n: number): string {
  return n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : n.toFixed(0);
}

/**
 * Compares the model with the executable Jupiter quote. A large gap means the pool model
 * is not a good description of this token's liquidity, and the UI says so instead of hiding it.
 */
export function modelGapFlag(
  modelUsd: number | null,
  jupiterUsd: number | null,
  threshold = 0.25,
  unlisted: { percent: number; venues: { label: string; ammKey: string; percent: number }[] } | null = null,
): RiskFlag | null {
  if (modelUsd === null || jupiterUsd === null || !(jupiterUsd > 0)) return null;
  const gap = (modelUsd - jupiterUsd) / jupiterUsd;
  if (gap < -threshold) {
    const above = ((jupiterUsd / Math.max(modelUsd, 1e-9) - 1) * 100).toFixed(0);
    const why =
      unlisted && unlisted.percent >= 1
        ? `Jupiter routes ${unlisted.percent.toFixed(0)}% of the sale through ${unlisted.venues
            .map((v) => `${v.label} pool ${v.ammKey.slice(0, 4)}…${v.ammKey.slice(-4)}`)
            .join(", ")}, which CoinGecko does not list among this token's pools.`
        : "No unlisted venue in Jupiter's first hop, so concentrated liquidity near the price is the likely cause.";
    return {
      id: "model-gap",
      severity: "low",
      label: unlisted && unlisted.percent >= 1 ? "Quote uses unlisted pool" : "Model below quote",
      detail: `Jupiter's executable quote is ${above}% above the model. ${why} The conservative mark uses the model.`,
    };
  }
  if (gap > threshold) {
    return {
      id: "model-gap",
      severity: "medium",
      label: "Model above quote",
      detail: `The model is ${(gap * 100).toFixed(0)}% above Jupiter's executable quote: listed reserves overstate usable depth (e.g. concentrated liquidity far from the price). The conservative mark uses the quote.`,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Trade-calibrated depth
// ---------------------------------------------------------------------------

/**
 * Per-side depth D that would make a constant-product pool with fee f produce the observed
 * cost s for a sale of x: 1 - s = g D / (D + g x), g = 1 - f  =>  D = g x (1 - s) / (g - (1 - s)).
 * A sale that cost no more than the fee implies unbounded depth (Infinity).
 */
export function impliedDepth(sizeUsd: number, observedSlippage: number, fee: number): number {
  const g = 1 - fee;
  const r = 1 - observedSlippage;
  if (!(sizeUsd > 0)) return NaN;
  if (r >= g) return Infinity;
  if (r <= 0) return 0;
  return (g * sizeUsd * r) / (g - r);
}

/** Median that keeps +Infinity values (they sort last). */
export function medianWithInf(xs: number[]): number | null {
  const v = xs.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const m = Math.floor(v.length / 2);
  if (v.length % 2) return v[m];
  const a = v[m - 1];
  const b = v[m];
  return a === Infinity || b === Infinity ? (a === Infinity ? Infinity : b === Infinity ? Infinity : (a + b) / 2) : (a + b) / 2;
}

/** Conservative mark: lower of the model and an executable quote. */
export function conservativeMark(modelUsd: number | null, quoteUsd: number | null): { usd: number | null; method: "model" | "jupiter-quote" | null } {
  if (modelUsd === null && quoteUsd === null) return { usd: null, method: null };
  if (quoteUsd === null) return { usd: modelUsd, method: "model" };
  if (modelUsd === null || quoteUsd < modelUsd) return { usd: quoteUsd, method: "jupiter-quote" };
  return { usd: modelUsd, method: "model" };
}

/** Share of the first-hop flow that goes through venues not in `listed`. */
export function unlistedShare(
  hops: { ammKey: string; label: string; percent: number }[],
  listed: string[],
): { percent: number; venues: { label: string; ammKey: string; percent: number }[] } | null {
  if (hops.length === 0) return null;
  const set = new Set(listed);
  const total = hops.reduce((s, h) => s + h.percent, 0) || 1;
  const venues = hops.filter((h) => !set.has(h.ammKey)).map((h) => ({ ...h, percent: (h.percent / total) * 100 }));
  const percent = venues.reduce((s, v) => s + v.percent, 0);
  return { percent, venues };
}

/** Average of the last `n` values (completed days). */
export function avgLast(xs: number[], n: number): number | null {
  const v = xs.slice(-n);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
