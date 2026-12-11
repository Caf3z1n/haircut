// CoinGecko's pool endpoints do not return the pool fee tier, so Haircut assumes one per DEX.
// These are typical/default tiers, not per-pool values; CLMM and DLMM pools have many tiers
// and dynamic fees. Every pool using these numbers is marked `feeAssumed` in the UI.
const DEX_FEES: Record<string, number> = {
  raydium: 0.0025, // Raydium AMM v4 standard fee
  pumpswap: 0.0025,
  "raydium-clmm": 0.0025,
  "raydium-cp": 0.0025,
  orca: 0.003,
  meteora: 0.003,
};

export const DEFAULT_FEE = 0.003;

export function assumedFee(dexId: string): number {
  return DEX_FEES[dexId] ?? DEFAULT_FEE;
}
