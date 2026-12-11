// Shared types between server routes, the model and the UI.

export type Provider = "coingecko" | "solana-rpc" | "jupiter";

/** Provenance of a figure: which request produced it and when. Never contains an API key. */
export interface Source {
  provider: Provider;
  /** Human readable endpoint, e.g. "GET /onchain/networks/solana/tokens/{address}/pools" */
  endpoint: string;
  /** Full request URL without credentials (or the RPC method for Solana). */
  url: string;
  /** ISO time the response was fetched from upstream (cache keeps the original time). */
  fetchedAt: string;
  /** True when served from Haircut's local cache. */
  cached?: boolean;
}

export interface Holding {
  mint: string;
  /** Raw integer amount as a string (exact). */
  amountRaw: string;
  decimals: number;
  amount: number;
  program: "native" | "spl-token" | "token-2022";
  symbol: string | null;
  name: string | null;
  imageUrl: string | null;
  priceUsd: number | null;
  paperUsd: number | null;
  volume24hUsd: number | null;
  totalReserveUsd: number | null;
  sources: { balance: Source; price?: Source };
}

export interface PortfolioResponse {
  wallet: string;
  plan: PlanInfo;
  holdings: Holding[];
  /** Token accounts with zero balance or no CoinGecko price. */
  unpricedCount: number;
  fetchedAt: string;
  errors: string[];
}

export interface PlanInfo {
  plan: "demo" | "pro" | "public";
  baseUrl: string;
  ratePerMin: number | null;
  hasKey: boolean;
}

export interface PoolLiquidity {
  address: string;
  name: string;
  dex: string;
  reserveUsd: number;
  volume24hUsd: number;
  /** Assumed fee rate (fraction). See lib/fees.ts. */
  feeRate: number;
  feeAssumed: boolean;
  createdAt: string | null;
  /** True when the analysed token is the pool's base token. */
  tokenIsBase: boolean;
}

export interface PoolAllocation {
  pool: PoolLiquidity;
  sellUsd: number;
  receiveUsd: number;
}

export interface SaleEstimate {
  sellUsd: number;
  receiveUsd: number;
  /** 1 - receive/sell; includes price impact and pool fees. */
  costPct: number;
  allocations: PoolAllocation[];
}

export interface CalibrationPoint {
  txHash: string;
  time: string;
  sizeUsd: number;
  /** Observed price drop of the trade vs the previous trade in the pool (fraction, positive = worse). */
  observedSlippage: number;
  /** Model slippage (incl. fee) for a single sale of the same size into this pool. */
  modelSlippage: number;
}

export interface Calibration {
  poolAddress: string;
  sellsConsidered: number;
  points: CalibrationPoint[];
  medianObserved: number | null;
  medianModel: number | null;
  /** median(observed) / median(model). >1 means the market moved more than the model predicts. */
  ratio: number | null;
  note: string;
}

export type FlagId =
  | "single-pool"
  | "young-pool"
  | "freeze-authority"
  | "mint-authority"
  | "volume-collapse"
  | "holder-concentration"
  | "position-vs-liquidity"
  | "no-pools"
  | "honeypot"
  | "model-gap";

export interface RiskFlag {
  id: FlagId;
  severity: "high" | "medium" | "low";
  label: string;
  detail: string;
}

export interface JupiterCheck {
  status: "ok" | "no-route" | "unavailable" | "not-applicable";
  receiveUsd: number | null;
  priceImpactPct: number | null;
  routeLabels: string[];
  /** (model - jupiter) / jupiter */
  modelGapPct: number | null;
  message?: string;
  source?: Source;
}

export interface TokenInfo {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isHoneypot: string | boolean | null;
  holdersCount: number | null;
  top10Pct: number | null;
  gtScore: number | null;
}

export interface TokenAnalysis {
  mint: string;
  symbol: string | null;
  amount: number;
  priceUsd: number | null;
  paperUsd: number | null;
  /** Model realizable value if sold now across the top pools. */
  realizableUsd: number | null;
  haircutPct: number | null;
  /** "never" when the token has no 24h volume. */
  daysToExit: number | "never" | null;
  maxSellAt1PctUsd: number | null;
  maxSellAt5PctUsd: number | null;
  volume24hUsd: number | null;
  totalReserveUsd: number | null;
  sale: SaleEstimate | null;
  pools: PoolLiquidity[];
  info: TokenInfo | null;
  volumeHistory: { date: string; volumeUsd: number }[] | null;
  calibration: Calibration | null;
  jupiter: JupiterCheck;
  flags: RiskFlag[];
  notes: string[];
  /** Keyed by figure name (price, pools, info, ohlcv, trades, jupiter). */
  sources: Record<string, Source>;
  unavailable: string[];
}
