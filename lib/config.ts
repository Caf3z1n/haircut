import "server-only";
import type { PlanInfo } from "./types";

export type Plan = "demo" | "pro" | "public";

export interface Config {
  plan: Plan;
  apiKey: string | null;
  baseUrl: string;
  keyHeader: string | null;
  /** Local pacing; null = no local pacing (still honours 429/Retry-After). */
  ratePerMin: number | null;
  solanaRpcUrl: string;
  jupiterQuoteUrl: string;
  maxTokens: number;
}

// Documented limits (checked 2026-12-11): CoinGecko Demo "100 calls/min"
// (docs.coingecko.com, common errors & rate limit); GeckoTerminal public API "10 calls/min"
// (apiguide.geckoterminal.com). Paid plans: limit depends on the plan, so no local pacing;
// a 429 with Retry-After is always honoured. Override with COINGECKO_RATE_PER_MIN.
const DEFAULT_RATE: Record<Plan, number | null> = { public: 10, demo: 100, pro: null };

export function getConfig(env: Record<string, string | undefined> = process.env): Config {
  const apiKey = env.COINGECKO_API_KEY?.trim() || null;
  const raw = env.COINGECKO_PLAN?.trim().toLowerCase();
  let plan: Plan = raw === "pro" || raw === "demo" || raw === "public" ? raw : apiKey ? "demo" : "public";
  if (plan !== "public" && !apiKey) plan = "public";

  const baseUrl =
    plan === "pro"
      ? "https://pro-api.coingecko.com/api/v3"
      : plan === "demo"
        ? "https://api.coingecko.com/api/v3"
        : "https://api.geckoterminal.com/api/v2";
  const keyHeader = plan === "pro" ? "x-cg-pro-api-key" : plan === "demo" ? "x-cg-demo-api-key" : null;

  const rateEnv = Number(env.COINGECKO_RATE_PER_MIN);
  const ratePerMin = env.COINGECKO_RATE_PER_MIN?.trim() && rateEnv > 0 ? rateEnv : DEFAULT_RATE[plan];

  const maxTokens = Number(env.MAX_TOKENS);
  return {
    plan,
    apiKey,
    baseUrl,
    keyHeader,
    ratePerMin,
    solanaRpcUrl: env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com",
    jupiterQuoteUrl: env.JUPITER_QUOTE_URL?.trim() || "https://lite-api.jup.ag/swap/v1/quote",
    maxTokens: maxTokens > 0 ? Math.min(50, Math.floor(maxTokens)) : 15,
  };
}

export function planInfo(c: Config): PlanInfo {
  return { plan: c.plan, baseUrl: c.baseUrl, ratePerMin: c.ratePerMin, hasKey: !!c.apiKey };
}
