/**
 * The desk view model contract. The UI renders ONLY a `DeskModel` produced by `buildDeskModel`.
 * Fields may be added; existing fields must never be renamed or removed.
 */

export type AssetSymbol = "SOL" | "ETH" | "BTC";
export type AprSource =
  | "jupiter_weekly"
  | "trailing_7d"
  | "trailing_30d"
  | "trailing_365d";

export interface SourceRef {
  id: string;
  label: string;
  provider:
    | "CoinGecko"
    | "Solana mainnet"
    | "Jupiter"
    | "DeFiLlama"
    | "Hyperliquid"
    | "JLPHedge";
  endpoint: string;
  fetchedAt: string;
  attribution?: { text: string; href: string };
}

export interface Figure {
  value: number;
  unit: "usd" | "pct" | "tokens" | "ratio" | "count" | "days";
  formulaId?: string;
  sourceIds: string[];
  /** true = our calculation, not a CoinGecko/Jupiter field */
  computedByUs: boolean;
}

export interface DeskInputs {
  jlpAmount: number;
  /** 0..1.5 */
  hedgeRatio: number;
  hedgedAssets: AssetSymbol[];
  /**
   * CoinGecko market name per asset. A missing entry means "best venue with a non-assumed funding
   * interval", resolved by `buildDeskModel` from the live matrix.
   */
  venueByAsset: Partial<Record<AssetSymbol, string>>;
  aprSource: AprSource;
  leverage: number;
  takerFeeBps: number;
  slippageBps: number;
  /** 0.02 | 0.05 | 0.10 */
  bandPct: number;
  decompositionWindow: 30 | 90 | 180 | 365 | "all";
}

/**
 * jlpAmount 10000, hedgeRatio 1, all 3 assets, venues = best per asset (empty map, resolved at build time),
 * aprSource "trailing_30d", leverage 3, takerFeeBps 5, slippageBps 3, bandPct 0.05, window 365.
 */
export const DEFAULT_INPUTS: DeskInputs = {
  jlpAmount: 10_000,
  hedgeRatio: 1,
  hedgedAssets: ["SOL", "ETH", "BTC"],
  venueByAsset: {},
  aprSource: "trailing_30d",
  leverage: 3,
  takerFeeBps: 5,
  slippageBps: 3,
  bandPct: 0.05,
  decompositionWindow: 365,
};

/** Raw JSON of the data routes: /api/pool, /api/market/derivatives, /api/market/history?days=all, /api/market/jlp, /api/market/funding-history. */
export interface DeskPayloads {
  pool: unknown;
  derivatives: unknown;
  history: unknown;
  jlp: unknown;
  funding?: unknown;
}

export interface DeskAsset {
  symbol: string;
  mint: string;
  isStable: boolean;
  priceUsd: Figure;
  weightPct: Figure;
  deltaSharePct: Figure;
  netDeltaTokens: Figure;
  netDeltaUsd: Figure;
  ownedTokens: Figure;
  lockedTokens: Figure;
  debtTokens: Figure;
  stakedTokens: Figure;
  vaultTokens: Figure;
  vaultCheck: { diffPct: number; explained: string };
  utilizationPct: Figure;
  borrowAprPct: Figure;
}

export interface TicketLine {
  symbol: AssetSymbol;
  side: "short";
  tokens: Figure;
  notionalUsd: Figure;
  naiveNotionalUsd: Figure;
  /** CoinGecko market name */
  venue: string;
  /** The venue's contract, e.g. "SOL-USDT-SWAP". Empty when no venue is loaded. */
  contract: string;
  fundingAprPct: Figure;
  intervalHours: number;
  intervalAssumed: boolean;
  /** True only when the interval is explicitly verified (stricter than "not assumed"). */
  intervalVerified: boolean;
  marginUsd: Figure;
  /** e.g. "Short 1,204.5 SOL on Hyperliquid" */
  text: string;
}

export interface VenueRow {
  market: string;
  symbol: string;
  fundingRatePct: number;
  intervalHours: number;
  intervalAssumed: boolean;
  intervalVerified: boolean;
  fundingAprPct: number;
  basisPct: number | null;
  spreadPct: number | null;
  openInterestUsd: number;
  volume24hUsd: number | null;
  /** Net APY on capital (%) if this contract replaced the selected one for its asset, other legs unchanged. */
  netApyIfUsedPct: number;
  isSelected: boolean;
  isBest: boolean;
  /** Phoenix, Pacifica, GMX Perpetuals V2 (Solana), Jupiter */
  isSolanaNative: boolean;
}

export interface BandRow {
  /** null = never rebalance */
  bandPct: number | null;
  rebalances: number;
  costUsd: number;
  fundingUsd: number;
  annualizedReturnPct: number;
  annualizedReturnExFundingPct: number;
  trackingErrorDailyPct: number;
  maxDrawdownPct: number;
  worstDayPct: number;
  isSelected: boolean;
  /** Added: `annualizedReturnPct - annualizedReturnExFundingPct`, percentage points per year. */
  fundingContributionPct: number;
  /** Added: sum of absolute rebalance trade notionals. */
  tradedNotionalUsd: number;
  /** Added: final equity in USD. */
  finalEquityUsd: number;
}

export interface ExitPoolRow {
  address: string;
  name: string;
  dex: string;
  reserveUsd: Figure;
  volume24hUsd: Figure;
  /** position / reserve (%) */
  sharePct: Figure;
}

export interface DeskExit {
  pools: ExitPoolRow[];
  totalReserveUsd: Figure;
  positionShareOfTopPoolPct: Figure;
  /** position / Σ volume24h of listed pools (%), null if total volume is 0 */
  positionShareOfDayVolumePct: Figure | null;
  /** oldest first, ISO timestamps */
  candles: Array<{ t: string; close: number }>;
  candlePool: { name: string; dex: string; address: string };
  high7d: Figure;
  low7d: Figure;
  change7dPct: Figure;
  /** position vs deepest pool reserve: <1%, 1-10%, >10% */
  level: "small" | "noticeable" | "too_big";
}

