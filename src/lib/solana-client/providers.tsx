"use client";

import { useMemo, type ReactNode } from "react";
import { Connection } from "@solana/web3.js";
import type { Adapter } from "@solana/wallet-adapter-base";
import {
  ConnectionProvider,
  WalletProvider,
} from "@solana/wallet-adapter-react";

// Wallet Standard wallets are detected by the provider itself, so no adapters are bundled.
const NO_ADAPTERS: Adapter[] = [];
const SSR_ORIGIN = "http://localhost:3000";

function rpcEndpoint(cluster: "mainnet" | "devnet"): string {
  const origin =
    typeof window !== "undefined" ? window.location.origin : SSR_ORIGIN;
  return `${origin}/api/rpc/${cluster}`;
}

function onWalletError(error: Error): void {
  console.warn("[wallet]", error.name, error.message);
}

export function SolanaProviders({ children }: { children: ReactNode }) {
  const endpoint = useMemo(() => rpcEndpoint("mainnet"), []);
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={NO_ADAPTERS} autoConnect onError={onWalletError}>
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}

export function useDevnetConnection(): Connection {
  return useMemo(
    () => new Connection(rpcEndpoint("devnet"), "confirmed"),
    [],
  );
}
