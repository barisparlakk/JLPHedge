import "server-only";

export type SolanaCluster = "mainnet" | "devnet";

export const DEFAULT_SOLANA_MAINNET_RPC_URL =
  "https://api.mainnet-beta.solana.com";
export const DEFAULT_SOLANA_DEVNET_RPC_URL =
  "https://api.devnet.solana.com";

export const FIXTURE_CAPTURED_AT = "2026-12-10T07:53:22Z";

export interface ServerEnv {
  coingeckoApiKey: string | undefined;
  solanaMainnetRpcUrl: string;
  solanaDevnetRpcUrl: string;
  fixtureMode: boolean;
}

export function isFixtureMode(): boolean {
  return process.env.FIXTURE_MODE === "1";
}

export function getCoingeckoApiKey(): string | undefined {
  const key = process.env.COINGECKO_API_KEY?.trim();
  return key && key.length > 0 ? key : undefined;
}

export function getSolanaRpcUrl(cluster: SolanaCluster): string {
  if (cluster === "mainnet") {
    return (
      process.env.SOLANA_MAINNET_RPC_URL?.trim() ||
      DEFAULT_SOLANA_MAINNET_RPC_URL
    );
  }
  return (
    process.env.SOLANA_DEVNET_RPC_URL?.trim() || DEFAULT_SOLANA_DEVNET_RPC_URL
  );
}

export function getServerEnv(): ServerEnv {
  return {
    coingeckoApiKey: getCoingeckoApiKey(),
    solanaMainnetRpcUrl: getSolanaRpcUrl("mainnet"),
    solanaDevnetRpcUrl: getSolanaRpcUrl("devnet"),
    fixtureMode: isFixtureMode(),
  };
}
