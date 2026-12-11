import { describe, expect, it } from "vitest";
import { getConfig } from "@/lib/config";
import { portfolioTotals, toCsv } from "@/lib/export";
import { uiAmount, isValidAddress, publicRpcLabel } from "@/lib/solana";
import type { Holding, PortfolioResponse, Source, TokenAnalysis } from "@/lib/types";

describe("config", () => {
  it("falls back to the keyless public API without a key", () => {
    const c = getConfig({});
    expect(c.plan).toBe("public");
    expect(c.baseUrl).toBe("https://api.geckoterminal.com/api/v2");
    expect(c.keyHeader).toBeNull();
    expect(c.ratePerMin).toBe(10);
  });
  it("uses demo with a key by default", () => {
    const c = getConfig({ COINGECKO_API_KEY: "k" });
    expect(c.plan).toBe("demo");
    expect(c.baseUrl).toBe("https://api.coingecko.com/api/v3");
    expect(c.keyHeader).toBe("x-cg-demo-api-key");
    expect(c.ratePerMin).toBe(100);
  });
  it("uses the pro root and header", () => {
    const c = getConfig({ COINGECKO_API_KEY: "k", COINGECKO_PLAN: "pro" });
    expect(c.baseUrl).toBe("https://pro-api.coingecko.com/api/v3");
    expect(c.keyHeader).toBe("x-cg-pro-api-key");
    expect(c.ratePerMin).toBeNull();
  });
  it("refuses a keyed plan without a key", () => {
    expect(getConfig({ COINGECKO_PLAN: "pro" }).plan).toBe("public");
  });
  it("accepts a rate override", () => {
    expect(getConfig({ COINGECKO_API_KEY: "k", COINGECKO_RATE_PER_MIN: "25" }).ratePerMin).toBe(25);
  });
});

describe("solana helpers", () => {
  it("converts raw amounts exactly", () => {
    expect(uiAmount(BigInt("764244218740"), 6)).toBe(764244.21874);
    expect(uiAmount(BigInt("1"), 9)).toBe(1e-9);
    expect(uiAmount(BigInt("5"), 0)).toBe(5);
  });
  it("validates addresses", () => {
    expect(isValidAddress("So11111111111111111111111111111111111111112")).toBe(true);
    expect(isValidAddress("not-an-address")).toBe(false);
    expect(isValidAddress("0OIl0OIl0OIl0OIl0OIl0OIl0OIl0OIl")).toBe(false);
  });
  it("never shows a custom RPC URL path or query (may hold a key)", () => {
    expect(publicRpcLabel("https://rpc.example.com/abc123?api-key=secret")).toBe("https://rpc.example.com (custom RPC)");
    expect(publicRpcLabel("https://api.mainnet-beta.solana.com")).toBe("https://api.mainnet-beta.solana.com");
  });
});

const src: Source = { provider: "coingecko", endpoint: "GET x", url: "https://x", fetchedAt: "2026-12-11T00:00:00Z" };
function holding(mint: string, paper: number | null): Holding {
  return { mint, amountRaw: "1", decimals: 0, amount: 1, program: "spl-token", symbol: mint, name: mint, imageUrl: null, priceUsd: paper, paperUsd: paper, volume24hUsd: null, totalReserveUsd: null, sources: { balance: src, price: src } };
}
function analysis(mint: string, paper: number, real: number, jup: TokenAnalysis["jupiter"]): TokenAnalysis {
  return {
    mint, symbol: mint, amount: 1, priceUsd: paper, paperUsd: paper, realizableUsd: real, haircutPct: 1 - real / paper, daysToExit: 1,
    maxSellAt1PctUsd: 1, maxSellAt5PctUsd: 5, volume24hUsd: 1, totalReserveUsd: 1, sale: null, pools: [], info: null, volumeHistory: null,
    calibration: null, jupiter: jup, flags: [], notes: [], sources: {}, unavailable: [],
    markUsd: jup.status === "ok" && jup.receiveUsd !== null ? Math.min(real, jup.receiveUsd) : jup.status === "no-route" ? 0 : real,
    markMethod: "model", unlistedRoute: null, liquidity: null, topHolders: null,
  };
}

describe("portfolio totals and export", () => {
  const holdings = [holding("A", 1000), holding("B", 500), holding("C", 0.5), holding("D", null)];
  const analyses = {
    A: analysis("A", 1000, 900, { status: "ok", receiveUsd: 880, priceImpactPct: 0.1, routeLabels: [], modelGapPct: 0.02 }),
    B: analysis("B", 500, 100, { status: "no-route", receiveUsd: 0, priceImpactPct: null, routeLabels: [], modelGapPct: null }),
  };

  it("sums only analysed tokens and reports the excluded paper", () => {
    const t = portfolioTotals(holdings, analyses, ["A", "B"]);
    expect(t.paperUsd).toBe(1500);
    expect(t.realizableUsd).toBe(1000);
    expect(t.haircutPct).toBeCloseTo(1 / 3);
    expect(t.excludedCount).toBe(1); // C (D has no price)
    expect(t.excludedPaperUsd).toBe(0.5);
    expect(t.jupiterUsd).toBe(880);
    expect(t.jupiterModelUsd).toBe(1000);
    expect(t.jupiterPaperUsd).toBe(1500);
    expect(t.markUsd).toBe(880); // A: min(900, 880); B: no route -> 0
  });

  it("leaves tokens with an unavailable Jupiter quote out of the ground-truth sum", () => {
    const a2 = { ...analyses, B: analysis("B", 500, 100, { status: "unavailable", receiveUsd: null, priceImpactPct: null, routeLabels: [], modelGapPct: null }) };
    const t = portfolioTotals(holdings, a2, ["A", "B"]);
    expect(t.jupiterCount).toBe(1);
    expect(t.jupiterPaperUsd).toBe(1000);
  });

  it("writes escaped CSV with attribution", () => {
    const p: PortfolioResponse = { wallet: "W", plan: { plan: "demo", baseUrl: "", ratePerMin: 100, hasKey: true }, holdings: [{ ...holding("A", 1000), symbol: 'X,"Y"' }], unpricedCount: 0, fetchedAt: "", errors: [] };
    const csv = toCsv(p, analyses, "2026-12-11T00:00:00Z");
    const lines = csv.split("\n");
    expect(lines[0]).toMatch(/CoinGecko API/);
    expect(lines[2]).toContain('"X,""Y"""');
    expect(lines[2]).toContain("880");
  });
});
