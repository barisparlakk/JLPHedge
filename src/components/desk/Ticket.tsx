"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { DeskInputs, DeskModel } from "../../lib/desk";
import { useDevnetMemo, useSignPolicy, type HedgePolicy } from "../../lib/solana-client";
import { Num } from "./How";
import { intervalLabel, money, percent, percentSigned } from "./fmt";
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

function SignAndWrite({ model, inputs }: { model: DeskModel; inputs: DeskInputs }) {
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
  else if (!connected) blocked = "Connect a wallet in Your position to sign.";

  return (
    <div className={styles.sign}>
      <h3 className={shared.h3}>Sign this policy</h3>
      <p className={shared.hint} id={noteId}>
        Signing is free and moves no funds. It proves you chose these legs, at this size, at this
        slot.
      </p>

      <button
        type="button"
        className={shared.button}
        disabled={!canSign || busySign}
        aria-describedby={noteId}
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
      {blocked && <p className={shared.hint}>{blocked}</p>}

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

      <div className={styles.devnet}>
        <h3 className={shared.h3}>Write to devnet</h3>
        <p className={shared.hint}>
          Stores the hash in a memo on Solana devnet so anyone can check it later. It costs a
          fraction of a cent in devnet SOL, which has no value.
        </p>
        <div className={styles.buttons}>
          <button
            type="button"
            className={shared.buttonQuiet}
            disabled={
              !(sign.status === "done" && sign.valid && sign.hash) || busyMemo || !connected
            }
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
              disabled={busyMemo}
              onClick={async () => {
                const r = await memo.airdrop(publicKey);
                if (r.ok) setDevnetSol(await memo.balance(publicKey).catch(() => null));
              }}
            >
              {memo.status === "airdropping" ? "Requesting devnet SOL" : "Get 1 devnet SOL"}
            </button>
          )}
        </div>
        {!(sign.status === "done" && sign.valid) && (
          <p className={shared.hint}>Sign the policy first.</p>
        )}
        {devnetSol !== null && (
          <p className={shared.hint}>Devnet balance: {devnetSol.toFixed(3)} SOL.</p>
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
              View the transaction on Solana Explorer
            </a>
          </p>
        )}
      </div>
    </div>
  );
}

export function Ticket({ model, inputs }: { model: DeskModel; inputs: DeskInputs }) {
  const apy = model.apy;
  const headingId = useId();
  const delta = apy.netApyOnCapitalPct.value - apy.unhedgedApyPct.value;

  return (
    <section className={shared.section} aria-labelledby={headingId}>
      <h2 id={headingId} className={shared.h2}>
        Hedge ticket
      </h2>

      {model.ticket.length === 0 ? (
        <p className={shared.lede}>No assets are selected, so there is nothing to short.</p>
      ) : (
        <ul className={styles.legs}>
          {model.ticket.map((l) => (
            <li key={l.symbol} className={styles.leg}>
              <p className={styles.legText}>
                <Num figure={l.tokens} text={l.text} label={`${l.symbol} short size`} />
              </p>
              <dl className={styles.legFacts}>
                <div>
                  <dt>Notional</dt>
                  <dd>{money(l.notionalUsd.value)}</dd>
                </div>
                <div>
                  <dt>Margin at {inputs.leverage}x</dt>
                  <dd>
                    <Num
                      figure={l.marginUsd}
                      text={money(l.marginUsd.value)}
                      label={`${l.symbol} margin`}
                    />
                  </dd>
                </div>
                <div>
                  <dt>Funding APR</dt>
                  <dd>
                    <Num
                      figure={l.fundingAprPct}
                      text={percentSigned(l.fundingAprPct.value)}
                      label={`${l.symbol} funding`}
                    />
                  </dd>
                </div>
                <div>
                  <dt>Funding paid every</dt>
                  <dd>
                    {l.venue
                      ? intervalLabel({
                          hours: l.intervalHours,
                          verified: l.intervalVerified,
                          assumed: l.intervalAssumed,
                        })
                      : "No venue"}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.yield}>
        <h3 className={shared.h3}>Net yield after funding</h3>
        <dl className={styles.yieldGrid}>
          <div>
            <dt>On capital, margin included</dt>
            <dd className={styles.big}>
              <Num
                figure={apy.netApyOnCapitalPct}
                text={percent(apy.netApyOnCapitalPct.value, 1)}
                label="net yield on capital"
              />
            </dd>
          </div>
          <div>
            <dt>On the JLP position alone</dt>
            <dd className={styles.big}>
              <Num
                figure={apy.netApyOnPositionPct}
                text={percent(apy.netApyOnPositionPct.value, 1)}
                label="net yield on position"
              />
            </dd>
          </div>
          <div>
            <dt>Unhedged, for comparison</dt>
            <dd className={styles.big}>{percent(apy.unhedgedApyPct.value, 1)}</dd>
          </div>
        </dl>
        <dl className={styles.breakdown}>
          <div>
            <dt>JLP fees, per year</dt>
            <dd>
              <Num figure={apy.jlpYieldUsd} text={money(apy.jlpYieldUsd.value)} label="JLP yield" />
            </dd>
          </div>
          <div>
            <dt>Funding, per year</dt>
            <dd>
              <Num figure={apy.fundingUsd} text={money(apy.fundingUsd.value)} label="funding" />
            </dd>
          </div>
          <div>
            <dt>Trading costs, per year</dt>
            <dd>
              <Num
                figure={apy.tradingCostUsd}
                text={money(-apy.tradingCostUsd.value)}
                label="trading cost"
              />
            </dd>
          </div>
          <div>
            <dt>Net, per year</dt>
            <dd>
              <Num figure={apy.netUsd} text={money(apy.netUsd.value)} label="net return" />
            </dd>
          </div>
        </dl>
        <p className={shared.note}>
          {delta >= 0
            ? `The hedge adds ${percent(delta, 1)} a year on capital compared with holding JLP unhedged, `
            : `The hedge costs ${percent(-delta, 1)} a year on capital compared with holding JLP unhedged, `}
          and removes the price risk. Funding is today's rate; it changes.
        </p>
      </div>

      <SignAndWrite model={model} inputs={inputs} />
    </section>
  );
}
