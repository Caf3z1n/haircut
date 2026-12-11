import "server-only";
import { getConfig } from "./config";
import { fetchJson, HttpError } from "./http";
import { NETWORK, num, parseHoldersChart, parseInfo, parseOhlcv, parsePools, parseTopHolders, parseTrades, type TopHolder } from "./parse";
import type { PoolLiquidity, Source, TokenInfo } from "./types";
import type { RawTrade } from "./model";

// CoinGecko onchain (GeckoTerminal-backed) endpoints for network "solana".
// Paths follow https://docs.coingecko.com (Demo: api.coingecko.com + x-cg-demo-api-key,
// Pro: pro-api.coingecko.com + x-cg-pro-api-key). The keyless "public" fallback uses
// GeckoTerminal's public API, which serves the same data without the /onchain prefix.


const TTL = {
  tokens: 2 * 60_000,
  pools: 2 * 60_000,
  info: 60 * 60_000,
  ohlcv: 15 * 60_000,
  trades: 2 * 60_000,
};

interface Result<T> {
  data: T;
  source: Source;
}

async function cg<T>(pathTemplate: string, path: string, query: Record<string, string>, ttlMs: number): Promise<Result<T>> {
  const c = getConfig();
  const prefix = c.plan === "public" ? "" : "/onchain";
  const qs = new URLSearchParams(query).toString();
  const url = `${c.baseUrl}${prefix}${path}${qs ? `?${qs}` : ""}`;
  const headers: Record<string, string> = { accept: "application/json" };
  if (c.keyHeader && c.apiKey) headers[c.keyHeader] = c.apiKey;
  const r = await fetchJson<T>(url, {
    publicUrl: url, // the key travels in a header, never in the URL
    ttlMs,
    ratePerMin: c.ratePerMin,
    init: { headers },
  });
  return {
    data: r.body,
    source: {
      provider: "coingecko",
      endpoint: `GET ${prefix}${pathTemplate}`,
      url,
      fetchedAt: r.fetchedAt,
      cached: r.cached,
    },
  };
}


// ---------------------------------------------------------------------------

export interface TokenMarket {
  mint: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  imageUrl: string | null;
  priceUsd: number | null;
  volume24hUsd: number | null;
  totalReserveUsd: number | null;
}

interface JsonApiToken {
  id: string;
  attributes: Record<string, any>;
}

/** GET /onchain/networks/solana/tokens/multi/{addresses} - chunked by 30 addresses. */
export async function tokensMulti(mints: string[]): Promise<{ tokens: Map<string, TokenMarket>; sources: Source[] }> {
  const tokens = new Map<string, TokenMarket>();
  const sources: Source[] = [];
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const r = await cg<{ data: JsonApiToken[] }>(
      `/networks/${NETWORK}/tokens/multi/{addresses}`,
      `/networks/${NETWORK}/tokens/multi/${chunk.join(",")}`,
      {},
      TTL.tokens,
    );
    sources.push(r.source);
    for (const t of r.data.data ?? []) {
      const a = t.attributes;
      tokens.set(a.address, {
        mint: a.address,
        symbol: a.symbol ?? null,
        name: a.name ?? null,
        decimals: num(a.decimals),
        imageUrl: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
        priceUsd: num(a.price_usd),
        volume24hUsd: num(a.volume_usd?.h24),
        totalReserveUsd: num(a.total_reserve_in_usd),
      });
    }
  }
  return { tokens, sources };
}

/** GET /onchain/networks/solana/tokens/{address}/pools (top 20 pools, sorted by volume+liquidity). */
export async function tokenPools(mint: string): Promise<Result<PoolLiquidity[]>> {
  const r = await cg<unknown>(`/networks/${NETWORK}/tokens/{address}/pools`, `/networks/${NETWORK}/tokens/${mint}/pools`, { page: "1" }, TTL.pools);
  return { data: parsePools(r.data, mint), source: r.source };
}

