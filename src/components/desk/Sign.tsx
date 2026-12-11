"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { DeskInputs, DeskModel } from "../../lib/desk";
import { useDevnetMemo, useSignPolicy, type HedgePolicy } from "../../lib/solana-client";
import { shortAddress } from "./fmt";
import shared from "./shared.module.css";
import styles from "./Sign.module.css";

function buildPolicy(model: DeskModel, inputs: DeskInputs): HedgePolicy {
  return {
    v: 1,
    app: "jlphedge",
    createdAt: new Date().toISOString(),
    slot: model.meta.slot,
    navUsd: model.pool.navUsd.value,
    jlpAmount: inputs.jlpAmount,
    hedgeRatio: inputs.hedgeRatio,
    bandPct: inputs.bandPct,
    legs: model.ticket.map((l) => ({
      symbol: l.symbol,
      tokens: l.tokens.value,
      venue: l.venue,
      contract: l.contract,
    })),
  };
}

/** What a signature commits to. When any of it changes, an old signature no longer describes the ticket. */
function policyKey(model: DeskModel, inputs: DeskInputs): string {
  const p = buildPolicy(model, inputs);
  return JSON.stringify({ ...p, createdAt: undefined });
}

export type Signer = ReturnType<typeof useSigner>;

/** Signing and devnet state for one ticket. The button and its results can then sit in different places. */
export function useSigner(model: DeskModel, inputs: DeskInputs) {
  const { connected, publicKey } = useWallet();
  const sign = useSignPolicy();
  const memo = useDevnetMemo();
  const key = useMemo(() => policyKey(model, inputs), [model, inputs]);
  const lastKey = useRef(key);
  const [devnetSol, setDevnetSol] = useState<number | null>(null);
  const noteId = useId();

  const { reset: resetSign } = sign;
  const { reset: resetMemo } = memo;
  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      resetSign();
      resetMemo();
    }
  }, [key, resetSign, resetMemo]);

  const missingVenue = model.ticket.some((l) => l.venue === "");
  const noLegs = model.ticket.length === 0;
  const canSign = connected && !missingVenue && !noLegs && inputs.jlpAmount > 0;
  const busySign = sign.status === "signing" || sign.status === "verifying";
  const busyMemo = !["idle", "confirmed", "error"].includes(memo.status);

  let blocked: string | null = null;
  if (noLegs) blocked = "Choose at least one asset to hedge.";
  else if (missingVenue) blocked = "No venue data loaded, so the legs have no venue to sign.";
  else if (inputs.jlpAmount <= 0) blocked = "Enter a JLP amount above zero.";

  return {
    model,
    inputs,
    connected,
    publicKey,
    sign,
    memo,
    devnetSol,
    setDevnetSol,
    noteId,
    canSign,
    busySign,
    busyMemo,
    blocked,
  };
}

/** The main action: sign the hedge as it stands, or connect a wallet first. */
export function SignButton({ s, onConnect }: { s: Signer; onConnect: () => void }) {
  const { sign, memo, model, inputs } = s;
  const mustConnect = !s.connected && !s.blocked;
  return (
    <div className={styles.sign}>
      <button
        type="button"
        className={`${shared.button} ${styles.signButton}`}
        disabled={(!s.canSign && !mustConnect) || s.busySign}
        aria-describedby={s.noteId}
        onClick={() => {
          if (mustConnect) {
            onConnect();
            return;
          }
          memo.reset();
          void sign.sign(buildPolicy(model, inputs));
        }}
      >
        {mustConnect
          ? "Connect wallet to sign"
          : sign.status === "signing"
            ? "Waiting for your wallet"
            : sign.status === "verifying"
              ? "Verifying signature"
              : "Sign this policy"}
      </button>
      <p className={shared.hint} id={s.noteId}>
        Signing is free and moves no funds.
        {s.blocked ? ` ${s.blocked}` : ""}
        <span className={shared.srOnly}>
          {" "}
          It proves you chose these legs, at this size, at this slot.
        </span>
      </p>
    </div>
  );
}

