# Haircut

**What a Solana wallet is really worth if it had to sell today.**

**Live:** https://haircut-zeta.vercel.app · **Demo video:** https://youtu.be/eNxR1LBxSGg

Paper value (price × balance) lies for long-tail tokens. A treasury holding $50k of a token whose pools hold $180k cannot sell it for $50k. Haircut reads a wallet's SOL, SPL and Token-2022 balances. It then pulls each token's pools, volume history, trades, holders and security data from the **CoinGecko API** (onchain endpoints) and answers one question:

> **toly.sol: $15.06M on paper → $151k conservative mark (−99.0%)**

`toly.sol` is a well-known public wallet: the owner of that Solana Name Service name, resolved on-chain (`scripts/resolve-sns.mjs`); the name is publicly associated with Solana co-founder Anatoly Yakovenko. Its balance is mostly tokens it received as unsolicited airdrops, and the pools of most of those tokens are far too shallow to absorb positions of that size.

Haircut then checks itself. Every model estimate sits next to a real, executable **Jupiter** quote for the same sale, and next to what recent sells in the same pool actually did to the price.

It is built for treasuries, funds and traders who hold long-tail Solana tokens. They need a number to mark a position at, to report to an LP, or to plan an exit from.

![Overview](docs/screenshots/1-overview.png)

