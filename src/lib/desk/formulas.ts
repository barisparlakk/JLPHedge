/**
 * Plain-text formula registry for the desk model. Every `formulaId` a `Figure` can carry has an entry here.
 * Expressions use the same symbols as `src/lib/hedge`; explanations are at most two sentences.
 */

export interface FormulaEntry {
  title: string;
  expression: string;
  explanation: string;
}

/** Jupiter routes 75% of perps fees to JLP holders; DeFiLlama's supply-side series is 0.7496-0.7500 of total fees. */
export const LP_FEE_SHARE = 0.75;

/** Annual rebalance turnover assumed when no backtest is available (× short notional, on top of open and close). */
export const DEFAULT_TURNOVER_PER_YEAR = 2;

export const FORMULAS: Readonly<Record<string, FormulaEntry>> = {
  aum_recompute: {
    title: "Pool AUM, recomputed",
    expression: "AUM = Σ custodyAum_i(price_i)",
    explanation:
      "We rebuild Jupiter's AUM from every custody account with the onchain formula, using CoinGecko prices. It should land within a fraction of a percent of the value the pool stores.",
  },
  aum_check: {
    title: "Recomputed vs onchain AUM",
    expression: "check% = (recomputedAUM − onchainAUM) / onchainAUM × 100",
    explanation:
      "The onchain AUM is only refreshed when someone trades, so it lags the live prices we use. A small gap is expected.",
  },
  aum_vs_jupiter: {
    title: "Recomputed vs Jupiter API AUM",
    expression: "diff% = (recomputedAUM − jupiterAUM) / jupiterAUM × 100",
    explanation:
      "An independent cross-check against Jupiter's own jlp-info endpoint. Different price timestamps explain a small gap.",
  },
  nav: {
    title: "JLP NAV",
    expression: "NAV = recomputedAUM / JLPsupply",
    explanation:
      "The fair value of one JLP token, computed with integer math to match the program.",
  },
  dex_premium: {
    title: "DEX premium to NAV",
    expression: "premium% = (dexPrice − NAV) / NAV × 100",
    explanation:
      "Positive means the token trades above what the pool owns per token. Mints and burns keep this small.",
  },
  fee_apr_trailing: {
    title: "Trailing fee APR",
    expression:
      "APR = (Σ_t LPrevenue_t / JLPmarketCap_{t−1}) / N × 365 × 100",
    explanation:
      "Each day's LP revenue is divided by that day's opening JLP market cap because the pool changes size over time. The daily fee yields are averaged over the last N days (7, 30 or 365) and annualised without compounding.",
  },
  lp_revenue_share: {
    title: "LP revenue from total fees",
    expression: "LPrevenue_t = 0.75 × totalFees_t",
    explanation:
      "Used only when the history route supplies total fees instead of the LP series. Jupiter pays 75% of fees to JLP; DeFiLlama's series matches it to within 0.05%.",
  },
  stable_peg: {
    title: "Stablecoin price assumption",
    expression: "price = 1.00 USD",
    explanation:
      "This custody has no CoinGecko quote in the feed, so its price is fixed at one dollar.",
  },
  weight: {
    title: "Custody weight",
    expression: "weight_i = custodyAum_i / recomputedAUM",
    explanation:
      "Share of pool value held in this asset. It differs from the delta share because traders' open positions change the real exposure.",
  },
  net_delta: {
    title: "Net delta",
    expression:
      "netDelta_i = (owned_i + debt_i − locked_i) + shortOI_i / shortAvgPrice_i",
    explanation:
      "Tokens of price exposure the pool really has: what it owns after traders' longs are carved out, plus the tokens it is effectively long against traders' shorts.",
  },
  delta_share: {
    title: "Delta share",
    expression: "deltaShare_i = netDelta_i × price_i / recomputedAUM",
    explanation:
      "Dollar delta as a fraction of the pool. The crypto delta shares add up to the pool's total directional exposure.",
  },
  utilization: {
    title: "Utilization",
    expression: "utilization_i = locked_i / owned_i",
    explanation:
      "How much of the custody is lent to open positions. Borrow fees scale with it.",
  },
  borrow_apr: {
    title: "Borrow APR",
    expression: "borrowAPR_i = hourlyBorrowRate_i × 24 × 365",
    explanation:
      "The yearly rate traders pay on this custody at the current utilization, from the pool's borrow curve.",
  },
  vault_check: {
    title: "Vault balance check",
    expression: "diff% = (vault_i − (assetsOwned_i − staked_i)) / vault_i × 100",
    explanation:
      "Compares the custody's SPL vault with what the accounting says should be there. The AUM formula uses the accounting figure, so a gap does not change AUM.",
  },
  position_value: {
    title: "Position value",
    expression: "position = yourJLP × NAV",
    explanation: "Your JLP amount priced at the recomputed NAV.",
  },
  pool_share: {
    title: "Share of pool",
    expression: "share = yourJLP / JLPsupply",
    explanation: "Your pro-rata claim on every custody and on the pool's delta.",
  },
  exposure: {
    title: "Exposure by asset",
    expression: "exposure_i = netDelta_i × price_i × (yourJLP / JLPsupply)",
    explanation:
      "The dollars of SOL, ETH or BTC price risk inside your JLP. Stablecoins and fixed claims make up the rest of the position.",
  },
  hedge_size: {
    title: "Hedge size",
    expression: "short_i = netDelta_i × (yourJLP / JLPsupply) × hedgeRatio",
    explanation:
      "Tokens to short so the perp offsets your share of the pool's delta. At a hedge ratio of 1 the net exposure is zero.",
  },
  naive_hedge: {
    title: "Naive weight hedge",
    expression: "naiveShort_i = weight_i × position × hedgeRatio",
    explanation:
      "What you would short if you sized by pool weights alone. We show it to make the gap to the delta-based size visible.",
  },
  margin: {
    title: "Perp margin",
    expression: "margin_i = shortNotional_i / leverage",
    explanation:
      "Collateral you post on the venue for this short. It is extra capital on top of the JLP.",
  },
  funding_apr: {
    title: "Funding APR",
    expression: "fundingAPR = ratePct × (24 × 365 / intervalHours)",
    explanation:
      "CoinGecko's funding rate is a percent per interval; we annualise it without compounding. Positive means shorts are paid.",
  },
  consensus_funding: {
    title: "Consensus funding",
    expression: "consensus = Σ (OI_v × fundingAPR_v) / Σ OI_v",
    explanation:
      "Open-interest-weighted mean over venues with a verified funding interval and at least $5M open interest. It summarizes today's market-wide funding without chasing the single highest venue.",
  },
  funding_past_year: {
    title: "Past-year funding on Hyperliquid",
    expression: "pastYearFunding = (Σ_{365d} dailyFundingRate_t) × 100",
    explanation:
      "Sum of the last 365 complete UTC days of hourly Hyperliquid funding rates, where positive means shorts were paid. Shown as a baseline next to today's snapshot rate.",
  },
  market_oi: {
    title: "Market-wide open interest",
    expression: "openInterest = Σ openInterest_allVenues (USD); change24h% = 24h change",
    explanation:
      "Total perpetual open interest across all venues tracked by CoinGecko for this underlying asset. Its 24-hour change shows whether positioning is building or unwinding.",
  },
  apy_jlp_yield: {
    title: "JLP yield",
    expression: "jlpYield = position × aprUsed / 100",
    explanation:
      "Yearly fee income on the position, using the APR source you selected.",
  },
  apy_funding: {
    title: "Funding carry",
    expression: "funding = Σ shortNotional_i × fundingAPR_i / 100",
    explanation:
      "Yearly funding received (or paid, if negative) on the short legs at today's rate.",
  },
  apy_cost: {
    title: "Trading cost",
    expression:
      "cost = Σ (2 + turnover) × shortNotional_i × (takerFeeBps + slippageBps) / 10000",
    explanation:
      "Opening, closing and the yearly rebalance turnover, each charged at taker fee plus slippage.",
  },
  band_turnover: {
    title: "Rebalance turnover",
    expression:
      "turnover = Σ|rebalance trades| / initialShortNotional × 365 / backtestDays",
    explanation:
      "How many times per year the selected band re-trades the hedge, measured in the band backtest.",
  },
  apy_capital: {
    title: "Capital deployed",
    expression: "capital = position + Σ shortNotional_i / leverage",
    explanation: "The JLP plus the margin posted on the perp venues.",
  },
  apy_net: {
    title: "Net annual return",
    expression: "net = jlpYield + funding − cost",
    explanation:
      "Dollars per year after funding and trading costs, before any price effect, which the hedge removes to first order.",
  },
  apy_net_capital: {
    title: "Net APY on capital",
    expression: "netAPY = net / capital × 100",
    explanation: "Return on everything you tie up, margin included.",
  },
  apy_net_position: {
    title: "Net APY on position",
    expression: "netAPY = net / position × 100",
    explanation: "Return measured on the JLP value alone, ignoring margin.",
  },
  apy_replay: {
    title: "One-year hedged replay on capital",
    expression:
      "replayAPY = ((1 + (finalEquity − P) / (P + margin0))^(365 / days) − 1) × 100",
    explanation:
      "Replays your hedge over the past year of real prices and daily Hyperliquid funding using rolling betas fitted only on prices known the day before, measured on position plus initial margin. Historic onchain deltas are not available, so those measured betas stand in for them.",
  },
  decomp_basket: {
    title: "Basket return",
    expression: "basket_t = Σ β_{i,t−1} × r_{i,t}",
    explanation:
      "The part of JLP's daily return explained by SOL, ETH and BTC, using betas fitted only on earlier days.",
  },
  decomp_fees: {
    title: "Fee return",
    expression: "fees_t = LPrevenue_t / JLPmarketCap_{t−1}",
    explanation:
      "Measured LP revenue earned that day as a fraction of the previous day's JLP market cap.",
  },
  decomp_residual: {
    title: "Residual",
    expression: "residual_t = r_JLP,t − basket_t − fees_t",
    explanation:
      "Trader PnL, rebalancing and borrow fees combined. It is what is left over, not a measured quantity.",
  },
  decomp_cumulative: {
    title: "Cumulative decomposition",
    expression: "cum_t = Σ_{s≤t} daily component_s",
    explanation:
      "Running sums of daily simple returns, so basket, fees and residual add up exactly to the total.",
  },
  decomp_compounded: {
    title: "Compounded JLP return",
    expression: "R = Π (1 + r_JLP,t) − 1",
    explanation:
      "The return an investor actually earned over the window. It differs from the sum of daily returns.",
  },
  beta_sum_check: {
    title: "Beta sum vs onchain delta",
    expression: "z = (Σ β_i − Σ deltaShare_i) / SE(Σ β_i); agrees if |z| < 3",
    explanation:
      "The realized sensitivity to the crypto basket should match the pool's onchain delta. We test the sum because the three assets move together and individual betas are noisy.",
  },
  band_backtest: {
    title: "Rebalance band backtest",
    expression:
      "rebalance when max_i |short_i − target_i × value| / value > band; cost = Σ|trade_i| × (fee + slippage)",
    explanation:
      "Replays your hedge with daily Hyperliquid funding and rolling betas fitted only on prices known the day before, because historic onchain deltas are not available. Tighter bands track closer to target and trade more often.",
  },
  scenario_shock: {
    title: "Price shock",
    expression:
      "NAV change from custodyAum(P × (1 + shock)); hedge PnL = −Σ short_i × ΔP_i; net = NAV change + hedge PnL",
    explanation:
      "Instant move of SOL, ETH and BTC together with trader positions held fixed. The re-hedge column is the trade needed to match the new delta.",
  },
  exit_share: {
    title: "Position share of pool liquidity",
    expression: "share% = positionUSD / poolReserveUSD × 100",
    explanation:
      "Compares your JLP position against a DEX pool's reported reserve. These are concentrated-liquidity pools, so reserves alone cannot give a price impact percentage.",
  },
  exit_range: {
    title: "7-day DEX price range",
    expression:
      "high = max(close_t); low = min(close_t); change% = (close_last − close_first) / close_first × 100",
    explanation:
      "Hourly closing prices from the deepest JLP DEX pool over the last 7 days, shown beside today's onchain NAV. Reserves and past closes do not estimate exit slippage.",
  },
};