function renderFaucetMessage(message: string, faucetUrl: string): ReactNode {
  const token = "faucet.solana.com";
  const idx = message.indexOf(token);
  if (idx === -1) return message;
  return (
    <>
      {message.slice(0, idx)}
      <a href={faucetUrl} target="_blank" rel="noreferrer">
        {token}
      </a>
      {message.slice(idx + token.length)}
    </>
  );
}

/** What signing produced, and the optional devnet memo flow. */
export function SignDetail({ s }: { s: Signer }) {
  const { sign, memo, publicKey, connected } = s;
  const signed = sign.status === "done" && Boolean(sign.valid) && Boolean(sign.hash);
  const [copiedAddress, setCopiedAddress] = useState(false);
  const address = publicKey?.toBase58() ?? null;
  const box = useRef<HTMLDivElement>(null);

  /* The result appears under the button, often below the fold. */
  useEffect(() => {
    if (sign.status === "done" || sign.status === "error") {
      box.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [sign.status]);

  const copyAddress = () => {
    if (!address || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(address).then(() => {
      setCopiedAddress(true);
      window.setTimeout(() => setCopiedAddress(false), 1800);
    });
  };

  return (
    <div ref={box} className={styles.detail}>
      {sign.status === "error" && sign.error && (
        <p className={styles.bad} role="alert">
          {sign.error}.
        </p>
      )}
      {sign.status === "done" && sign.hash && (
        <div className={styles.result} role="status">
          <p className={sign.valid ? styles.good : styles.bad}>
            {sign.valid ? "Signature verified" : "Signature did not verify"}
          </p>
          <p className={shared.hint}>Policy hash (SHA-256)</p>
          <p className={styles.hash}>{sign.hash}</p>
        </div>
      )}

      <details className={styles.devnet} key={signed ? "signed" : "unsigned"} open={signed}>
        <summary>Write to devnet memo</summary>
        <div className={styles.devnetBody}>
          <p className={shared.hint}>
            Stores the policy hash in an SPL Memo on Solana devnet so anyone can verify it later.
            Needs a little free devnet SOL from{" "}
            <a href={memo.faucetUrl} target="_blank" rel="noreferrer">
              faucet.solana.com
            </a>
            .
          </p>
          {address && (
            <div className={styles.address}>
              <span title={address}>
                Wallet: <strong>{shortAddress(address)}</strong>
              </span>
              <button
                type="button"
                className={shared.linkButton}
                onClick={copyAddress}
              >
                {copiedAddress ? "Copied" : "Copy address"}
              </button>
            </div>
          )}
          <div className={styles.buttons}>
            <button
              type="button"
              className={shared.buttonQuiet}
              disabled={!signed || s.busyMemo || !connected}
              onClick={async () => {
                if (!sign.hash) return;
                await memo.writeMemo(sign.hash);
                if (publicKey) {
                  s.setDevnetSol(await memo.balance(publicKey).catch(() => null));
                }
              }}
            >
              {memo.status === "building" || memo.status === "signing" || memo.status === "sending"
                ? "Writing to devnet"
                : memo.status === "confirming"
                  ? "Confirming"
                  : "Write to devnet"}
            </button>
            {publicKey && (
              <button
                type="button"
                className={shared.buttonQuiet}
                disabled={s.busyMemo}
                onClick={async () => {
                  const r = await memo.airdrop(publicKey);
                  if (r.ok) s.setDevnetSol(await memo.balance(publicKey).catch(() => null));
                }}
              >
                {memo.status === "airdropping" ? "Requesting devnet SOL" : "Get 1 devnet SOL"}
              </button>
            )}
          </div>
          {!signed && <p className={shared.hint}>Sign the policy first.</p>}
          {s.devnetSol !== null && (
            <p className={shared.hint}>Devnet balance: {s.devnetSol.toFixed(3)} SOL.</p>
          )}
          {memo.status === "error" && memo.error && (
            <p className={styles.bad} role="alert">
              {renderFaucetMessage(memo.error, memo.faucetUrl)}
            </p>
          )}
          {memo.status === "confirmed" && memo.explorerUrl && (
            <p className={styles.good} role="status">
              Written to devnet.{" "}
              <a href={memo.explorerUrl} target="_blank" rel="noreferrer">
                View on Solana Explorer
              </a>
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
