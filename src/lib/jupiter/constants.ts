// Jupiter Perpetuals program and pool constants.
// Reference: https://raw.githubusercontent.com/julianfssen/jupiter-perps-anchor-idl-parsing/main/src/constants.ts

export const JUPITER_PERPETUALS_PROGRAM_ID =
  "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";

export const JLP_POOL_PUBKEY = "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq";

export const JLP_MINT_PUBKEY = "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4";

// Display labels only. Callers must discover the active custody list from Pool.custodies.
export const KNOWN_CUSTODY_LABELS: Readonly<Record<string, string>> = {
  "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz": "SOL",
  AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn: "ETH",
  "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm": "BTC",
  G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa: "USDC",
  "4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk": "USDT",
  DdwY1ELc9rRK7xNL3hTXabSFBmVrTPpfsUZSv2Y3LL1U: "JupUSD",
};

export type HedgeAssetSymbol = "SOL" | "ETH" | "BTC";

export interface AssetMeta {
  readonly symbol: string;
  readonly coingeckoId: string;
  /** False when the CoinGecko coin id has not been verified against CoinGecko's coin list. */
  readonly coingeckoIdVerified: boolean;
  /** CoinGecko `/derivatives` `index_id` for hedgeable assets, or null for stablecoins. */
  readonly derivativesIndexId: HedgeAssetSymbol | null;
}

// Metadata keyed by SPL token mint address.
export const ASSET_META: Readonly<Record<string, AssetMeta>> = {
  So11111111111111111111111111111111111111112: {
    symbol: "SOL",
    coingeckoId: "solana",
    coingeckoIdVerified: true,
    derivativesIndexId: "SOL",
  },
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": {
    symbol: "ETH",
    coingeckoId: "ethereum",
    coingeckoIdVerified: true,
    derivativesIndexId: "ETH",
  },
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": {
    symbol: "BTC",
    coingeckoId: "bitcoin",
    coingeckoIdVerified: true,
    derivativesIndexId: "BTC",
  },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: {
    symbol: "USDC",
    coingeckoId: "usd-coin",
    coingeckoIdVerified: true,
    derivativesIndexId: null,
  },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: {
    symbol: "USDT",
    coingeckoId: "tether",
    coingeckoIdVerified: true,
    derivativesIndexId: null,
  },
  JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD: {
    symbol: "JupUSD",
    coingeckoId: "jupusd", // unverified
    coingeckoIdVerified: false,
    derivativesIndexId: null,
  },
};

// USD values in Jupiter Perps (aumUsd, guaranteedUsd, globalShortSizes, prices) use 6 decimals.
// Reference: src/constants.ts:66 (USDC_DECIMALS = 6)
export const USD_DECIMALS = 6;

// Reference: src/constants.ts:72 (JLP_DECIMALS = 6)
export const JLP_DECIMALS = 6;

// Reference: src/constants.ts:67 (BPS_POWER = new BN(10_000))
export const BPS_POWER = 10_000n;

// Reference: src/constants.ts:68 (DBPS_POWER = new BN(100_000))
export const DBPS_POWER = 100_000n;

// Reference: src/constants.ts:69 (RATE_POWER = new BN(1_000_000_000))
export const RATE_POWER = 1_000_000_000n;

// Reference: src/constants.ts:70 (DEBT_POWER = RATE_POWER)
export const DEBT_POWER = RATE_POWER;

// Reference: src/constants.ts:71 (BORROW_SIZE_PRECISION = new BN(1000))
export const BORROW_SIZE_PRECISION = 1_000n;

// Reference: src/examples/get-borrow-fee-and-funding-rate.ts:13 (HOURS_IN_A_YEAR = 24 * 365)
export const HOURS_IN_A_YEAR = 24 * 365;
