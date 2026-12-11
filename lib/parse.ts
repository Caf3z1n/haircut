// Pure parsers for CoinGecko onchain (JSON:API) responses. Unit tested against real fixtures.
import { assumedFee } from "./fees";
import type { PoolLiquidity, TokenInfo } from "./types";
import type { RawTrade } from "./model";

export const NETWORK = "solana";

export const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function parsePools(json: any, mint: string): PoolLiquidity[] {
  return (json?.data ?? []).map((p: any) => {
    const a = p.attributes ?? {};
    const dex: string = p.relationships?.dex?.data?.id ?? "unknown";
    const baseId: string = p.relationships?.base_token?.data?.id ?? "";
    return {
      address: a.address,
      name: a.name,
      dex,
      reserveUsd: num(a.reserve_in_usd) ?? 0,
      volume24hUsd: num(a.volume_usd?.h24) ?? 0,
      feeRate: assumedFee(dex),
      feeAssumed: true,
      createdAt: a.pool_created_at ?? null,
      tokenIsBase: baseId === `${NETWORK}_${mint}`,
    };
  });
}

export function parseInfo(json: any): TokenInfo {
  const a = json?.data?.attributes ?? {};
  return {
    mintAuthority: a.mint_authority ?? null,
    freezeAuthority: a.freeze_authority ?? null,
    isHoneypot: a.is_honeypot ?? null,
    holdersCount: num(a.holders?.count),
    top10Pct: num(a.holders?.distribution_percentage?.top_10),
    gtScore: num(a.gt_score),
  };
}

export function parseOhlcv(json: any): { ts: number; close: number; volumeUsd: number }[] {
  const list: number[][] = json?.data?.attributes?.ohlcv_list ?? [];
  return list.map((c) => ({ ts: c[0], close: c[4], volumeUsd: c[5] })).sort((a, b) => a.ts - b.ts);
}

export function parseTrades(json: any): RawTrade[] {
  return (json?.data ?? []).map((t: any) => t.attributes as RawTrade);
}

/** Splits daily candles into completed UTC days and the current partial day. */
export function completedDays<T extends { ts: number }>(rows: T[], nowMs: number): T[] {
  const todayStart = Math.floor(nowMs / 86_400_000) * 86_400;
  return rows.filter((c) => c.ts < todayStart);
}

export interface TopHolder {
  rank: number;
  address: string;
  label: string | null;
  percentage: number;
  valueUsd: number | null;
}

export function parseTopHolders(json: any): TopHolder[] {
  const list: any[] = json?.data?.attributes?.holders ?? [];
  return list
    .map((h) => ({
      rank: Number(h.rank),
      address: String(h.address),
      label: h.label ?? null,
      percentage: num(h.percentage) ?? 0,
      valueUsd: num(h.value),
    }))
    .sort((a, b) => a.rank - b.rank);
}

export function parseHoldersChart(json: any): { date: string; holders: number }[] {
  const list: any[] = json?.data?.attributes?.token_holders_list ?? [];
  return list.map((r) => ({ date: String(r[0]).slice(0, 10), holders: Number(r[1]) })).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Share of supply held by the top 10 holders that CoinGecko does not label (labels mark
 * liquidity pools, exchanges and similar). Null if the list is empty.
 */
export function top10Unlabelled(holders: TopHolder[]): number | null {
  if (holders.length === 0) return null;
  return holders.filter((h) => !h.label).slice(0, 10).reduce((s, h) => s + h.percentage, 0);
}
