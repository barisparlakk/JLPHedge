import "server-only";

export const COINGECKO_ATTRIBUTION = {
  text: "Data provided by CoinGecko",
  href: "https://www.coingecko.com/en/api?utm_source=jlphedge&utm_medium=referral",
} as const;

export type Attribution = typeof COINGECKO_ATTRIBUTION;