export interface MarketOpenInterest {
  openInterestUsd: Figure;
  oiChange24hPct: Figure;
}

export interface DeskModel {
  meta: {
    mode: "live" | "fixture";
    capturedAt?: string;
    slot: number;
    builtAt: string;
    warnings: string[];
    /** Added: which optional payloads produced usable data. */
    available: { jlp: boolean; history: boolean; derivatives: boolean; funding: boolean };
  };
  pool: {
    aumUsd: Figure;
    recomputedAumUsd: Figure;
    /** recomputed vs onchain */
    aumCheckPct: Figure;
    jupiterAumUsd: Figure | null;
    aumVsJupiterPct: Figure | null;
    navUsd: Figure;
    jupiterNavUsd: Figure | null;
    /** CoinGecko onchain; null when the jlp payload is missing */
    dexPriceUsd: Figure | null;
    /** (dex - nav) / nav; null when `dexPriceUsd` is null */
    dexPremiumPct: Figure | null;
    jlpSupply: Figure;
    apr: Record<AprSource, Figure | null>;
    /** pool.poolApr.feeAprBps */
    onchainFeeAprPct: Figure;
  };
  assets: DeskAsset[];
  position: { jlpAmount: number; positionUsd: Figure; shareOfPoolPct: Figure };
  balance: {
    exposure: Array<{ symbol: AssetSymbol; usd: number }>;
    hedge: Array<{ symbol: AssetSymbol; usd: number; naiveUsd: number; tokens: number }>;
    stableUsd: number;
    netDeltaAfterHedgeUsd: number;
    netDeltaAfterHedgePct: number;
  };
  ticket: TicketLine[];
  venues: Record<AssetSymbol, VenueRow[]>;
  consensusFundingAprPct: Record<AssetSymbol, Figure>;
  /** Sum of the last 365 daily Hyperliquid funding rates (%), null without 365 days of funding history. */
  fundingPastYearPct: Record<AssetSymbol, Figure | null>;
  market: Record<AssetSymbol, MarketOpenInterest | null>;
  apy: {
    jlpYieldUsd: Figure;
    fundingUsd: Figure;
    tradingCostUsd: Figure;
    marginUsd: Figure;
    capitalUsd: Figure;
    netUsd: Figure;
    netApyOnCapitalPct: Figure;
    netApyOnPositionPct: Figure;
    unhedgedApyPct: Figure;
    aprSourceUsed: AprSource;
    /** Added: annual rebalance turnover (× short notional) implied by the selected band's backtest. */
    turnoverPerYear: number;
    /** Added: where `turnoverPerYear` came from. */
    turnoverBasis: "selected_band_backtest" | "default_assumption";
    /** The same hedge replayed over the last 365 days of real prices, whatever the decomposition window is. Null without history. */
    replay: {
      days: number;
      startDate: string;
      endDate: string;
      fundingBasis: "actual" | "assumed constant";
      /** Annualised return on position + initial margin. */
      onCapitalPct: Figure;
      /** Same, with the funding cashflow removed. */
      exFundingOnCapitalPct: Figure;
      /** Funding contribution on position + initial margin (`onCapitalPct - exFundingOnCapitalPct`). */
      fundingOnCapitalPct: Figure;
      /** JLP's own compounded return over the same days (%). */
      jlpOnlyPct: Figure;
      /** Trader PnL and other unexplained drift in JLP over the same days, as % of JLP (from the decomposition residual). */
      residualPct: Figure;
    } | null;
  };
  decomposition: {
    window: DeskInputs["decompositionWindow"];
    startDate: string;
    endDate: string;
    startReason: string;
    totals: { totalPct: Figure; basketPct: Figure; feesPct: Figure; residualPct: Figure };
    /** cumulative %, window only */
    series: Array<{ date: string; total: number; basket: number; fees: number; residual: number }>;
    betas: Array<{
      symbol: AssetSymbol;
      beta: number;
      se: number;
      t: number;
      onchainDeltaShare: number;
      noisy: boolean;
    }>;
    betaSum: { realized: number; se: number; onchain: number; z: number; agrees: boolean };
    r2: number;
    /** Added: exact compounded JLP return over the window (%), which is not the sum of the parts. */
    compoundedTotalPct: Figure;
    /** Added: days in the window. */
    days: number;
  };
  bands: {
    params: {
      positionUsd: number;
      feeBps: number;
      slipBps: number;
      fundingAprByAsset: Record<AssetSymbol, number>;
      /** First-day hedge targets used by the backtest (`prevOls beta × hedgeRatio`, 0 if unhedged). */
      targetBetas: Record<AssetSymbol, number>;
      /** Added */
      days: number;
      startDate: string;
      endDate: string;
      targetMode: "rolling" | "constant";
      fundingAssumption: "actual" | "assumed constant";
    };
    rows: BandRow[];
    curves: Array<{ bandPct: number | null; points: Array<{ date: string; equity: number }> }>;
  };
  scenarios: Array<{
    shockPct: number;
    navChangePct: number;
    hedgePnlPct: number;
    netPct: number;
    /** Net result if the same assets were hedged by pool weight instead of net delta. */
    naiveNetPct: number;
    rehedgeUsd: Record<AssetSymbol, number>;
  }>;
  exit: DeskExit | null;
  /** reserved, filled by another task */
  holders?: undefined;
  formulas: Record<string, { title: string; expression: string; explanation: string }>;
  sources: SourceRef[];
}
