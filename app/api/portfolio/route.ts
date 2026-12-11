import { NextResponse } from "next/server";
import { getConfig, planInfo } from "@/lib/config";
import { tokensMulti } from "@/lib/coingecko";
import { rememberMarkets } from "@/lib/analyze";
import { isValidAddress, uiAmount, walletBalances } from "@/lib/solana";
import type { Holding, PortfolioResponse, Source } from "@/lib/types";
import type { TokenMarket } from "@/lib/coingecko";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet")?.trim() ?? "";
  if (!isValidAddress(wallet)) {
    return NextResponse.json({ error: "Not a valid Solana address." }, { status: 400 });
  }
  const cfg = getConfig();
  const errors: string[] = [];

  let balances;
  try {
    balances = await walletBalances(wallet);
  } catch (e) {
    return NextResponse.json({ error: `Could not read balances from Solana RPC: ${(e as Error).message}` }, { status: 502 });
  }

  let markets = new Map<string, TokenMarket>();
  let priceSource: Source[] | undefined;
  try {
    const r = await tokensMulti(balances.map((b) => b.mint));
    markets = r.tokens;
    priceSource = r.sources;
    if (r.sources.length) rememberMarkets(r.tokens, r.sources[0]);
  } catch (e) {
    errors.push(`CoinGecko prices unavailable: ${(e as Error).message.slice(0, 160)}`);
  }

  const holdings: Holding[] = balances.map((b, i) => {
    const m = markets.get(b.mint);
    const amount = uiAmount(b.amountRaw, b.decimals);
    const chunk = priceSource ? priceSource[Math.floor(i / 30)] : undefined;
    return {
      mint: b.mint,
      amountRaw: b.amountRaw.toString(),
      decimals: b.decimals,
      amount,
      program: b.program,
      symbol: b.program === "native" ? "SOL" : (m?.symbol ?? null),
      name: b.program === "native" ? "Solana (native)" : (m?.name ?? null),
      imageUrl: m?.imageUrl ?? null,
      priceUsd: m?.priceUsd ?? null,
      paperUsd: m?.priceUsd != null ? amount * m.priceUsd : null,
      volume24hUsd: m?.volume24hUsd ?? null,
      totalReserveUsd: m?.totalReserveUsd ?? null,
      sources: { balance: b.source, ...(m && chunk ? { price: chunk } : {}) },
    };
  });
  holdings.sort((a, b) => (b.paperUsd ?? -1) - (a.paperUsd ?? -1));
  const body: PortfolioResponse = {
    wallet,
    plan: planInfo(cfg),
    holdings,
    unpricedCount: holdings.filter((h) => h.priceUsd === null).length,
    fetchedAt: new Date().toISOString(),
    errors,
  };
  return NextResponse.json(body);
}