/** GET /onchain/networks/solana/tokens/{address}/info */
export async function tokenInfo(mint: string): Promise<Result<TokenInfo>> {
  const r = await cg<unknown>(`/networks/${NETWORK}/tokens/{address}/info`, `/networks/${NETWORK}/tokens/${mint}/info`, {}, TTL.info);
  return { data: parseInfo(r.data), source: r.source };
}

/** GET /onchain/networks/solana/pools/{pool_address}/ohlcv/day - daily USD candles of `mint`, oldest first. */
export async function poolDailyOhlcv(pool: string, mint: string, limit = 31): Promise<Result<{ ts: number; close: number; volumeUsd: number }[]>> {
  const r = await cg<unknown>(
    `/networks/${NETWORK}/pools/{pool_address}/ohlcv/day`,
    `/networks/${NETWORK}/pools/${pool}/ohlcv/day`,
    { aggregate: "1", limit: String(limit), currency: "usd", token: mint },
    TTL.ohlcv,
  );
  return { data: parseOhlcv(r.data), source: r.source };
}

/**
 * GET /onchain/networks/solana/pools/{pool_address}/trades.
 * Basic/Demo: the last 300 trades within 24h. Paid plans (Analyst+): up to 3 pages of 300 over 7 days,
 * which gives the calibration more (and larger) sells. Falls back to the basic call if refused.
 */
export async function poolTrades(pool: string, mint: string): Promise<Result<RawTrade[]> & { period: "24h" | "7d" }> {
  const tpl = `/networks/${NETWORK}/pools/{pool_address}/trades`;
  const path = `/networks/${NETWORK}/pools/${pool}/trades`;
  if (getConfig().plan === "pro") {
    try {
      const all: RawTrade[] = [];
      let cursor: string | null = null;
      let first: Source | null = null;
      for (let page = 0; page < 3; page++) {
        const q: Record<string, string> = { token: mint, trading_period: "7d", per_page: "300" };
        if (cursor) q.cursor = cursor;
        const r = await cg<any>(tpl, path, q, TTL.trades);
        first ??= r.source;
        all.push(...parseTrades(r.data));
        cursor = r.data?.meta?.next_cursor ?? null;
        if (!cursor) break;
      }
      return { data: all, source: first!, period: "7d" };
    } catch (e) {
      if (!(e instanceof HttpError) || e.status >= 500 || e.status === 0) throw e;
    }
  }
  const r = await cg<unknown>(tpl, path, { token: mint }, TTL.trades);
  return { data: parseTrades(r.data), source: r.source, period: "24h" };
}

/** GET /onchain/networks/solana/tokens/{address}/ohlcv/day - all pools aggregated (Analyst+). */
export async function tokenDailyOhlcv(mint: string, limit = 31): Promise<Result<{ ts: number; close: number; volumeUsd: number }[]>> {
  const r = await cg<unknown>(
    `/networks/${NETWORK}/tokens/{token_address}/ohlcv/day`,
    `/networks/${NETWORK}/tokens/${mint}/ohlcv/day`,
    { aggregate: "1", limit: String(limit), currency: "usd" },
    TTL.ohlcv,
  );
  return { data: parseOhlcv(r.data), source: r.source };
}

/** GET /onchain/networks/solana/tokens/{address}/top_holders (Analyst+, beta). */
export async function topHolders(mint: string): Promise<Result<TopHolder[]>> {
  const r = await cg<unknown>(`/networks/${NETWORK}/tokens/{address}/top_holders`, `/networks/${NETWORK}/tokens/${mint}/top_holders`, { holders: "20" }, TTL.info);
  return { data: parseTopHolders(r.data), source: r.source };
}

/** GET /onchain/networks/solana/tokens/{token_address}/holders_chart (Analyst+, beta). */
export async function holdersChart(mint: string): Promise<Result<{ date: string; holders: number }[]>> {
  const r = await cg<unknown>(`/networks/${NETWORK}/tokens/{token_address}/holders_chart`, `/networks/${NETWORK}/tokens/${mint}/holders_chart`, { days: "30" }, TTL.info);
  return { data: parseHoldersChart(r.data), source: r.source };
}
