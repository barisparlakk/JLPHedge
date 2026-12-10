"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { DeskInputs, DeskModel } from "../../lib/desk";
import { useDevnetMemo, useSignPolicy, type HedgePolicy } from "../../lib/solana-client";
import { Num } from "./How";
import { money, moneySigned, percent } from "./fmt";
import shared from "./shared.module.css";
import styles from "./Ticket.module.css";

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
    legs: model.ticket.map((l) => ({ symbol: l.symbol, tokens: l.tokens.value, venue: l.venue })),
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
  else if (!connected) blocked = "Switch to Wallet tab to connect and sign.";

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

/** Primary full-width Jupiter Lime CTA for signing the active hedge policy. */
export function SignButton({ s }: { s: Signer }) {
  const { sign, memo, model, inputs } = s;
  return (
    <div className={styles.signMain}>
      <button
        type="button"
        className={`${shared.button} ${styles.signButton}`}
        disabled={!s.canSign || s.busySign}
        aria-describedby={s.noteId}
        onClick={() => {
          memo.reset();
          void sign.sign(buildPolicy(model, inputs));
        }}
      >
        {sign.status === "signing"
          ? "Waiting for your wallet"
          : sign.status === "verifying"
            ? "Verifying signature"
            : "Sign this policy"}
      </button>
      <p className={styles.signNote} id={s.noteId}>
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

/** What signing produced, and the optional devnet memo flow. */
export function SignDetail({ s }: { s: Signer }) {
  const { sign, memo, publicKey, connected } = s;
  const signed = sign.status === "done" && Boolean(sign.valid) && Boolean(sign.hash);
  return (
    <div className={styles.detailBox}>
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
        <summary className={styles.devnetSummary}>Write to devnet memo</summary>
        <div className={styles.devnetBody}>
          <p className={shared.hint}>
            Stores the policy hash in an SPL Memo on Solana devnet so anyone can verify it later.
            Costs a fraction of a cent in devnet SOL.
          </p>
          <div className={styles.buttons}>
            <button
              type="button"
              className={shared.buttonQuiet}
              disabled={!signed || s.busyMemo || !connected}
              onClick={() => sign.hash && void memo.writeMemo(sign.hash)}
            >
              {memo.status === "building" || memo.status === "signing" || memo.status === "sending"
                ? "Writing to devnet"
                : memo.status === "confirming"
                  ? "Confirming"
                  : "Write to devnet"}
            </button>
            {memo.faucetUrl && publicKey && (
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
              {memo.error}{" "}
              {memo.faucetUrl && (
                <a href={memo.faucetUrl} target="_blank" rel="noreferrer">
                  Open the devnet faucet
                </a>
              )}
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

/** Button and results together, for places that don't need to split them. */
export function SignPolicy({ model, inputs }: { model: DeskModel; inputs: DeskInputs }): ReactNode {
  const s = useSigner(model, inputs);
  return (
    <>
      <SignButton s={s} />
      <SignDetail s={s} />
    </>
  );
}

/** Card 2: Compact DeFi APY breakdown financial ledger. */
export function Ticket({ model, inputs }: { model: DeskModel; inputs?: DeskInputs }) {
  const apy = model.apy;
  const headingId = useId();
  const delta = apy.netApyOnCapitalPct.value - apy.unhedgedApyPct.value;
  const leverage = inputs?.leverage ?? 3;
  const posUsd = model.position.positionUsd.value || 1;
  const fundingPct = (apy.fundingUsd.value / posUsd) * 100;
  const costPct = (apy.tradingCostUsd.value / posUsd) * 100;

  return (
    <section className={shared.card} aria-labelledby={headingId}>
      <div className={shared.cardHead}>
        <h2 id={headingId} className={shared.h2}>
          Net yield, line by line
        </h2>
        <span className={styles.capNote}>
          {money(apy.capitalUsd.value)} deployed ({money(model.position.positionUsd.value)} JLP +{" "}
          {money(apy.marginUsd.value)} margin at {leverage}x)
        </span>
      </div>

      <div className={styles.summaryStrip}>
        <div className={`${styles.summaryTile} ${styles.summaryAccent}`}>
          <span className={styles.tileLabel}>On capital, margin included</span>
          <span className={styles.tileValAccent}>
            <Num
              figure={apy.netApyOnCapitalPct}
              text={percent(apy.netApyOnCapitalPct.value, 1)}
              label="net yield on capital"
            />
          </span>
        </div>
        <div className={styles.summaryTile}>
          <span className={styles.tileLabel}>On JLP position alone</span>
          <span className={styles.tileVal}>
            <Num
              figure={apy.netApyOnPositionPct}
              text={percent(apy.netApyOnPositionPct.value, 1)}
              label="net yield on position"
            />
          </span>
        </div>
        <div className={styles.summaryTile}>
          <span className={styles.tileLabel}>Unhedged JLP baseline</span>
          <span className={styles.tileValMuted}>{percent(apy.unhedgedApyPct.value, 1)}</span>
        </div>
      </div>

      <div className={styles.ledger}>
        <div className={styles.ledgerRow}>
          <span className={styles.ledgerKey}>Gross JLP fee yield, per year</span>
          <span className={`${styles.ledgerPct} ${styles.colPct}`}>
            {percent(apy.unhedgedApyPct.value, 1)}
          </span>
          <span className={styles.ledgerUsd}>
            <Num figure={apy.jlpYieldUsd} text={money(apy.jlpYieldUsd.value)} label="JLP yield" />
          </span>
        </div>
        <div className={styles.ledgerRow}>
          <span className={styles.ledgerKey}>Weighted short funding, per year</span>
          <span
            className={`${apy.fundingUsd.value >= 0 ? styles.ledgerPos : styles.ledgerNeg} ${styles.colPct}`}
          >
            {apy.fundingUsd.value >= 0 ? `+${percent(fundingPct, 1)}` : percent(fundingPct, 1)}
          </span>
          <span className={apy.fundingUsd.value >= 0 ? styles.ledgerPos : styles.ledgerNeg}>
            <Num
              figure={apy.fundingUsd}
              text={moneySigned(apy.fundingUsd.value)}
              label="funding"
            />
          </span>
        </div>
        <div className={styles.ledgerRow}>
          <span className={styles.ledgerKey}>Rebalance and execution drag, per year</span>
          <span className={`${styles.ledgerNeg} ${styles.colPct}`}>−{percent(costPct, 2)}</span>
          <span className={styles.ledgerNeg}>
            <Num
              figure={apy.tradingCostUsd}
              text={money(-apy.tradingCostUsd.value)}
              label="trading cost"
            />
          </span>
        </div>
        <div className={styles.ledgerRow}>
          <span className={styles.ledgerKey}>Capital efficiency at {leverage}x margin</span>
          <span className={`${styles.ledgerMuted} ${styles.colPct}`}>
            {percent((model.position.positionUsd.value / Math.max(1, apy.capitalUsd.value)) * 100, 1)}{" "}
            in JLP
          </span>
          <span className={styles.ledgerMuted}>
            {money(apy.marginUsd.value)} margin locked
          </span>
        </div>
        <div className={`${styles.ledgerRow} ${styles.ledgerTotal}`}>
          <span className={styles.ledgerTotalKey}>Net yield on capital, per year</span>
          <span className={`${styles.ledgerTotalVal} ${styles.colPct}`}>
            {percent(apy.netApyOnCapitalPct.value, 1)}
          </span>
          <span className={styles.ledgerTotalVal}>
            <Num figure={apy.netUsd} text={money(apy.netUsd.value)} label="net return" />
          </span>
        </div>
      </div>

      <p className={shared.note}>
        {delta >= 0
          ? `The hedge adds ${percent(delta, 1)} a year on capital compared with holding JLP unhedged, `
          : `The hedge costs ${percent(-delta, 1)} a year on capital compared with holding JLP unhedged, `}
        and removes the price risk. Funding is today's rate; it changes.
      </p>
    </section>
  );
}
