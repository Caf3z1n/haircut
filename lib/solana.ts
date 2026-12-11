import "server-only";
import { PublicKey } from "@solana/web3.js";
import { getConfig } from "./config";
import { fetchJson } from "./http";
import type { Source } from "./types";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export function isValidAddress(s: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  try {
    new PublicKey(s);
    return true;
  } catch {
    return false;
  }
}

/** Redacts anything that looks like a key in an RPC URL before it is shown. */
export function publicRpcLabel(url: string): string {
  try {
    const u = new URL(url);
    const isPublic = u.host === "api.mainnet-beta.solana.com";
    return isPublic ? `${u.origin}` : `${u.protocol}//${u.host} (custom RPC)`;
  } catch {
    return "custom RPC";
  }
}

async function rpc<T>(method: string, params: unknown[], ttlMs: number): Promise<{ result: T; source: Source }> {
  const c = getConfig();
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const label = publicRpcLabel(c.solanaRpcUrl);
  const r = await fetchJson<{ result?: T; error?: { message: string } }>(c.solanaRpcUrl, {
    publicUrl: `${label}#${method}`,
    cacheKeyExtra: body,
    ttlMs,
    ratePerMin: null,
    init: { method: "POST", headers: { "content-type": "application/json" }, body },
  });
  if (r.body.error) throw new Error(`RPC ${method}: ${r.body.error.message}`);
  return {
    result: r.body.result as T,
    source: { provider: "solana-rpc", endpoint: `JSON-RPC ${method}`, url: label, fetchedAt: r.fetchedAt, cached: r.cached },
  };
}

export interface RawBalance {
  mint: string;
  amountRaw: bigint;
  decimals: number;
  program: "native" | "spl-token" | "token-2022";
  source: Source;
}

interface ParsedAccount {
  account: {
    data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } };
  };
}

/** SOL + all SPL Token and Token-2022 balances of `owner`, aggregated per mint. Read-only. */
export async function walletBalances(owner: string): Promise<RawBalance[]> {
  const ttl = 30_000;
  const [sol, spl, t22] = await Promise.all([
    rpc<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }], ttl),
    rpc<{ value: ParsedAccount[] }>(
      "getTokenAccountsByOwner",
      [owner, { programId: TOKEN_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }],
      ttl,
    ),
    rpc<{ value: ParsedAccount[] }>(
      "getTokenAccountsByOwner",
      [owner, { programId: TOKEN_2022_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }],
      ttl,
    ),
  ]);
  const out = new Map<string, RawBalance>();
  const add = (b: RawBalance) => {
    const prev = out.get(b.mint);
    if (prev) prev.amountRaw += b.amountRaw;
    else out.set(b.mint, b);
  };
  add({ mint: WSOL_MINT, amountRaw: BigInt(sol.result.value), decimals: 9, program: "native", source: sol.source });
  for (const [list, program] of [
    [spl, "spl-token"],
    [t22, "token-2022"],
  ] as const) {
    for (const a of list.result.value) {
      const info = a.account.data.parsed.info;
      const raw = BigInt(info.tokenAmount.amount);
      if (raw === BigInt(0)) continue;
      add({ mint: info.mint, amountRaw: raw, decimals: info.tokenAmount.decimals, program, source: list.source });
    }
  }
  return [...out.values()].filter((b) => b.amountRaw > BigInt(0));
}

export function uiAmount(raw: bigint, decimals: number): number {
  const s = raw.toString().padStart(decimals + 1, "0");
  const int = s.slice(0, s.length - decimals);
  const frac = decimals ? s.slice(s.length - decimals) : "";
  return Number(frac ? `${int}.${frac}` : int);
}
