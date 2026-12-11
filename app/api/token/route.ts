import { NextResponse } from "next/server";
import { analyzeToken } from "@/lib/analyze";
import { isValidAddress } from "@/lib/solana";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const mint = q.get("mint")?.trim() ?? "";
  const amount = q.get("amount")?.trim() ?? "";
  const decimals = Number(q.get("decimals"));
  if (!isValidAddress(mint) || !/^\d{1,30}$/.test(amount) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    return NextResponse.json({ error: "Expected mint, amount (raw integer) and decimals." }, { status: 400 });
  }
  try {
    return NextResponse.json(await analyzeToken(mint, amount, decimals));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
