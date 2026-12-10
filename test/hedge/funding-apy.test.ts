import { describe, expect, it } from "vitest";
import intervals from "../../fixtures/external/venue-funding-intervals.json";
import {
  bestVenuePerAsset,
  netHedgedApy,
  venueComparison,
} from "../../src/lib/hedge/apy";
import {
  annualizeFundingPct,
  consensusFundingAprPct,
  resolveVenueFundingInterval,
  venueMatrix,
  type CoinGeckoDerivativeTicker,
} from "../../src/lib/hedge/funding";
import type { PoolSnapshot } from "../../src/lib/hedge/snapshot";

describe("annualizeFundingPct", () => {
  it("annualizes 8h and 1h funding rates with simple annualization", () => {
    // Hand computation:
    //   0.01% per 8h -> 0.01 * (24 * 365 / 8) = 0.01 * 1095 = 10.95% APR
    expect(annualizeFundingPct(0.01, 8)).toBeCloseTo(10.95, 12);

    // Hyperliquid baseline: 0.00125% per 1h -> 0.00125 * 8760 = 10.95% APR
    expect(annualizeFundingPct(0.00125, 1)).toBeCloseTo(10.95, 12);

    // Negative rate (shorts pay): -0.005% per 8h -> -5.475% APR
    expect(annualizeFundingPct(-0.005, 8)).toBeCloseTo(-5.475, 12);
  });
});

describe("venueMatrix (synthetic payload filter and sort checks)", () => {
  it("filters stale, null-funding, low-OI, non-USD, and non-perpetual contracts and sorts by fundingApr desc", () => {
    const now = 1_800_000_000;
    const tickers: CoinGeckoDerivativeTicker[] = [
      // Valid: Binance 8h SOLUSDT: 0.01% * 1095 = 10.95% APR, OI = 500M
      {
        market: "Binance (Futures)",
        symbol: "SOLUSDT",
        index_id: "SOL",
        contract_type: "perpetual",
        basis: 0.02,
        spread: 0.01,
        funding_rate: 0.01,
        open_interest: 500_000_000,
        volume_24h: 1_000_000_000,
        last_traded_at: now,
      },
      // Valid: Hyperliquid 1h SOL-USD: 0.0015% * 8760 = 13.14% APR, OI = 120M (should sort #1)
      {
        market: "Hyperliquid (Futures)",
        symbol: "SOL-USD",
        index_id: "SOL",
        contract_type: "perpetual",
        basis: 0.01,
        spread: 0.02,
        funding_rate: 0.0015,
        open_interest: 120_000_000,
        volume_24h: 250_000_000,
        last_traded_at: now - 300,
      },
      // Valid but assumed 8h interval: UnknownExchange SOLUSDT: 0.02% * 1095 = 21.90% APR
      {
        market: "UnknownExchange (Futures)",
        symbol: "SOLUSDT",
        index_id: "SOL",
        contract_type: "perpetual",
        basis: 0,
        spread: null,
        funding_rate: 0.02,
        open_interest: 20_000_000,
        volume_24h: 30_000_000,
        last_traded_at: now - 100,
      },
      // Dropped: stale (> 86,400s older than max)
      {
        market: "OKX (Futures)",
        symbol: "SOL-USDT-SWAP",
        index_id: "SOL",
        contract_type: "perpetual",
        funding_rate: 0.05,
        open_interest: 100_000_000,
        last_traded_at: now - 90_000,
      },
      // Dropped: null funding_rate
      {
        market: "Bybit (Futures)",
        symbol: "SOLUSDT",
        index_id: "SOL",
        contract_type: "perpetual",
        funding_rate: null,
        open_interest: 100_000_000,
        last_traded_at: now,
      },
      // Dropped: non-USD symbol (ETHBTC)
      {
        market: "Binance (Futures)",
        symbol: "ETHBTC",
        index_id: "ETH",
        contract_type: "perpetual",
        funding_rate: 0.01,
        open_interest: 100_000_000,
        last_traded_at: now,
      },
      // Dropped: non-USD symbol (BTC-PERP without USD)
      {
        market: "Deribit",
        symbol: "BTC-PERPETUAL",
        index_id: "BTC",
        contract_type: "perpetual",
        funding_rate: 0.01,
        open_interest: 500_000_000,
        last_traded_at: now,
      },
      // Dropped: contract_type !== "perpetual"
      {
        market: "Binance (Futures)",
        symbol: "BTCUSDT_261225",
        index_id: "BTC",
        contract_type: "futures",
        funding_rate: 0.01,
        open_interest: 500_000_000,
        last_traded_at: now,
      },
      // Dropped: OI below default 5M threshold
      {
        market: "OKX (Futures)",
        symbol: "ETH-USDT-SWAP",
        index_id: "ETH",
        contract_type: "perpetual",
        funding_rate: 0.01,
        open_interest: 4_999_999,
        last_traded_at: now,
      },
      // Valid ETH pair for tie-break test: OKX and Bybit both 0.01% / 8h (10.95% APR)
      {
        market: "OKX (Futures)",
        symbol: "ETH-USDT-SWAP",
        index_id: "ETH",
        contract_type: "perpetual",
        funding_rate: 0.01,
        open_interest: 80_000_000,
        last_traded_at: now,
      },
      {
        market: "Bybit (Futures)",
        symbol: "ETHUSDT",
        index_id: "ETH",
        contract_type: "perpetual",
        funding_rate: 0.01,
        open_interest: 200_000_000,
        last_traded_at: now,
      },
      // Valid BTC pair
      {
        market: "Binance (Futures)",
        symbol: "BTCUSDT",
        index_id: "BTC",
        contract_type: "perpetual",
        funding_rate: 0.005,
        open_interest: 1_000_000_000,
        last_traded_at: now,
      },
    ];

    const matrix = venueMatrix(tickers);
    expect(matrix.SOL.map((q) => q.market)).toEqual([
      "UnknownExchange (Futures)",
      "Hyperliquid (Futures)",
      "Binance (Futures)",
    ]);
    expect(matrix.SOL[0]!.intervalAssumed).toBe(true);
    expect(matrix.SOL[0]!.fundingAprPct).toBeCloseTo(21.9, 9);
    expect(matrix.SOL[1]!.intervalAssumed).toBe(false);
    expect(matrix.SOL[1]!.intervalHours).toBe(1);
    expect(matrix.SOL[1]!.fundingAprPct).toBeCloseTo(13.14, 9);
    expect(matrix.SOL[2]!.intervalHours).toBe(8);
    expect(matrix.SOL[2]!.fundingAprPct).toBeCloseTo(10.95, 9);

    // ETH tie broken by OI desc: Bybit (200M) ahead of OKX (80M)
    expect(matrix.ETH.map((q) => q.market)).toEqual([
      "Bybit (Futures)",
      "OKX (Futures)",
    ]);
    expect(matrix.BTC).toHaveLength(1);
    expect(matrix.BTC[0]!.market).toBe("Binance (Futures)");

    // bestVenuePerAsset MUST exclude UnknownExchange (intervalAssumed === true)
    const best = bestVenuePerAsset(matrix);
    expect(best.SOL?.market).toBe("Hyperliquid (Futures)");
    expect(best.ETH?.market).toBe("Bybit (Futures)");
    expect(best.BTC?.market).toBe("Binance (Futures)");
  });
});

