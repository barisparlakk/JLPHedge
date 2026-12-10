"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  SolanaProviders,
  useDevnetMemo,
  useJlpBalance,
  useSignPolicy,
  type HedgePolicy,
} from "../../../lib/solana-client";

const SAMPLE_POLICY: HedgePolicy = {
  v: 1,
  app: "jlphedge",
  createdAt: "2026-12-10T08:00:00.000Z",
  slot: 0,
  navUsd: 10000,
  jlpAmount: 3000,
  hedgeRatio: 1,
  bandPct: 0.05,
  legs: [
    { symbol: "SOL", tokens: 1204.5, venue: "Hyperliquid", contract: "SOL-USD" },
    { symbol: "ETH", tokens: 12.3, venue: "Hyperliquid", contract: "ETH-USD" },
    { symbol: "BTC", tokens: 0.41, venue: "Hyperliquid", contract: "BTC-USD" },
  ],
};

function Inner() {
  const { wallets, wallet, publicKey, connected, connecting, select, connect, disconnect } =
    useWallet();
  const owner = publicKey?.toBase58();
  const jlp = useJlpBalance(owner);
  const policy = useSignPolicy();
  const memo = useDevnetMemo();
  const [solBalance, setSolBalance] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);

  return (
    <main>
      <h1>Wallet debug</h1>

      <h2>Wallets</h2>
      {wallets.length === 0 && <p>No Wallet Standard wallets detected.</p>}
      <ul>
        {wallets.map((w) => (
          <li key={w.adapter.name}>
            <button
              type="button"
              onClick={async () => {
                select(w.adapter.name);
              }}
            >
              {w.adapter.name} ({w.readyState})
            </button>
          </li>
        ))}
      </ul>
      <p>
        Selected: {wallet?.adapter.name ?? "none"} ·{" "}
        {connected ? "connected" : connecting ? "connecting" : "disconnected"}
      </p>
      <button type="button" disabled={!wallet || connected || connecting} onClick={() => connect().catch(() => {})}>
        Connect
      </button>{" "}
      <button type="button" disabled={!connected} onClick={() => disconnect().catch(() => {})}>
        Disconnect
      </button>
      <p>Public key: {owner ?? "-"}</p>

      <h2>JLP balance (mainnet, read-only)</h2>
      <pre>{JSON.stringify({ ...jlp, refresh: undefined }, null, 2)}</pre>

      <h2>Sign sample policy</h2>
      <button type="button" disabled={!connected} onClick={() => policy.sign(SAMPLE_POLICY)}>
        Sign policy
      </button>
      <pre>{JSON.stringify({ ...policy, sign: undefined, reset: undefined }, null, 2)}</pre>

      <h2>Devnet memo</h2>
      <button
        type="button"
        disabled={!publicKey}
        onClick={async () => {
          if (!publicKey) return;
          const r = await memo.airdrop(publicKey);
          setNote(r.ok ? `Airdrop confirmed: ${r.signature}` : `${r.error} (${r.faucetUrl})`);
          setSolBalance(await memo.balance(publicKey).catch(() => null));
        }}
      >
        Airdrop 1 devnet SOL
      </button>{" "}
      <button
        type="button"
        disabled={!publicKey}
        onClick={async () => {
          if (publicKey) setSolBalance(await memo.balance(publicKey).catch(() => null));
        }}
      >
        Refresh devnet balance
      </button>{" "}
      <button
        type="button"
        disabled={!connected || !policy.hash}
        onClick={() => policy.hash && memo.writeMemo(policy.hash)}
      >
        Write memo (needs a signed policy hash)
      </button>
      <p>Devnet balance: {solBalance ?? "-"} SOL</p>
      {note && <p>{note}</p>}
      <pre>
        {JSON.stringify(
          { ...memo, airdrop: undefined, balance: undefined, writeMemo: undefined, reset: undefined },
          null,
          2,
        )}
      </pre>
      {memo.explorerUrl && (
        <p>
          <a href={memo.explorerUrl} target="_blank" rel="noreferrer">
            {memo.explorerUrl}
          </a>
        </p>
      )}
    </main>
  );
}

export function WalletDebug() {
  return (
    <SolanaProviders>
      <Inner />
    </SolanaProviders>
  );
}
