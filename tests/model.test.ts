import { describe, expect, it } from "vitest";
import {
  calibrate,
  cpMarginal,
  cpOut,
  daysToExit,
  dropMigratedCurves,
  estimateSale,
  haircutPct,
  maxSellWithinImpact,
  median,
  priceImpact,
  riskFlags,
  toCpPool,
  waterFill,
  type RawTrade,
} from "@/lib/model";
import type { PoolLiquidity, TokenInfo } from "@/lib/types";

function pool(over: Partial<PoolLiquidity> = {}): PoolLiquidity {
  return {
    address: over.address ?? "P" + Math.random().toString(36).slice(2),
    name: "TOK / SOL",
    dex: "raydium",
    reserveUsd: 200_000,
    volume24hUsd: 50_000,
    feeRate: 0.003,
    feeAssumed: true,
    createdAt: "2024-01-01T00:00:00Z",
    tokenIsBase: true,
    ...over,
  };
}

describe("constant-product pool", () => {
  it("splits reserve_in_usd 50/50", () => {
    expect(toCpPool(pool({ reserveUsd: 1000, feeRate: 0.01 }))).toEqual({ rt: 500, rq: 500, fee: 0.01 });
  });

  it("matches the x*y=k formula with fee on input", () => {
    const p = { rt: 1000, rq: 1000, fee: 0.003 };
    const x = 100;
    const xin = x * (1 - 0.003);
    expect(cpOut(x, p)).toBeCloseTo((1000 * xin) / (1000 + xin), 10);
  });

  it("tiny trades pay only the fee; huge trades approach the quote reserve", () => {
    const p = { rt: 1e6, rq: 1e6, fee: 0.0025 };
    expect(cpOut(1, p)).toBeCloseTo(0.9975, 5);
    expect(cpOut(1e12, p)).toBeLessThan(1e6);
    expect(cpOut(1e12, p)).toBeGreaterThan(0.999 * 1e6);
  });

  it("marginal output is the derivative of cpOut", () => {
    const p = { rt: 5000, rq: 5000, fee: 0.003 };
    const x = 1234;
    const h = 1e-4;
    expect(cpMarginal(x, p)).toBeCloseTo((cpOut(x + h, p) - cpOut(x - h, p)) / (2 * h), 6);
  });

  it("returns 0 for empty pools or non-positive sales", () => {
    expect(cpOut(100, { rt: 0, rq: 0, fee: 0 })).toBe(0);
    expect(cpOut(0, { rt: 10, rq: 10, fee: 0 })).toBe(0);
    expect(cpOut(-5, { rt: 10, rq: 10, fee: 0 })).toBe(0);
  });
});

describe("water-filling split", () => {
  it("allocations sum to the sale", () => {
    const pools = [toCpPool(pool({ reserveUsd: 1e5 })), toCpPool(pool({ reserveUsd: 3e5 })), toCpPool(pool({ reserveUsd: 2e4, feeRate: 0.01 }))];
    for (const total of [10, 1_000, 50_000, 5e6]) {
      const a = waterFill(total, pools);
      expect(a.reduce((s, x) => s + x, 0)).toBeCloseTo(total, 6);
      expect(a.every((x) => x >= 0)).toBe(true);
    }
  });

  it("splits equally across identical pools", () => {
    const p = toCpPool(pool());
    const a = waterFill(30_000, [p, p, p]);
    expect(a[0]).toBeCloseTo(10_000, 4);
    expect(a[1]).toBeCloseTo(10_000, 4);
    expect(a[2]).toBeCloseTo(10_000, 4);
  });

  it("zero-fee split is proportional to depth", () => {
    const a = waterFill(9_000, [toCpPool(pool({ reserveUsd: 1e5, feeRate: 0 })), toCpPool(pool({ reserveUsd: 2e5, feeRate: 0 }))]);
    expect(a[1] / a[0]).toBeCloseTo(2, 6);
  });

  it("equalises marginal output across pools that receive flow (optimality)", () => {
    const pools = [toCpPool(pool({ reserveUsd: 8e4, feeRate: 0.0025 })), toCpPool(pool({ reserveUsd: 3e5, feeRate: 0.003 })), toCpPool(pool({ reserveUsd: 1.5e5, feeRate: 0.01 }))];
    const a = waterFill(40_000, pools);
    const m = a.map((x, i) => cpMarginal(x, pools[i]));
    expect(m[0]).toBeCloseTo(m[1], 6);
    expect(m[1]).toBeCloseTo(m[2], 6);
    // Any small reallocation lowers the total output.
    const out = (xs: number[]) => xs.reduce((s, x, i) => s + cpOut(x, pools[i]), 0);
    const base = out(a);
    expect(out([a[0] + 100, a[1] - 100, a[2]])).toBeLessThan(base);
    expect(out([a[0] - 100, a[1], a[2] + 100])).toBeLessThan(base);
  });

  it("skips a high-fee pool for a small sale", () => {
    const pools = [toCpPool(pool({ reserveUsd: 1e6, feeRate: 0.0025 })), toCpPool(pool({ reserveUsd: 1e6, feeRate: 0.05 }))];
    const a = waterFill(100, pools);
    expect(a[1]).toBe(0);
    expect(a[0]).toBeCloseTo(100, 8);
  });

  it("beats selling everything in the deepest pool", () => {
    const ps = [pool({ reserveUsd: 3e5 }), pool({ reserveUsd: 1e5 }), pool({ reserveUsd: 5e4 })];
    const split = estimateSale(60_000, ps).receiveUsd;
    const single = cpOut(60_000, toCpPool(ps[0]));
    expect(split).toBeGreaterThan(single);
  });

  it("handles no pools", () => {
    expect(waterFill(100, [])).toEqual([]);
    const e = estimateSale(100, []);
    expect(e.receiveUsd).toBe(0);
    expect(e.costPct).toBe(1);
  });
});