describe("netHedgedApy (hand-computed)", () => {
  it("matches every hand-computed dollar and APY figure", () => {
    // Hand computation:
    //   positionUsd = $10,000, jlpApyPct = 30% => jlpYieldUsd = $3,000.00
    //   leverage = 4, rebalanceTurnoverPerYear = 2 (total traded multiple = open(1) + close(1) + turnover(2) = 4×)
    //   Legs:
    //     SOL: shortUsd = $4,500, fundingAprPct = +10%, takerFeeBps = 5, slippageBps = 2 (7 bps = 0.0007)
    //       fundingUsd     = 4,500 * 0.10 = +$450.00
    //       tradingCostUsd = 4 * 4,500 * 0.0007 = $12.60
    //       marginUsd      = 4,500 / 4 = $1,125.00
    //       netLegUsd      = 450.00 - 12.60 = +$437.40
    //     ETH: shortUsd = $1,000, fundingAprPct = -4%, takerFeeBps = 5, slippageBps = 5 (10 bps = 0.0010)
    //       fundingUsd     = 1,000 * (-0.04) = -$40.00
    //       tradingCostUsd = 4 * 1,000 * 0.0010 = $4.00
    //       marginUsd      = 1,000 / 4 = $250.00
    //       netLegUsd      = -40.00 - 4.00 = -$44.00
    //     BTC: shortUsd = $1,500, fundingAprPct = +6%, takerFeeBps = 4, slippageBps = 1 (5 bps = 0.0005)
    //       fundingUsd     = 1,500 * 0.06 = +$90.00
    //       tradingCostUsd = 4 * 1,500 * 0.0005 = $3.00
    //       marginUsd      = 1,500 / 4 = $375.00
    //       netLegUsd      = 90.00 - 3.00 = +$87.00
    //   Totals:
    //     totalShortUsd  = 4,500 + 1,000 + 1,500 = $7,000.00
    //     fundingUsd     = 450 - 40 + 90 = +$500.00
    //     tradingCostUsd = 12.60 + 4.00 + 3.00 = $19.60
    //     marginUsd      = 7,000 / 4 = $1,750.00
    //     capitalUsd     = 10,000 + 1,750 = $11,750.00
    //     netUsd         = 3,000 + 500 - 19.60 = $3,480.40
    //     netApyOnCapitalPct  = (3,480.40 / 11,750) * 100 = 29.620425531914894%
    //     netApyOnPositionPct = (3,480.40 / 10,000) * 100 = 34.804%
    const result = netHedgedApy({
      jlpApyPct: 30,
      positionUsd: 10_000,
      leverage: 4,
      rebalanceTurnoverPerYear: 2,
      legs: [
        {
          symbol: "SOL",
          shortUsd: 4_500,
          fundingAprPct: 10,
          takerFeeBps: 5,
          slippageBps: 2,
        },
        {
          symbol: "ETH",
          shortUsd: 1_000,
          fundingAprPct: -4,
          takerFeeBps: 5,
          slippageBps: 5,
        },
        {
          symbol: "BTC",
          shortUsd: 1_500,
          fundingAprPct: 6,
          takerFeeBps: 4,
          slippageBps: 1,
        },
      ],
    });

    expect(result.jlpYieldUsd).toBeCloseTo(3_000, 9);
    expect(result.fundingUsd).toBeCloseTo(500, 9);
    expect(result.tradingCostUsd).toBeCloseTo(19.6, 9);
    expect(result.marginUsd).toBeCloseTo(1_750, 9);
    expect(result.capitalUsd).toBeCloseTo(11_750, 9);
    expect(result.netUsd).toBeCloseTo(3_480.4, 9);
    expect(result.netApyOnCapitalPct).toBeCloseTo(
      (3_480.4 / 11_750) * 100,
      9,
    );
    expect(result.netApyOnPositionPct).toBeCloseTo(34.804, 9);

    expect(result.breakdown).toHaveLength(3);
    expect(result.breakdown[0]!.fundingUsd).toBeCloseTo(450, 9);
    expect(result.breakdown[0]!.tradingCostUsd).toBeCloseTo(12.6, 9);
    expect(result.breakdown[1]!.netLegUsd).toBeCloseTo(-44, 9);
    expect(result.breakdown[2]!.netLegUsd).toBeCloseTo(87, 9);
  });

  it("ranks single-venue and multi-venue combinations in venueComparison", () => {
    const snap: PoolSnapshot = {
      slot: 1,
      poolAumUsd: 100_000,
      recomputedAumUsd: 100_000,
      jlpSupply: 50_000,
      navUsd: 2,
      feeAprPct: 25,
      realizedFeeUsd: 1_000,
      assets: [
        {
          mint: "sol",
          symbol: "SOL",
          isStable: false,
          decimals: 9,
          priceUsd: 100,
          ownedTokens: 500,
          lockedTokens: 0,
          debtTokens: 0,
          stakedTokens: 0,
          guaranteedUsd: 0,
          shortSizeUsd: 0,
          shortAvgPrice: 0,
          custodyAumUsd: 50_000,
          weight: 0.5,
          netDeltaTokens: 500,
          netDeltaUsd: 50_000,
          deltaShare: 0.5,
          utilization: 0,
          borrowApr: 0,
        },
        {
          mint: "eth",
          symbol: "ETH",
          isStable: false,
          decimals: 8,
          priceUsd: 2_000,
          ownedTokens: 10,
          lockedTokens: 0,
          debtTokens: 0,
          stakedTokens: 0,
          guaranteedUsd: 0,
          shortSizeUsd: 0,
          shortAvgPrice: 0,
          custodyAumUsd: 20_000,
          weight: 0.2,
          netDeltaTokens: 10,
          netDeltaUsd: 20_000,
          deltaShare: 0.2,
          utilization: 0,
          borrowApr: 0,
        },
        {
          mint: "btc",
          symbol: "BTC",
          isStable: false,
          decimals: 8,
          priceUsd: 50_000,
          ownedTokens: 0.2,
          lockedTokens: 0,
          debtTokens: 0,
          stakedTokens: 0,
          guaranteedUsd: 0,
          shortSizeUsd: 0,
          shortAvgPrice: 0,
          custodyAumUsd: 10_000,
          weight: 0.1,
          netDeltaTokens: 0.2,
          netDeltaUsd: 10_000,
          deltaShare: 0.1,
          utilization: 0,
          borrowApr: 0,
        },
      ],
    };

    const now = 1_800_000_000;
    const matrix = venueMatrix([
      // Binance: high SOL, low ETH/BTC
      {
        market: "Binance (Futures)",
        symbol: "SOLUSDT",
        index_id: "SOL",
        contract_type: "perpetual",
        funding_rate: 0.015,
        open_interest: 500_000_000,
        last_traded_at: now,
      },
      {
        market: "Binance (Futures)",
        symbol: "ETHUSDT",
        index_id: "ETH",
        contract_type: "perpetual",
        funding_rate: 0.001,
        open_interest: 500_000_000,
        last_traded_at: now,
      },
      {
        market: "Binance (Futures)",
        symbol: "BTCUSDT",
        index_id: "BTC",
        contract_type: "perpetual",
        funding_rate: 0.002,
        open_interest: 500_000_000,
        last_traded_at: now,
      },
      // OKX: low SOL, high ETH & BTC
      {
        market: "OKX (Futures)",
        symbol: "SOL-USDT-SWAP",
        index_id: "SOL",
        contract_type: "perpetual",
        funding_rate: 0.002,
        open_interest: 200_000_000,
        last_traded_at: now,
      },
      {
        market: "OKX (Futures)",
        symbol: "ETH-USDT-SWAP",
        index_id: "ETH",
        contract_type: "perpetual",
        funding_rate: 0.012,
        open_interest: 200_000_000,
        last_traded_at: now,
      },
      {
        market: "OKX (Futures)",
        symbol: "BTC-USDT-SWAP",
        index_id: "BTC",
        contract_type: "perpetual",
        funding_rate: 0.01,
        open_interest: 200_000_000,
        last_traded_at: now,
      },
    ]);

    const rows = venueComparison(snap, 5_000, matrix);
    expect(rows).toHaveLength(3);
    // Multi-venue (Binance SOL + OKX ETH/BTC) must beat both single venues
    expect(rows[0]!.isMultiVenue).toBe(true);
    expect(rows[0]!.quotes.SOL?.market).toBe("Binance (Futures)");
    expect(rows[0]!.quotes.ETH?.market).toBe("OKX (Futures)");
    expect(rows[0]!.apy.netApyOnCapitalPct).toBeGreaterThan(
      rows[1]!.apy.netApyOnCapitalPct,
    );
  });
});

