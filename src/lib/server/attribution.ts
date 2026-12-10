import "server-only";

export const COINGECKO_ATTRIBUTION = {
  text: "Powered by CoinGecko API",
  href: "https://www.coingecko.com/en/api?utm_source=jlphedge&utm_medium=referral",
} as const;

export type Attribution = typeof COINGECKO_ATTRIBUTION;