describe("sale estimate, impact and exit metrics", () => {
  it("cost of a sale equal to the token-side depth of one zero-fee pool is 50%", () => {
    const e = estimateSale(50_000, [pool({ reserveUsd: 100_000, feeRate: 0 })]);
    expect(e.receiveUsd).toBeCloseTo(25_000, 6);
    expect(e.costPct).toBeCloseTo(0.5, 9);
  });

  it("max size within impact matches the closed form T*i/(1-i) for zero-fee pools", () => {
    const ps = [pool({ reserveUsd: 2e5 }), pool({ reserveUsd: 6e5 })];
    const T = (2e5 + 6e5) / 2;
    for (const i of [0.01, 0.05]) {
      const x = maxSellWithinImpact(ps, i);
      expect(x).toBeCloseTo((T * i) / (1 - i), 2);
      expect(priceImpact(x, ps)).toBeCloseTo(i, 6);
    }
  });

  it("max size is 0 without liquidity or with a nonsense impact", () => {
    expect(maxSellWithinImpact([], 0.01)).toBe(0);
    expect(maxSellWithinImpact([pool()], 0)).toBe(0);
    expect(maxSellWithinImpact([pool()], 1)).toBe(0);
  });

  it("days to exit at 10% participation", () => {
    expect(daysToExit(50_000, 100_000)).toBeCloseTo(5);
    expect(daysToExit(50_000, 100_000, 0.2)).toBeCloseTo(2.5);
    expect(daysToExit(0, 0)).toBe(0);
    expect(daysToExit(1000, 0)).toBe(Infinity);
    expect(daysToExit(NaN, 10)).toBeNull();
  });

  it("haircut", () => {
    expect(haircutPct(100, 80)).toBeCloseTo(0.2);
    expect(haircutPct(0, 0)).toBeNull();
  });

  it("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("pump.fun curves", () => {
  it("drops bonding curves once a migrated pool exists", () => {
    const ps = [pool({ dex: "pumpswap" }), pool({ dex: "pump-fun" }), pool({ dex: "meteora" })];
    const r = dropMigratedCurves(ps);
    expect(r.dropped).toBe(1);
    expect(r.pools.map((p) => p.dex)).toEqual(["pumpswap", "meteora"]);
  });
  it("keeps the curve when it is the only venue", () => {
    const ps = [pool({ dex: "pump-fun" }), pool({ dex: "meteora" })];
    expect(dropMigratedCurves(ps).dropped).toBe(0);
  });
});

describe("calibration", () => {
  const MINT = "Tok1111111111111111111111111111111111111111";
  const SOL = "So11111111111111111111111111111111111111112";

  it("observed equals model when trades follow the constant-product curve exactly", () => {
    const reserve = 200_000;
    const p0 = toCpPool(pool({ reserveUsd: reserve, feeRate: 0 }));
    const trades: RawTrade[] = [];
    let t = Date.parse("2026-12-10T00:00:00Z");
    for (const size of [500, 2_000, 8_000, 1_000, 4_000, 300]) {
      // Reference buy at price 1, then a sell of `size` executed on the curve at average price Rt/(Rt+x).
      trades.push({ tx_hash: `b${size}`, block_timestamp: new Date(t).toISOString(), from_token_address: SOL, to_token_address: MINT, price_from_in_usd: "150", price_to_in_usd: "1", volume_in_usd: "10" });
      t += 1000;
      const exec = p0.rt / (p0.rt + size);
      trades.push({ tx_hash: `s${size}`, block_timestamp: new Date(t).toISOString(), from_token_address: MINT, to_token_address: SOL, price_from_in_usd: String(exec), price_to_in_usd: "150", volume_in_usd: String(size) });
      t += 1000;
    }
    const c = calibrate(trades, MINT, pool({ reserveUsd: reserve, feeRate: 0 }));
    expect(c.sellsConsidered).toBe(6);
    expect(c.points).toHaveLength(6);
    for (const p of c.points) expect(p.observedSlippage).toBeCloseTo(p.modelSlippage, 9);
    expect(c.ratio).toBeCloseTo(1, 9);
    expect(c.points[0].sizeUsd).toBe(8_000); // largest first
  });

  it("ignores buys, the first trade and trades without a usable reference", () => {
    const trades: RawTrade[] = [
      { tx_hash: "s0", block_timestamp: "2026-12-10T00:00:00Z", from_token_address: MINT, to_token_address: SOL, price_from_in_usd: "1", price_to_in_usd: "150", volume_in_usd: "100" },
      { tx_hash: "b1", block_timestamp: "2026-12-10T00:00:01Z", from_token_address: SOL, to_token_address: MINT, price_from_in_usd: "150", price_to_in_usd: "0", volume_in_usd: "100" },
      { tx_hash: "s2", block_timestamp: "2026-12-10T00:00:02Z", from_token_address: MINT, to_token_address: SOL, price_from_in_usd: "0.99", price_to_in_usd: "150", volume_in_usd: "100" },
    ];
    const c = calibrate(trades, MINT, pool());
    expect(c.sellsConsidered).toBe(1); // s0 has no previous trade
    expect(c.points).toHaveLength(0); // s2's reference price is 0
    expect(c.ratio).toBeNull();
    expect(c.note).toMatch(/Too few/);
  });
});

describe("risk flags", () => {
  const now = new Date("2026-12-11T00:00:00Z");
  const cleanInfo: TokenInfo = { mintAuthority: "no", freezeAuthority: "no", isHoneypot: "unknown", holdersCount: 1000, top10Pct: 20, gtScore: 80 };

  it("raises nothing for a healthy, diversified token", () => {
    const f = riskFlags({ pools: [pool({ reserveUsd: 5e5 }), pool({ reserveUsd: 4e5 })], info: cleanInfo, positionUsd: 1000, dailyVolumes: [1e5, 1e5, 1e5, 1e5], topPool24hVolume: 9e4, now });
    expect(f).toEqual([]);
  });

  it("raises each flag on its trigger", () => {
    const f = riskFlags({
      pools: [pool({ reserveUsd: 9e4, createdAt: "2026-12-01T00:00:00Z", volume24hUsd: 1000 }), pool({ reserveUsd: 1e4 })],
      info: { ...cleanInfo, freezeAuthority: "4Xyz...", mintAuthority: "9abc...", top10Pct: 75, isHoneypot: "yes" },
      positionUsd: 50_000,
      dailyVolumes: [10_000, 12_000, 11_000, 9_000, 10_000, 10_000, 11_000],
      topPool24hVolume: 1000,
      now,
    });
    const ids = f.map((x) => x.id).sort();
    expect(ids).toEqual(["freeze-authority", "holder-concentration", "honeypot", "mint-authority", "position-vs-liquidity", "single-pool", "volume-collapse", "young-pool"].sort());
  });

  it("flags tokens with no pool", () => {
    expect(riskFlags({ pools: [], info: null, positionUsd: 10, dailyVolumes: null, topPool24hVolume: null, now }).map((f) => f.id)).toEqual(["no-pools"]);
  });

  it("does not raise authority flags when info is unavailable", () => {
    const f = riskFlags({ pools: [pool(), pool()], info: null, positionUsd: 1, dailyVolumes: null, topPool24hVolume: null, now });
    expect(f.find((x) => x.id === "freeze-authority")).toBeUndefined();
  });
});

describe("model vs Jupiter gap flag", () => {
  it("flags large gaps in both directions only", async () => {
    const { modelGapFlag } = await import("@/lib/model");
    expect(modelGapFlag(100, 110)).toBeNull();
    expect(modelGapFlag(10, 644)?.label).toBe("Model below quote");
    expect(modelGapFlag(150, 100)?.label).toBe("Model above quote");
    expect(modelGapFlag(null, 100)).toBeNull();
    expect(modelGapFlag(100, 0)).toBeNull();
  });
});