<sub>On-chain data provided by [GeckoTerminal](https://www.geckoterminal.com?utm_source=haircut&utm_medium=referral). Powered by [CoinGecko API](https://www.coingecko.com/en/api/?utm_source=haircut&utm_medium=referral).</sub>

**When it was built:** during the Long Tail hackathon. The repository's first commit is dated 2026-12-11, and all code, data collection and measurements in this README are from that day.

---

## What it shows

For the whole portfolio, and for every token (the top 15 positions by paper value, configurable):

| Figure | Meaning |
| --- | --- |
| Paper value | balance × CoinGecko onchain price |
| Realizable (model) | USD received if the **whole position is sold now**, split optimally across the token's top pools |
| Jupiter quote | executable ExactIn quote to USDC for the same amount (read-only; nothing is signed) |
| **Conservative mark** | per token, the **lower** of the model and the Jupiter quote, labelled with which one was used |
| Haircut | 1 − realizable / paper, shown with a liquidity class: **Deep** (< 2%), **Thin** (2–15%), **Illiquid** (≥ 15%) |
| Days to exit | days needed to sell at no more than 10% of daily volume, at today's volume and at the 7- and 30-day averages |
| ≤1% / ≤5% impact | largest sale that moves the price by at most 1% / 5% (fees excluded) |
| Liquidity over time | 31 days of all-pool daily volume, plus holder count over 30 days |
| Top holders | the 20 largest holders with CoinGecko's labels (LP, exchange…); concentration excludes labelled holders |
| Risk flags | single-pool liquidity; young pool; freeze or mint authority; volume collapsing vs the 7-day average; concentrated holders; position large vs liquidity; honeypot; model-vs-quote gap |
| Model vs observed | for the largest recent sells in the deepest pool: observed price drop vs the model's prediction for the same size |

Every figure has a small ⓘ marker. Clicking it shows the provider, the **exact endpoint, request URL and fetch time** behind the figure. API keys never appear: they travel in headers and stay on the server. The report exports to **CSV** and **JSON**, with the same sources and the method.

Anything an endpoint did not return is shown as **"unavailable"**, never estimated.

| Token detail | Provenance popover |
| --- | --- |
| ![Token detail](docs/screenshots/2-token-detail.png) | ![Provenance](docs/screenshots/3-provenance.png) |

## Quick start

Requirements: Node.js 20+.

```bash
git clone <this repo> haircut && cd haircut
npm install
cp .env.example .env        # then put your CoinGecko key in .env
npm run dev                 # http://localhost:3000
```

Open http://localhost:3000. You can:

- click a demo wallet in the sidebar,
- paste any Solana address (Ctrl K focuses the field), or
- connect a wallet. This is read-only: only the public key is read.

Deep links work: `http://localhost:3000/?wallet=<address>`, and **Share** copies the current link.

Other commands:

- Production build: `npm run build && npm start`.
- Tests: `npm test`.
- Typecheck: `npm run typecheck`.

### Environment (`.env.example`)

| Variable | Default | Notes |
| --- | --- | --- |
| `COINGECKO_API_KEY` | – | Demo or paid key. Never sent to the browser. |
| `COINGECKO_PLAN` | `demo` if a key is set, else `public` | `demo` → `https://api.coingecko.com/api/v3` with `x-cg-demo-api-key`; `pro` → `https://pro-api.coingecko.com/api/v3` with `x-cg-pro-api-key`; `public` → GeckoTerminal's keyless public API (same data and format, slow) |
| `COINGECKO_RATE_PER_MIN` | plan default | Local pacing, following the providers' docs: Demo 100/min, GeckoTerminal public 10/min, paid plans unpaced. A 429 with `Retry-After` is always honoured. |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | Any mainnet RPC. Only the host is ever shown in the UI. |
| `JUPITER_QUOTE_URL` | `https://lite-api.jup.ag/swap/v1/quote` | Public quote endpoint, no key. |
| `MAX_TOKENS` | `15` | Positions analysed per wallet (largest first; positions under $1 are skipped). |

What each plan gives you:

- **No key:** the app still runs on GeckoTerminal's public API, but at 10 calls/min a 15-token wallet takes several minutes.
- **Free Demo key:** enough for the core analysis.
- **Paid key (Analyst or higher):** adds all-pool token OHLCV, top holders, the holder chart and 7-day trade history. Without it those sections say "needs a paid plan" instead of guessing. A 15-token wallet takes about 15–30 s.

### Deploying on Vercel

The live version runs at https://haircut-zeta.vercel.app as a standard Next.js project (`vercel.json` only pins the framework).

- **Environment variables:** set the ones above in the project settings. The live deployment has `COINGECKO_API_KEY` and `COINGECKO_PLAN` stored as sensitive production variables. `SOLANA_RPC_URL` is optional; the public RPC worked from Vercel in testing.
- **Function duration:** the routes declare `maxDuration = 60`. One token is one request (`/api/token`), so each request stays well under the limit. On the live site, a full 15-token analysis of the toly.sol wallet (1,115 balances) took about 13 s.
- **Caching:** responses are cached in memory per instance, with in-flight deduplication. The disk cache (`.cache/`) is turned off when `VERCEL` is set.
- **Key safety:** the key travels only in server-side request headers. A scan of the live JS bundles, the page and the API responses found neither the key nor the header name.

## How Coingecko API is used

CoinGecko data is the core of the product. Every number except the balances and the Jupiter check comes from CoinGecko's onchain endpoints for network `solana`.

- All calls are made server-side by Next.js route handlers (`lib/coingecko.ts`), cached and paced.
- The plan is detected from the environment.
- On a paid plan the Analyst endpoints are used. When the plan refuses one, the UI states it.

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Price, symbol, name, image, 24h volume of every token in the wallet (30 per call) → **paper value**, **days to exit** |
| `GET /onchain/networks/solana/tokens/{address}/pools` | The token's top 20 pools with `reserve_in_usd`, 24h volume, DEX and creation date → **realizable value** (the pool model), **≤1%/≤5% sizes**, single-pool / young-pool / position-vs-liquidity flags, and the pool list used to detect **unlisted routes** |
| `GET /onchain/networks/solana/tokens/{address}/info` | `mint_authority`, `freeze_authority`, `is_honeypot`, holder count and distribution → security flags |
| `GET /onchain/networks/solana/tokens/{address}/ohlcv/day` *(paid)* | 31 daily candles across **all pools** → **liquidity over time**, days to exit at the 7- and 30-day average volume |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` *(paid)* | Top 20 holders with labels → **holder concentration** that ignores LPs and exchanges |
| `GET /onchain/networks/solana/tokens/{address}/holders_chart` *(paid)* | Holder count over 30 days → trend under the volume chart |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day` | The deepest pool's daily candles → volume-collapse flag; used for the volume chart when the all-pool series is unavailable |
| `GET /onchain/networks/solana/pools/{pool}/trades` | The deepest pool's trades (24h, or 7 days on a paid plan) → **model-vs-observed calibration** |

**Call volume per wallet:** one call per 30 tokens for prices, plus four calls per analysed token on Demo, and up to about ten on a paid plan.

**Attribution** follows CoinGecko's [attribution guide](https://brand.coingecko.com/resources/attribution-guide), using its text form: "On-chain data provided by GeckoTerminal" and "Powered by CoinGecko API", both linked. It appears:

- under the positions table,
- in each token's detail panel,
- in every provenance popover,
- in the sidebar and on the Method page,
- in the exported JSON.

## How Solana is used

- **Balances** (`lib/solana.ts`): read-only JSON-RPC.
  - `getBalance` reads native SOL.
  - `getTokenAccountsByOwner` (jsonParsed) reads **both** the SPL Token program and **Token-2022**.
  - Amounts are aggregated per mint as exact integers.
- **Wallet connect** (`components/WalletConnect.tsx`): Solana wallet-adapter with Wallet Standard auto-detection (Phantom, Solflare, Backpack…). Only the public key is read; nothing is ever signed. Without an installed wallet the modal says so and nothing else happens.
- **Executable ground truth** (`lib/jupiter.ts`): Jupiter's quote API for selling the full raw balance of each token into USDC.
  - Quotes are fetched, never executed.
  - The route plan's first hops are compared with CoinGecko's pool list to detect liquidity CoinGecko does not list.
- **Names** (`scripts/resolve-sns.mjs`): the `toly.sol` demo wallet was resolved on-chain from the Solana Name Service. The name account is derived from the SNS program and read with `getAccountInfo`.

## Method

**Pool model.** Each pool is approximated as constant-product (x·y = k), with half of `reserve_in_usd` on each side. Selling `x` USD (at spot) into a pool with depth `R` per side and fee `f` returns `R·x(1−f) / (R + x(1−f))`.

**Splitting the sale (water-filling).** The position is split across all listed pools so the marginal dollar earns the same in every pool that receives flow. That is the optimal split for concave pool curves. It is implemented by bisection on the common marginal rate (`lib/model.ts`, `waterFill`).

**Impact sizes.** The ≤1% / ≤5% sizes are solved on the same model with fees removed. They equal the closed form `T·i/(1−i)`, where `T` is total depth; a unit test checks it.

**Days to exit** = position / (10% × daily volume across all pools), at today's 24h volume and at the 7- and 30-day averages of completed days.

**Calibration.**

- For each sell in the deepest pool's recent trades, observed slippage = (previous trade's price − this sell's execution price) / previous price.
- The model's prediction for that size is the single-pool cost.
- The 20 largest sells are plotted, and their medians are compared.
- The panel also reports the pool depth those sells imply, as a diagnostic.

**Ground truth and the conservative mark.** The Jupiter quote for the full balance is a price you could actually get right now.

- The conservative mark takes, per token, the lower of the model and the quote.
- When the two differ by more than 25%, a flag explains the gap.
- If Jupiter routes part of the sale through a pool that CoinGecko does not list for the token, the flag names the venue and the pool address and gives the share of the sale routed there. For example: "Quote uses unlisted pool: Jupiter routes 100% of the sale through Pump.fun Amm pool …".

## Does the model hold up?

These figures were measured on 2026-12-11 with `node scripts/verify.mjs` on the three demo wallets, using a paid CoinGecko plan.

| Wallet | Paper | Model | Conservative mark | Jupiter (same tokens) |
| --- | --- | --- | --- | --- |
| toly.sol (`86xC…2MMY`) | $15,064,549 | $225,950 (−98.5%) | $151,085 | $151,307 |
| Large illiquid positions (`EFAm…Bsie`) | $172,558 | $145,393 (−15.7%) | $142,553 | $144,875 |
| Mixed long tail (`HUg1…Xz3f`) | $35,797 | $33,780 (−5.6%) | $33,554 | $33,894 |

Across the 38 tokens with an executable quote, the median absolute model-vs-Jupiter gap per token is **1.6%**, and 31 of 38 are within 10%. Tokens Jupiter cannot route at all count as $0 in the Jupiter total.

The misses are informative and shown, not hidden:

- **Model too high.** Concentrated-liquidity pools can hold their reserves far from the current price. On toly.sol, the model values SPDR at $90.6k, while Jupiter quotes $21–29k. The flag says so, and the conservative mark uses the quote.
- **Model too low.** This happens when Jupiter reaches liquidity that CoinGecko does not list for the token. In an earlier run, the model said $10 and the quote said $621, because the route went through a Pump.fun AMM pool missing from the token's pool list. That case is now flagged as an unlisted route.

**A correction that did not help.** I tried calibrating each token's pool depth from its observed sells, then re-running the model. On the same snapshot of 36 tokens:

| Variant | Median abs. gap | Within 10% | Mean signed gap |
| --- | --- | --- | --- |
| Plain model (kept) | 1.2% | 30/36 | +2.4% |
| Depth scaled up or down by observed sells | 1.6% | 28/36 | +1.2% |
| Depth only scaled down | 1.2% | 29/36 | −1.5% |

Neither variant beat the plain model on accuracy, so I reverted the correction. Small recent sells say little about the depth a full liquidation reaches. The implied depth stays in the calibration panel as a diagnostic, and the Jupiter quote plus the conservative mark handle the downside.

Numbers move with the market; rerun the script to reproduce.

## Limitations

- **CLMM/DLMM pools are approximated.** Orca Whirlpool, Raydium CLMM and Meteora DLMM concentrate liquidity in ranges, so the 50/50 constant-product approximation can over- or understate depth. The Jupiter column and the conservative mark are there to catch it.
- **Fee tiers are assumed per DEX** (`lib/fees.ts`), because CoinGecko's pool endpoints do not return them. They are marked with * in the UI.
- **Only the top 20 pools per token** are used; liquidity beyond them is ignored, which is conservative. Migrated pump.fun bonding curves are dropped when a PumpSwap or Raydium pool exists.
- **No historical haircut.** CoinGecko does not publish historical pool reserves, so past haircuts are not recomputed. Past volume, and therefore past days to exit, are shown.
- **Prices:** sale proceeds are in USD at CoinGecko's quote-token prices. Jupiter proceeds are USDC counted at $1.
- **Not modelled:**
  - MEV and sandwiching,
  - Token-2022 transfer fees,
  - market makers' off-chain inventory,
  - CEX liquidity,
  - selling over time (beyond the days-to-exit figures),
  - liquidity changes between the quote and a real trade.
- **Calibration is noisy.** Aggregator routing splits trades, several trades share a block, and the quote asset's price moves. It is evidence, not a fit.
- **Holder data is a CoinGecko beta.** Labels are CoinGecko's, and unlabelled holders can still be programs.
- **Days to exit** assumes your selling does not change the volume.
- **Coverage:** positions under $1 and beyond the top 15 are listed but not analysed. Tokens without a CoinGecko price are counted as unpriced.
- **Wallet connect** has only been tested without a wallet extension: the modal opens and explains that a wallet is needed. It has not been tried with a real wallet.
- Not financial advice.

## Demo video and script

A 2-minute captioned recording (1920×1080) is produced by `scripts/demo-video.mjs`, then converted with `ffmpeg -i docs/demo/raw.webm -c:v libx264 -crf 23 -pix_fmt yuv420p docs/demo.mp4`. It is kept out of git. The GIFs below are cut from it.

| Analyse a wallet | Token detail | Provenance |
| --- | --- | --- |
| ![Analyse](docs/analyze.gif) | ![Detail](docs/token-detail.gif) | ![Provenance](docs/provenance.gif) |

The script, at about 2 minutes, runs as follows:

1. **The problem.** Long-tail tokens show a price, but a price is not what you would get if you sold.
2. **Paste a wallet.** Use `toly.sol`. Balances come from Solana RPC, and pools come from the CoinGecko API. Results stream in, token by token.
3. **One answer.** $15M on paper, a fraction of it realizable. The conservative mark is $151k. The hatched bar is value lost to slippage and fees.
4. **Token detail.** Open SPDR. Paper vs model vs executable quote. The model-gap flag explains why the conservative mark uses the quote.
5. **Proof.** Liquidity over time (all-pool volume, holders), the sale split across pools, and recent sells vs the model.
6. **Provenance.** Click ⓘ to see the provider, the exact endpoint and the fetch time.
7. **Export** to CSV or JSON.
8. **How Solana is used.** JSON-RPC balances (SPL and Token-2022) and read-only Jupiter quotes. Nothing is ever signed.

## Screenshots

| | |
| --- | --- |
| ![Overview](docs/screenshots/1-overview.png) | ![Detail](docs/screenshots/2-token-detail.png) |
| ![Provenance](docs/screenshots/3-provenance.png) | ![Mixed long tail](docs/screenshots/4-mixed-long-tail.png) |
| ![Calibration](docs/screenshots/5-calibration.png) | ![Method](docs/screenshots/6-method.png) |

## Project layout

```
app/                    Next.js App Router: page + API routes (portfolio, token, status)
components/App.tsx      shell: sidebar, top bar, KPIs, positions table
components/TokenPanel   right-hand detail panel
components/Charts       segmented volume bars, holder dot matrix, calibration plot, hatched haircut bar
components/SourceTag    provenance popover; Attribution: CoinGecko/GeckoTerminal attribution
lib/model.ts            all liquidation math (pure, unit tested)
lib/parse.ts            CoinGecko response parsers (pure, tested on real responses)
lib/coingecko.ts        CoinGecko client (plans, keys in headers, cache, pacing)
lib/solana.ts           read-only RPC balances (SPL + Token-2022)
lib/jupiter.ts          read-only quotes and route first hops
lib/analyze.ts          per-token pipeline
lib/export.ts           totals, CSV
tests/                  vitest: model, helpers, parsers on captured CoinGecko fixtures, config, export
scripts/verify.mjs      end-to-end check of model vs Jupiter against a running server
scripts/demo-video.mjs  captioned demo recording; scripts/screenshots.mjs: README screenshots
scripts/resolve-sns.mjs .sol name → owner, read-only
```

The demo wallets are public mainnet addresses, and their holdings change over time:

- **toly.sol** is a well-known public wallet: the owner of that Solana Name Service name, resolved on-chain. Its balance is mostly unsolicited airdropped tokens.
- **The other two** are arbitrary addresses found among recent large buyers in long-tail pools. They are not known entities.

## License

MIT