describe("dollar-settled contracts only", () => {
  const ticker = (
    market: string,
    symbol: string,
    funding_rate = 0.001,
    open_interest = 50_000_000,
  ): CoinGeckoDerivativeTicker => ({
    market,
    symbol,
    index_id: "SOL",
    contract_type: "perpetual",
    funding_rate,
    open_interest,
    last_traded_at: 1_800_000_000,
  });

  it("drops coin-margined contracts even when they pay the most", () => {
    const matrix = venueMatrix([
      ticker("OKX (Futures)", "SOL-USD-SWAP", 0.01),
      ticker("OKX (Futures)", "SOL-USDT-SWAP", 0.0016),
      ticker("Binance (Futures)", "SOLUSD_PERP", 0.02),
      ticker("Bybit (Futures)", "SOLUSD", 0.02),
      ticker("Bitget Futures", "SOLUSD_CM", 0.02),
      ticker("MEXC (Futures)", "SOL_USD", 0.02),
      ticker("Kraken (Futures)", "PI_SOLUSD", 0.02),
      ticker("Unknown Venue", "SOL-USD", 0.02),
    ]);
    expect(matrix.SOL.map((q) => q.symbol)).toEqual(["SOL-USDT-SWAP"]);
    expect(bestVenuePerAsset(matrix).SOL?.fundingAprPct).toBeCloseTo(0.0016 * 1095, 9);
  });

  it("keeps plain USD symbols on venues that settle them in dollars", () => {
    const matrix = venueMatrix([
      ticker("Hyperliquid (Futures)", "SOL-USD"),
      ticker("dYdX Chain", "SOL-USD"),
      ticker("Paradex", "SOL-USD-PERP"),
      ticker("Extended", "SOL-USD"),
      ticker("Kraken (Futures)", "PF_SOLUSD"),
      ticker("Phoenix", "SOL"),
    ]);
    expect(matrix.SOL).toHaveLength(6);
  });

  it("annualises Kraken's hourly rate by the hour, matching Kraken's own figures", () => {
    for (const row of intervals.kraken.rows) {
      expect((row.fundingRate / row.markPrice) * 100).toBeCloseTo(row.coingeckoFundingRatePct, 5);
    }
    const kraken = venueMatrix([ticker("Kraken (Futures)", "PF_SOLUSD", 0.0002)]).SOL[0]!;
    expect(kraken.intervalVerified).toBe(true);
    expect(kraken.fundingAprPct).toBeCloseTo(0.0002 * 8760, 9);
  });

  it("marks an interval verified only when the venue's own API confirms it", () => {
    for (const [market, v] of Object.entries(intervals.intervalHours)) {
      expect(resolveVenueFundingInterval(market)).toMatchObject({ hours: v.hours, verified: true });
    }
  });

  it("lists one contract per venue, the one with the most open interest", () => {
    const usdt = ticker("Binance (Futures)", "SOLUSDT", 0.002, 590_000_000);
    const usdc = ticker("Binance (Futures)", "SOLUSDC", 0.007, 103_000_000);
    for (const order of [[usdt, usdc], [usdc, usdt]]) {
      expect(venueMatrix(order).SOL.map((q) => q.symbol)).toEqual(["SOLUSDT"]);
    }
  });
});

