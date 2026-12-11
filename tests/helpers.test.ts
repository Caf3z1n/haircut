import { describe, expect, it } from "vitest";
import { avgLast, conservativeMark, cpOut, impliedDepth, medianWithInf, modelGapFlag, unlistedShare } from "@/lib/model";
import { parseHoldersChart, parseTopHolders, top10Unlabelled } from "@/lib/parse";

describe("impliedDepth", () => {
  it("recovers the reserve of a constant-product pool from one observed sale", () => {
    const R = 50_000;
    const fee = 0.003;
    const size = 2_000;
    // price received vs pre-trade price, fee included
    const out = cpOut(size, { rt: R, rq: R, fee });
    const slippage = 1 - out / size;
    expect(impliedDepth(size, slippage, fee)).toBeCloseTo(R, 3);
  });
  it("is infinite when the sale moved the price less than the fee alone", () => {
    expect(impliedDepth(1000, 0.001, 0.003)).toBe(Infinity);
  });
  it("is zero when nothing came back, and NaN for a zero size", () => {
    expect(impliedDepth(1000, 1, 0.003)).toBe(0);
    expect(impliedDepth(0, 0.1, 0.003)).toBeNaN();
  });
});

describe("medianWithInf", () => {
  it("keeps infinities and drops NaN", () => {
    expect(medianWithInf([3, Infinity, 1, NaN])).toBe(3);
    expect(medianWithInf([1, 2, Infinity, Infinity])).toBe(Infinity);
    expect(medianWithInf([1, 3])).toBe(2);
    expect(medianWithInf([])).toBeNull();
  });
});

describe("conservativeMark", () => {
  it("takes the lower of model and quote and says which", () => {
    expect(conservativeMark(100, 80)).toEqual({ usd: 80, method: "jupiter-quote" });
    expect(conservativeMark(100, 120)).toEqual({ usd: 100, method: "model" });
    expect(conservativeMark(100, null)).toEqual({ usd: 100, method: "model" });
    expect(conservativeMark(null, 50)).toEqual({ usd: 50, method: "jupiter-quote" });
    expect(conservativeMark(null, null)).toEqual({ usd: null, method: null });
  });
});

describe("unlistedShare", () => {
  const hops = [
    { ammKey: "A", label: "Raydium", percent: 60 },
    { ammKey: "B", label: "Pump.fun Amm", percent: 40 },
  ];
  it("measures the share of first hops through pools CoinGecko does not list", () => {
    const u = unlistedShare(hops, ["A"]);
    expect(u!.percent).toBeCloseTo(40);
    expect(u!.venues.map((v) => v.ammKey)).toEqual(["B"]);
  });
  it("is zero when every pool is listed and null without a route", () => {
    expect(unlistedShare(hops, ["A", "B"])!.percent).toBe(0);
    expect(unlistedShare([], ["A"])).toBeNull();
  });
  it("names the unlisted venue in the model-gap flag", () => {
    const f = modelGapFlag(10, 621, 0.25, unlistedShare(hops, ["A"]));
    expect(f).not.toBeNull();
    expect(f!.label).toBe("Quote uses unlisted pool");
    expect(f!.detail).toContain("Pump.fun Amm");
    expect(modelGapFlag(100, 101, 0.25, null)).toBeNull();
  });
});

describe("avgLast", () => {
  it("averages the last n values", () => {
    expect(avgLast([1, 2, 3, 4], 2)).toBe(3.5);
    expect(avgLast([5], 7)).toBe(5);
    expect(avgLast([], 7)).toBeNull();
  });
});

describe("holders parsing", () => {
  const top = {
    data: {
      attributes: {
        holders: [
          { rank: 2, address: "pool", label: "LP", percentage: "30.5", value: "1000" },
          { rank: 1, address: "whale", label: null, percentage: "12.0", value: null },
          { rank: 3, address: "x", percentage: "3" },
        ],
      },
    },
  };
  it("parses and sorts top holders", () => {
    const h = parseTopHolders(top);
    expect(h.map((x) => x.address)).toEqual(["whale", "pool", "x"]);
    expect(h[1]).toMatchObject({ label: "LP", percentage: 30.5, valueUsd: 1000 });
  });
  it("ignores labelled holders (pools, exchanges) in the concentration figure", () => {
    expect(top10Unlabelled(parseTopHolders(top))).toBeCloseTo(15);
    expect(top10Unlabelled([])).toBeNull();
  });
  it("parses the holders chart by date", () => {
    const c = parseHoldersChart({ data: { attributes: { token_holders_list: [["2026-12-02T00:00:00Z", 20], ["2026-12-01T00:00:00Z", 10]] } } });
    expect(c).toEqual([
      { date: "2026-12-01", holders: 10 },
      { date: "2026-12-02", holders: 20 },
    ]);
  });
});
