// Tests against real CoinGecko onchain responses captured on 2026-12-11 (token CLAUDIA,
// 2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM, deepest pool Fe7bpDYC...). The response
// format of the CoinGecko /onchain endpoints and GeckoTerminal's public API is the same.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { calibrate, dropMigratedCurves, estimateSale, maxSellWithinImpact, priceImpact, riskFlags } from "@/lib/model";
import { completedDays, parseInfo, parseOhlcv, parsePools, parseTrades } from "@/lib/parse";

const MINT = "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM";
const load = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", f), "utf8"));

const pools = parsePools(load("claudia-pools.json"), MINT);
const info = parseInfo(load("claudia-info.json"));
const ohlcv = parseOhlcv(load("claudia-ohlcv-day.json"));
const trades = parseTrades(load("claudia-trades.json"));

describe("parsers on real responses", () => {
  it("parses the top pools", () => {
    expect(pools.length).toBeGreaterThan(5);
    expect(pools.length).toBeLessThanOrEqual(20);
    for (const p of pools) {
      expect(p.address).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
      expect(Number.isFinite(p.reserveUsd)).toBe(true);
      expect(p.feeRate).toBeGreaterThan(0);
    }
    const deepest = pools.reduce((a, b) => (b.reserveUsd > a.reserveUsd ? b : a));
    expect(deepest.address).toBe("Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr");
    expect(deepest.tokenIsBase).toBe(true);
  });

  it("parses token info", () => {
    expect(info.mintAuthority).toBe("no");
    expect(info.freezeAuthority).toBe("no");
    expect(info.holdersCount).toBeGreaterThan(1000);
    expect(info.top10Pct).toBeGreaterThan(0);
  });

  it("parses daily OHLCV oldest first and separates the partial day", () => {
    expect(ohlcv.length).toBeGreaterThan(5);
    for (let i = 1; i < ohlcv.length; i++) expect(ohlcv[i].ts).toBeGreaterThan(ohlcv[i - 1].ts);
    const last = ohlcv[ohlcv.length - 1].ts;
    const full = completedDays(ohlcv, (last + 3600) * 1000);
    expect(full.length).toBe(ohlcv.length - 1);
  });

  it("parses trades", () => {
    expect(trades.length).toBeGreaterThan(50);
    expect(trades.some((t) => t.from_token_address === MINT)).toBe(true);
  });
});

describe("model on real pools", () => {
  const { pools: usable } = dropMigratedCurves(pools.filter((p) => p.reserveUsd > 0));

  it("an $8.3k sale loses a few percent, a $500k sale loses a lot", () => {
    const small = estimateSale(8_300, usable);
    expect(small.costPct).toBeGreaterThan(0.002);
    expect(small.costPct).toBeLessThan(0.05);
    const big = estimateSale(500_000, usable);
    expect(big.costPct).toBeGreaterThan(0.3);
    expect(big.receiveUsd).toBeLessThan(usable.reduce((s, p) => s + p.reserveUsd / 2, 0));
  });

  it("impact sizes are consistent", () => {
    const x1 = maxSellWithinImpact(usable, 0.01);
    const x5 = maxSellWithinImpact(usable, 0.05);
    expect(x5).toBeGreaterThan(x1);
    expect(priceImpact(x1, usable)).toBeCloseTo(0.01, 5);
  });

  it("calibration produces finite comparisons from real sells", () => {
    const deepest = usable.reduce((a, b) => (b.reserveUsd > a.reserveUsd ? b : a));
    const c = calibrate(trades, MINT, deepest);
    expect(c.sellsConsidered).toBeGreaterThan(0);
    expect(c.points.length).toBeGreaterThan(0);
    for (const p of c.points) {
      expect(Number.isFinite(p.observedSlippage)).toBe(true);
      expect(p.modelSlippage).toBeGreaterThan(0);
    }
  });

  it("flags are computed without throwing on real data", () => {
    const daily = completedDays(ohlcv, Date.now()).map((c) => c.volumeUsd);
    const f = riskFlags({ pools: usable, info, positionUsd: 8_300, dailyVolumes: daily, topPool24hVolume: usable[0].volume24hUsd, now: new Date("2026-12-11T06:00:00Z") });
    expect(f.find((x) => x.id === "freeze-authority")).toBeUndefined();
  });
});
