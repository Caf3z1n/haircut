import { NextResponse } from "next/server";
import { getConfig, planInfo } from "@/lib/config";

export const dynamic = "force-dynamic";

export function GET() {
  const c = getConfig();
  return NextResponse.json({ ...planInfo(c), maxTokens: c.maxTokens });
}
