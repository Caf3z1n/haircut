import "server-only";
import { getConfig } from "./config";
import { fetchJson, HttpError } from "./http";
import { USDC_MINT } from "./solana";
import type { JupiterCheck } from "./types";

interface Quote {
  outAmount: string;
  priceImpactPct: string;
  routePlan: { percent: number; swapInfo: { label: string; ammKey: string; inputMint: string } }[];
}

/**
 * Executable ExactIn quote for selling `amountRaw` of `mint` into USDC.
 * Read-only: nothing is signed or sent. Result is compared with the model estimate.
 */
export async function jupiterSellQuote(mint: string, amountRaw: string, modelUsd: number | null): Promise<JupiterCheck> {
  if (mint === USDC_MINT) {
    return { status: "not-applicable", receiveUsd: null, priceImpactPct: null, routeLabels: [], modelGapPct: null, message: "USDC is the quote currency." };
  }
  const c = getConfig();
  const qs = new URLSearchParams({ inputMint: mint, outputMint: USDC_MINT, amount: amountRaw, slippageBps: "50", swapMode: "ExactIn" });
  const url = `${c.jupiterQuoteUrl}?${qs}`;
  try {
    const r = await fetchJson<Quote>(url, { publicUrl: url, ttlMs: 60_000, ratePerMin: null, maxRetries: 2 });
    const receiveUsd = Number(r.body.outAmount) / 1e6; // USDC has 6 decimals; 1 USDC ~ $1
    const plan = r.body.routePlan ?? [];
    const labels = [...new Set(plan.map((p) => p.swapInfo.label))];
    // First hops: the venues that take the analysed token directly.
    const firstHops = plan
      .filter((p) => p.swapInfo.inputMint === mint)
      .map((p) => ({ ammKey: p.swapInfo.ammKey, label: p.swapInfo.label, percent: Number(p.percent) || 0 }));
    return {
      status: "ok",
      receiveUsd,
      priceImpactPct: Number(r.body.priceImpactPct),
      routeLabels: labels,
      firstHops,
      modelGapPct: modelUsd !== null && receiveUsd > 0 ? (modelUsd - receiveUsd) / receiveUsd : null,
      source: { provider: "jupiter", endpoint: "GET /swap/v1/quote (ExactIn -> USDC)", url, fetchedAt: r.fetchedAt, cached: r.cached },
    };
  } catch (e) {
    const msg = (e as Error).message;
    if (e instanceof HttpError && (e.status === 400 || e.status === 404) && /route|ROUTE|liquidity|TOKEN_NOT_TRADABLE/i.test(msg)) {
      return { status: "no-route", receiveUsd: 0, priceImpactPct: null, routeLabels: [], modelGapPct: null, message: "Jupiter found no route to USDC for this size." };
    }
    return { status: "unavailable", receiveUsd: null, priceImpactPct: null, routeLabels: [], modelGapPct: null, message: `Jupiter quote unavailable (${msg.slice(0, 120)})` };
  }
}
