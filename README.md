# Haircut

**What a Solana wallet is really worth if it had to sell today.**

Paper value (price × balance) lies for long-tail tokens. A treasury holding $50k of a token whose pools hold $180k cannot sell it for $50k. Haircut reads a wallet's SOL, SPL and Token-2022 balances, pulls each token's pools, volumes, trades and security data from the **CoinGecko onchain API**, and answers one question at the top of the page:

> **Paper $174,930 → Realizable $146,570 (haircut 16.2%)**

Then it checks itself: every model estimate sits next to a real, executable **Jupiter** quote for the same sale, and next to what recent trades in the same pool actually did to the price.

Built for treasuries, funds and traders who hold long-tail Solana tokens and need a number they can mark a position at, report to an LP, or decide an exit plan from.

![Overview](docs/screenshots/1-overview.png)

*Data by [CoinGecko API](https://www.coingecko.com/en/api?utm_source=haircut&utm_medium=referral). On-chain data provided by [GeckoTerminal](https://www.geckoterminal.com?utm_source=haircut&utm_medium=referral).*

---

## What it shows

For every token (top 15 positions by paper value, configurable) and for the whole portfolio:

| Figure | Meaning |
| --- | --- |
| Paper value | balance × CoinGecko onchain price |
| Realizable (model) | USD received if the **whole position is sold now**, split optimally across the token's top pools |
| Jupiter quote | executable ExactIn quote to USDC for the same amount (read-only, nothing is signed) |
| Haircut | 1 − realizable / paper |
| Days to exit | days needed if you sell at most 10% of the token's 24h volume per day |
| ≤1% / ≤5% impact | largest sale that moves the price by at most 1% / 5% (fees excluded) |
| Risk flags | single-pool liquidity, young pool, freeze / mint authority, volume collapsing vs the 7-day average, concentrated holders, position large vs liquidity, honeypot, model-vs-quote gap |
| Model vs observed | for the largest recent sells in the deepest pool: observed price drop vs the model's prediction for the same size |

Every figure has a small ⓘ marker: click it to see the **exact endpoint, request URL and fetch time** behind it (API keys never appear; they travel in headers and stay on the server). The report exports to **CSV** and **JSON** with the same provenance.

Anything an endpoint did not return is shown as **"unavailable"**, never estimated.

![Token detail](docs/screenshots/2-token-detail.png)

## Quick start

Requirements: Node.js 20+.

```bash
git clone <this repo> haircut && cd haircut
npm install
cp .env.example .env        # then put your CoinGecko key in .env
npm run dev                 # http://localhost:3000
```

Open http://localhost:3000, click one of the three demo wallets or paste any Solana address, or connect a wallet (read-only: Haircut only reads the public key). Deep links work: `http://localhost:3000/?wallet=<address>`.

Production build: `npm run build && npm start`. Tests: `npm test`. Typecheck: `npm run typecheck`.

### Environment (`.env.example`)

| Variable | Default | Notes |
| --- | --- | --- |
| `COINGECKO_API_KEY` | – | Demo or paid key. Never sent to the browser. |
| `COINGECKO_PLAN` | `demo` if a key is set, else `public` | `demo` → `https://api.coingecko.com/api/v3` + `x-cg-demo-api-key`; `pro` → `https://pro-api.coingecko.com/api/v3` + `x-cg-pro-api-key`; `public` → GeckoTerminal's keyless public API (same data and format, slow) |
| `COINGECKO_RATE_PER_MIN` | plan default | Local pacing. Defaults follow the providers' docs: Demo 100/min, GeckoTerminal public 10/min, paid plans unpaced. A 429 with `Retry-After` is always honoured. |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | Any mainnet RPC. Only the host is ever shown in the UI. |
| `JUPITER_QUOTE_URL` | `https://lite-api.jup.ag/swap/v1/quote` | Public quote endpoint, no key. |
| `MAX_TOKENS` | `15` | Positions analysed per wallet (largest first; positions under $1 are skipped). |

A free CoinGecko Demo key is enough. Without any key the app still runs on GeckoTerminal's public API, but at 10 calls/min a 15-token wallet takes several minutes. With a paid key it is fast (a 15-token wallet in ~15–30 s).

## How Coingecko API is used

CoinGecko data is the core of the product: every number except the balance and the Jupiter check comes from CoinGecko's onchain (GeckoTerminal-backed) endpoints for network `solana`. All calls are made server-side by Next.js route handlers (`lib/coingecko.ts`), cached (memory + `.cache/` on disk in development) and paced.

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Price, symbol, name, image, 24h volume of every token in the wallet (30 per call) → **paper value**, **days to exit** |
| `GET /onchain/networks/solana/tokens/{address}/pools` | The token's top 20 pools with `reserve_in_usd`, 24h volume, DEX and creation date → **realizable value** (the pool model), **≤1%/≤5% sizes**, single-pool / young-pool / position-vs-liquidity flags |
| `GET /onchain/networks/solana/tokens/{address}/info` | `mint_authority`, `freeze_authority`, `is_honeypot`, holders count and top-10 share → security flags |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day` | 31 daily candles (USD, quoted in the analysed token) of the deepest pool → **volume chart** and the volume-collapse flag (24h vs 7-day average of completed days) |
| `GET /onchain/networks/solana/pools/{pool}/trades` | The deepest pool's last 300 trades → **model-vs-observed calibration** |

Per wallet: 1 call per 30 tokens for prices, plus 4 calls per analysed token. Attribution ("Data by CoinGecko API", "On-chain data provided by GeckoTerminal") is shown under the table, in each token's detail, in every provenance popover, in the footer and in the exported files, following CoinGecko's attribution guide.

## How Solana is used

- **Balances** (`lib/solana.ts`): read-only JSON-RPC `getBalance` for native SOL and `getTokenAccountsByOwner` (jsonParsed) for **both** the SPL Token program and **Token-2022**, aggregated per mint with exact integer amounts.
- **Wallet connect** (`components/WalletConnect.tsx`): Solana wallet-adapter with Wallet Standard auto-detection (Phantom, Solflare, Backpack…). Only the public key is read; nothing is ever signed.
- **Executable ground truth** (`lib/jupiter.ts`): Jupiter's quote API for selling the full raw balance of each token into USDC. Quotes are fetched, never executed.

## Method

**Pool model.** Each pool is approximated as constant-product (x·y = k) with half of `reserve_in_usd` on each side. Selling `x` USD (at spot) into a pool with depth `R` per side and fee `f` returns `R·x(1−f) / (R + x(1−f))`.

**Splitting the sale (water-filling).** The position is split across all listed pools so the marginal dollar earns the same in every pool that receives flow, which is the optimal split for concave pool curves. Implemented by bisection on the common marginal rate (`lib/model.ts`, `waterFill`).

**Impact sizes.** The ≤1% / ≤5% sizes are solved numerically on the same model with fees removed (for zero-fee pools this equals the closed form `T·i/(1−i)`, `T` = total depth; a unit test checks it).

**Days to exit** = position / (10% × 24h volume across all pools).

**Calibration.** For each sell in the deepest pool's last 300 trades, observed slippage = (previous trade's price − this sell's execution price) / previous price. The model's prediction for that size is the single-pool cost. The 20 largest sells are plotted and their medians compared.

**Ground truth.** The Jupiter quote for the full balance is the price you could actually get right now. The UI shows the gap and raises a "model below/above quote" flag when they differ by more than 25%.

## Does the model hold up?

Measured on 2026-12-11 with `node scripts/verify.mjs` on the three demo wallets (36 tokens with a Jupiter quote):

| Wallet | Paper | Model | Jupiter (same tokens) |
| --- | --- | --- | --- |
| Large illiquid bags (`EFAm…Bsie`) | $174,930 | $146,571 (−16.2%) | $144,666 |
| Mixed long tail (`HUg1…3f`) | $35,736 | $33,715 (−5.7%) | $33,419 |
| Concentrated microcaps (`GV6y…AjRF`) | $19,446 | $16,690 (−14.2%) | $14,768 |

Median absolute model-vs-Jupiter gap per token: **1.1%**; 30 of 36 within 10%. The misses are informative and shown, not hidden:

- **Model too low** when Jupiter reaches liquidity CoinGecko does not list for the token (e.g. a PumpSwap pool missing from the token's pool list: model $10 vs quote $621).
- **Model too high** when concentrated-liquidity pools hold reserves far from the current price (e.g. a $49.8k position: model $32.2k vs quote $28.5k). The calibration panel shows the other side of the same effect: small sells move these pools *less* than the 50/50 approximation predicts.

Numbers move with the market; rerun the script to reproduce.

## Limitations

- **CLMM/DLMM pools are approximated.** Orca Whirlpool, Raydium CLMM and Meteora DLMM concentrate liquidity in ranges; the 50/50 constant-product approximation can over- or understate depth. The Jupiter column is there to catch it.
- **Fee tiers are assumed per DEX** (`lib/fees.ts`), because CoinGecko's pool endpoints do not return them. Marked with * in the UI.
- **Only the top 20 pools per token** (first page of `/tokens/{address}/pools`) are used; liquidity beyond that is ignored (conservative). Migrated pump.fun bonding curves are dropped when a PumpSwap/Raydium pool exists.
- **Sale proceeds are in USD at CoinGecko's quote-token prices**; Jupiter proceeds are USDC counted at $1.
- **Not modelled:** MEV/sandwiching, Token-2022 transfer fees, market makers' off-chain inventory, CEX liquidity, selling over time (other than the days-to-exit figure), and liquidity changes between the moment of the quote and a real trade.
- **Calibration is noisy:** aggregator routing splits trades, several trades share a block, and the quote asset's price moves. It is evidence, not a fit.
- **Holder data is CoinGecko beta** and top holders can be pools or exchanges.
- **Days to exit** assumes your selling does not change the volume.
- Positions under $1 and beyond the top 15 are listed but not analysed; tokens without a CoinGecko price are listed as unpriced.
- Not financial advice.

## 3-minute demo script

1. **(0:00) The problem.** "This wallet shows $175k on any portfolio tracker. Could it actually sell for that today?" Paste the address or click *Large illiquid bags*.
2. **(0:20) The answer.** Point at the top line: *Paper $175k → Realizable $147k, haircut 16%*. Then the line under it: Jupiter's executable quotes for the same positions return $145k. "The model, built only from CoinGecko pool data, lands within ~1% of what you can really execute."
3. **(0:50) Where the haircut comes from.** Scroll the table: HYPE loses 2%, PURR loses 35% and needs 21 days to exit at 10% of daily volume; flags show single-pool liquidity, young pools, position larger than 10% of all reserves.
4. **(1:30) Inside one token.** Click PURR: the sale split across 20 pools, max size at 1% impact ($930!), volume history, security info, and the calibration chart of recent sells vs the model. Read the honest gap: the model says $32k, Jupiter says $28.5k, and explain why (concentrated liquidity).
5. **(2:20) Trust.** Click an ⓘ marker: exact CoinGecko endpoint and fetch time. Export the CSV. Mention read-only wallet connect.
6. **(2:45) Close.** "Haircut: the number you can mark a long-tail position at."

## Screenshots

| | |
| --- | --- |
| ![Overview](docs/screenshots/1-overview.png) | ![Detail](docs/screenshots/2-token-detail.png) |
| ![Provenance](docs/screenshots/3-provenance.png) | ![Microcaps](docs/screenshots/4-microcaps.png) |

## Project layout

```
app/                    Next.js App Router: page + API routes (portfolio, token, status)
components/             App (page), TokenDetail, SourceTag (provenance popover), WalletConnect
lib/model.ts            all liquidation math (pure, unit tested)
lib/parse.ts            CoinGecko response parsers (pure, tested on real responses)
lib/coingecko.ts        CoinGecko client (plans, keys in headers, cache, pacing)
lib/solana.ts           read-only RPC balances (SPL + Token-2022)
lib/jupiter.ts          read-only quotes
lib/analyze.ts          per-token pipeline
lib/export.ts           totals, CSV
tests/                  vitest: model, parsers on captured CoinGecko fixtures, config, export
scripts/verify.mjs      end-to-end check of model vs Jupiter against a running server
```

The demo wallets are arbitrary public mainnet addresses found among recent large buyers in long-tail pools; they are not known entities and their holdings change.

## License

MIT
