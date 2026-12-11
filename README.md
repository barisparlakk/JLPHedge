# JLPHedge

**Size the short hedge for a Jupiter JLP position from what the pool really holds, and see what the hedged position earns, where to short, and what can still go wrong.**

JLP is the liquidity token behind Jupiter Perps. Holding it earns trading fees, but it also leaves you long SOL, ETH and BTC, and the amount is not the pool weight you see on the website. Traders' open positions lock part of those tokens and add short exposure, so a hedge sized from the weights is too big. JLPHedge decodes the pool's accounts on Solana, works out the real exposure per JLP, and turns it into three short orders.

**Live: [jlphedge.vercel.app](https://jlphedge.vercel.app)**

It places no trades and holds no funds. Built from scratch during the hackathon: the first commit is from 10 Dec 2026.

## Screenshots

![The desk: the trade in one sentence, the hedge book, what it earned, and the order form](docs/screenshots/desk.png)

![Where to short: funding, basis and open interest per venue](docs/screenshots/venues.png)

![Past returns: JLP split into prices, fees and traders](docs/screenshots/returns.png)

<img src="docs/screenshots/mobile.png" alt="The desk on a phone" width="300">

## What it does

- **Real exposure.** Decodes the Jupiter Perps Pool and Custody accounts on mainnet and computes net delta per asset: tokens owned, minus tokens locked for traders, plus the pool's side of open shorts.
- **The hedge book.** What JLP leaves you long on one side, the short that offsets it on the other. Short sizes for SOL, ETH and BTC for any JLP amount, hedge ratio and leverage, next to what a pool-weight hedge would have told you to do.
- **Where to short.** Funding, basis and open interest across perp venues, with the net yield of the whole position if you used each one.
- **Net yield, line by line.** Fees, funding, trading cost and the margin you lock up, with past-year Hyperliquid funding shown beside today's rate. The current rate sits beside a replay of the same hedge over the past year using real daily funding and no look-ahead, so a good month doesn't pass for a forecast.
- **Where JLP's return came from.** Daily returns split into the SOL/ETH/BTC basket, fees, and the rest (mostly traders winning or losing against the pool).
- **Rebalance bands.** What 2%, 5%, 10% and "never" would have returned and cost using real daily Hyperliquid funding and rolling betas known the day before, and how far each drifted.
- **If prices move.** What is left over after a ±5% to ±30% shock, for this hedge and for a pool-weight hedge.
- **Getting out.** How your position compares with the depth and daily volume of JLP's DEX pools, and the DEX price against NAV.
- **Signed policy.** Sign the hedge plan with your wallet for free, and optionally write its hash to Solana devnet as a memo.

Any number with a dashed underline opens its formula and its sources.

## How Coingecko API is used

Coingecko data drives the yield, the venue choice and the history. All calls go through server routes, so the key never reaches the browser.

| Endpoint | What it drives |
|---|---|
| `/derivatives` | Funding rate, basis, spread and open interest per venue for SOL, ETH and BTC perps. This picks the venue on the ticket and feeds the net yield. |
| `/derivatives/underlyings` | Open interest across all venues per asset, and its 24-hour change |
| `/coins/{id}/market_chart/range` | Daily JLP, SOL, ETH and BTC prices and JLP market cap since 2024. Drives the return breakdown, the fee APR (each day's fees over that day's pool size), the measured betas and the one-year replay. |
| `/simple/price` | Spot prices used to value the decoded custodies |
| `/onchain/simple/networks/solana/token_price/{address}` | JLP's DEX price, compared with the pool's own NAV |
| `/onchain/networks/solana/tokens/{address}/pools` and `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | Whether DEX liquidity can absorb your exit: JLP pools, their depth and volume, and a week of hourly prices against NAV |
| `/onchain/networks/solana/tokens/{address}/top_holders` | Real JLP holders you can load with one click |

Coingecko's funding rate is per venue interval and the interval is not in the response, so JLPHedge keeps a table of known intervals and marks the rest as assumed. Assumed venues are listed but never picked as best. Only dollar-settled contracts are used: a coin-margined short is backed by the coin itself, which would add back the exposure being hedged. Net yield, betas, the return split and the replay are our own calculations, not Coingecko fields. Powered by [CoinGecko API](https://www.coingecko.com/en/api).

## How Solana is used

- **Mainnet reads.** One RPC snapshot fetches the Jupiter Perps Pool, its six custodies, their SPL vaults and the JLP mint supply. A small Borsh decoder (`src/lib/jupiter`) reads them directly, with no SDK. The recomputed pool value is checked against the onchain value, and custody balances against the vaults, in the Checks tab.
- **Wallet.** Connects any Wallet Standard wallet and reads its JLP balance.
- **`signMessage`.** Signs the hedge policy. The server verifies the ed25519 signature.
- **Devnet memo.** Writes `jlphedge:v1:<policy hash>` with the Memo program, so the plan has a timestamp nobody can edit later. It uses free devnet SOL.

Nothing here needs mainnet SOL.

## Are the numbers right?

Snapshot of 10 Dec 2026, slot 479,722,574:

| Check | JLPHedge | Independent | Difference |
|---|---|---|---|
| Pool value vs the value stored onchain | $591,343,479 | $591,540,674 | −0.03% |
| Pool value vs Jupiter's API | $591,343,479 | $591,717,924 | −0.06% |
| JLP NAV vs Jupiter's API | $3.3217 | $3.3238 | −0.06% |
| Total exposure per $1 of JLP: onchain vs measured from a year of prices | 0.646 | 0.639 ± 0.005 | agree |
| Fee APR, last 7 days vs Jupiter's published weekly APR | 30.2% | 32.1% | −1.9 pts |

## Limits

- The hedge offsets SOL, ETH and BTC price moves. It does not cover traders winning against the pool, stablecoin depegs, exchange risk, or liquidation of your shorts.
- Funding changes every few hours. The current-rate yield assumes today's funding and the chosen fee period continue.
- Historic onchain deltas are not available, so the one-year replay and band backtest size each day's hedge from rolling 90-day betas fitted only on prices known the day before, using Hyperliquid's historical funding (other venues can differ).
- Not financial advice.

## Run it

Needs Node 20 or newer.

```bash
git clone https://github.com/barisparlakk/JLPHedge.git
cd JLPHedge
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

To try it without any key, set `FIXTURE_MODE=1` in `.env.local`. The app then serves real responses captured on 10 Dec 2026 and labels itself as a snapshot.

| Variable | Needed | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | for live data | Coingecko API key, Analyst plan. Server only. |
| `SOLANA_MAINNET_RPC_URL` | no | Defaults to the public mainnet RPC |
| `SOLANA_DEVNET_RPC_URL` | no | Defaults to the public devnet RPC |
| `FIXTURE_MODE` | no | `1` serves the captured snapshot |

```bash
npm test            # decoder, hedge maths, routes and UI
npm run typecheck
npm run build
```

## Layout

```
src/lib/jupiter         Pool and Custody decoder, pool value and NAV
src/lib/hedge           hedge sizing, funding, yield, return split, bands, shocks
src/lib/desk            builds everything the page shows, with formulas and sources
src/lib/server          Coingecko, Solana RPC, Jupiter and DeFiLlama clients
src/lib/solana-client   wallet, signed policy, devnet memo
src/app/api             server routes
fixtures                real captured responses used by tests and snapshot mode
```

Other data: LP fee revenue from [DeFiLlama](https://defillama.com), daily perpetual funding history from [Hyperliquid](https://hyperliquid.xyz), pool cross-check from Jupiter's public API.