describe("dYdX interval flag and consensus funding", () => {
  const now = 1_800_000_000;
  const base = {
    index_id: "SOL",
    contract_type: "perpetual",
    last_traded_at: now,
  } as const;
  const tickers: CoinGeckoDerivativeTicker[] = [
    // Hyperliquid 1h: 0.001% * 8760 = 8.76% APR, OI $100M (verified)
    {
      ...base,
      market: "Hyperliquid (Futures)",
      symbol: "SOL-USD",
      funding_rate: 0.001,
      open_interest: 100_000_000,
    },
    // OKX 8h: 0.01% * 1095 = 10.95% APR, OI $300M (verified)
    {
      ...base,
      market: "OKX (Futures)",
      symbol: "SOL-USDT-SWAP",
      funding_rate: 0.01,
      open_interest: 300_000_000,
    },
    // Deribit 8h is listed but unverified: excluded from the consensus, still eligible as best venue
    {
      ...base,
      market: "Deribit",
      symbol: "SOL_USDC-PERPETUAL",
      funding_rate: 0.02,
      open_interest: 900_000_000,
    },
    // dYdX: highest APR if read as 1h, but flagged assumed
    {
      ...base,
      market: "dYdX Chain",
      symbol: "SOL-USD",
      funding_rate: 0.01,
      open_interest: 50_000_000,
    },
    // Verified but below the $5M floor: ignored by the consensus
    {
      ...base,
      market: "Pacifica",
      symbol: "SOL-USDC",
      funding_rate: 0.5,
      open_interest: 4_000_000,
    },
  ];

  it("keeps dYdX at 1h but flags it assumed, so it is never the best venue", () => {
    const matrix = venueMatrix(tickers, { minOpenInterestUsd: 1_000_000 });
    const dydx = matrix.SOL.find((q) => q.market === "dYdX Chain")!;
    expect(dydx.intervalHours).toBe(1);
    expect(dydx.intervalAssumed).toBe(true);
    expect(dydx.intervalVerified).toBe(false);
    expect(dydx.fundingAprPct).toBeCloseTo(0.01 * 8760, 9);

    const best = bestVenuePerAsset(matrix);
    expect(best.SOL?.market).not.toBe("dYdX Chain");
    expect(best.SOL?.market).toBe("Pacifica");
  });

  it("weights verified venues with OI >= $5M by open interest", () => {
    const matrix = venueMatrix(tickers, { minOpenInterestUsd: 1_000_000 });
    // Hand computation: (100M * 8.76 + 300M * 10.95) / 400M = 10.4025
    expect(consensusFundingAprPct(matrix, "SOL")).toBeCloseTo(10.4025, 9);
    // A lower floor admits Pacifica (0.5% * 8760 = 4,380% APR, OI $4M)
    // (100M * 8.76 + 300M * 10.95 + 4M * 4380) / 404M = 21,681 / 404
    expect(consensusFundingAprPct(matrix, "SOL", 1_000_000)).toBeCloseTo(
      21_681 / 404,
      9,
    );
    expect(consensusFundingAprPct(matrix, "ETH")).toBeNull();
  });
});
