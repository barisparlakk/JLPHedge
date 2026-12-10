"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { AprSource, AssetSymbol, DeskInputs, DeskModel } from "../../lib/desk";
import { fetchTopHolders, useJlpBalance, type TopHoldersResponse } from "../../lib/solana-client";
import { COINGECKO_HREF } from "./context";
import { money, percent, plain, shortAddress } from "./fmt";
import { NumberField } from "./NumberField";
import styles from "./PositionPanel.module.css";
import shared from "./shared.module.css";

type Source = "wallet" | "holders" | "amount";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];

const APR_OPTIONS: Array<{ id: AprSource; label: string; detail: string }> = [
  {
    id: "trailing_30d",
    label: "Last 30 days",
    detail:
      "Daily fee revenue for the past 30 days, annualised on today's pool size. Our calculation from DeFiLlama data.",
  },
  {
    id: "trailing_7d",
    label: "Last 7 days",
    detail: "Same calculation over one week. It reacts fast and swings with trading volume.",
  },
  {
    id: "trailing_365d",
    label: "Last 365 days",
    detail: "Same calculation over a full year. Slowest to move, closest to a long-run rate.",
  },
  {
    id: "jupiter_weekly",
    label: "Jupiter's published APR",
    detail: "The weekly figure Jupiter reports itself. Not recalculated here.",
  },
];

function AmountSource({
  inputs,
  onChange,
  model,
}: {
  inputs: DeskInputs;
  onChange: (patch: Partial<DeskInputs>) => void;
  model: DeskModel;
}) {
  return (
    <NumberField
      label="JLP to hedge"
      value={inputs.jlpAmount}
      min={0}
      max={1_000_000_000}
      decimals={2}
      onCommit={(n) => onChange({ jlpAmount: n })}
      hint={`Worth ${money(model.position.positionUsd.value)} at today's NAV of ${money(model.pool.navUsd.value, 4)}.`}
    />
  );
}

function WalletSource({ onAmount, active }: { onAmount: (jlp: number) => void; active: boolean }) {
  const { wallets, wallet, publicKey, connected, connecting, select, connect, disconnect } =
    useWallet();
  const owner = publicKey?.toBase58();
  const balance = useJlpBalance(active ? owner : undefined);
  const applied = useRef<string | null>(null);

  useEffect(() => {
    if (!active || balance.status !== "ready" || balance.uiAmount === null) return;
    const key = `${owner}:${balance.uiAmount}`;
    if (applied.current === key) return;
    applied.current = key;
    if (balance.uiAmount > 0) onAmount(balance.uiAmount);
  }, [active, balance.status, balance.uiAmount, owner, onAmount]);

  if (connected && owner) {
    return (
      <div className={styles.walletBox}>
        <p>
          Connected as <strong>{shortAddress(owner)}</strong>
          {wallet ? ` in ${wallet.adapter.name}` : ""}.
        </p>
        {balance.status === "loading" && <p className={shared.hint}>Reading JLP balance</p>}
        {balance.status === "ready" && (
          <p>
            {balance.uiAmount && balance.uiAmount > 0
              ? `Holds ${plain(balance.uiAmount, 2)} JLP. The amount below now uses it.`
              : "This wallet holds no JLP. Pick a top holder or type an amount."}
            {balance.mode === "fixture" ? " Balance is from the snapshot." : ""}
          </p>
        )}
        {balance.status === "error" && (
          <div className={shared.error} role="alert">
            <span>
              <strong>Balance not loaded.</strong> {balance.error}
            </span>
            <button type="button" className={shared.buttonQuiet} onClick={balance.refresh}>
              Try again
            </button>
          </div>
        )}
        <button
          type="button"
          className={shared.buttonQuiet}
          onClick={() => disconnect().catch(() => {})}
        >
          Disconnect
        </button>
      </div>
    );
  }

  if (wallets.length === 0) {
    return (
      <p className={shared.hint}>
        No Solana wallet found in this browser. Install one that supports the Wallet Standard, such
        as Phantom, Solflare or Backpack, then reload. Or use a top holder or type an amount.
      </p>
    );
  }

  return (
    <div className={styles.walletList}>
      <ul className={styles.walletUl}>
        {wallets.map((w) => (
          <li key={w.adapter.name}>
            <button
              type="button"
              className={shared.buttonQuiet}
              disabled={connecting}
              onClick={() => {
                select(w.adapter.name);
                // autoConnect connects once the wallet is selected; this covers wallets that are already selected.
                if (wallet?.adapter.name === w.adapter.name) connect().catch(() => {});
              }}
            >
              {connecting && wallet?.adapter.name === w.adapter.name
                ? `Connecting to ${w.adapter.name}`
                : `Connect ${w.adapter.name}`}
            </button>
          </li>
        ))}
      </ul>
      <p className={shared.hint}>
        Connecting reads your JLP balance. It does not ask for any transaction.
      </p>
    </div>
  );
}

function HoldersSource({
  onPick,
  selected,
  active,
}: {
  onPick: (jlp: number, address: string) => void;
  selected: string | null;
  active: boolean;
}) {
  const [data, setData] = useState<TopHoldersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!active) return;
    const ctl = new AbortController();
    setError(null);
    fetchTopHolders(ctl.signal)
      .then(setData)
      .catch((e: unknown) => {
        if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : "The request failed");
      });
    return () => ctl.abort();
  }, [active, tick]);

  if (error) {
    return (
      <div className={shared.error} role="alert">
        <span>
          <strong>Top holders did not load.</strong> {error}
        </span>
        <button type="button" className={shared.buttonQuiet} onClick={() => setTick((t) => t + 1)}>
          Try again
        </button>
      </div>
    );
  }
  if (!data) return <p className={shared.hint}>Loading top holders</p>;

  return (
    <div>
      <ul className={styles.holders} role="radiogroup" aria-label="Top JLP holders">
        {data.holders.map((h) => (
          <li key={h.address}>
            <label className={styles.holder} data-selected={selected === h.address}>
              <input
                type="radio"
                name="holder"
                checked={selected === h.address}
                onChange={() => onPick(h.jlp, h.address)}
              />
              <span className={styles.rank}>#{h.rank}</span>
              <span className={styles.holderName}>{h.label ?? shortAddress(h.address)}</span>
              <span className={styles.holderValue}>{money(h.valueUsd)}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className={shared.attribution}>
        <a href={COINGECKO_HREF} target="_blank" rel="noreferrer">
          Data provided by CoinGecko
        </a>
        {data.mode === "fixture" ? ", from the snapshot." : "."}
      </p>
    </div>
  );
}

export function PositionPanel({
  model,
  inputs,
  onChange,
  signAction,
  signDetail,
}: {
  model: DeskModel;
  inputs: DeskInputs;
  onChange: (patch: Partial<DeskInputs>) => void;
  signAction?: ReactNode;
  signDetail?: ReactNode;
}) {
  const [source, setSource] = useState<Source>("amount");
  const [holder, setHolder] = useState<string | null>(null);
  const groupId = useId();
  const ratioId = useId();

  const toggleAsset = (symbol: AssetSymbol) => {
    const has = inputs.hedgedAssets.includes(symbol);
    const next = has
      ? inputs.hedgedAssets.filter((a) => a !== symbol)
      : ASSETS.filter((a) => a === symbol || inputs.hedgedAssets.includes(a));
    onChange({ hedgedAssets: next });
  };

  return (
    <section className={styles.controls} aria-labelledby={`${groupId}-h`}>
      <h2 id={`${groupId}-h`} className={shared.srOnly}>
        Your position
      </h2>

      <div className={styles.row}>
        <fieldset className={`${shared.segmented} ${styles.source}`}>
          <legend>JLP amount from</legend>
          {(
            [
              ["wallet", "Wallet"],
              ["holders", "Top holders"],
              ["amount", "Type it"],
            ] as const
          ).map(([id, text]) => (
            <label key={id} className={shared.segment}>
              <input
                type="radio"
                name={`${groupId}-source`}
                checked={source === id}
                onChange={() => setSource(id)}
              />
              <span>{text}</span>
            </label>
          ))}
        </fieldset>

        <div className={styles.amount}>
          <AmountSource inputs={inputs} model={model} onChange={onChange} />
        </div>

        <div className={`${shared.field} ${styles.ratioField}`}>
          <label className={shared.label} htmlFor={ratioId}>
            Hedge ratio ({percent(inputs.hedgeRatio * 100, 0)})
          </label>
          <div className={styles.ratio}>
            <input
              id={ratioId}
              className={styles.range}
              type="range"
              min={0}
              max={150}
              step={1}
              value={Math.round(inputs.hedgeRatio * 100)}
              onChange={(e) => onChange({ hedgeRatio: Number(e.target.value) / 100 })}
              aria-valuetext={`${Math.round(inputs.hedgeRatio * 100)} percent`}
            />
            <div className={styles.ratioNumber}>
              <NumberField
                label="Hedge ratio"
                suffix="%"
                value={Math.round(inputs.hedgeRatio * 100)}
                min={0}
                max={150}
                onCommit={(n) => onChange({ hedgeRatio: n / 100 })}
              />
            </div>
          </div>
          <span className={shared.hint}>
            100% offsets the pool's net delta. Above that you end up net short.
          </span>
        </div>

        <fieldset className={styles.assets}>
          <legend className={shared.label}>Assets to hedge</legend>
          <div className={styles.assetRow}>
            {ASSETS.map((a) => (
              <label key={a} className={styles.asset} data-asset={a}>
                <input
                  type="checkbox"
                  checked={inputs.hedgedAssets.includes(a)}
                  onChange={() => toggleAsset(a)}
                />
                <span>{a}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {signAction ? <div className={styles.signCell}>{signAction}</div> : null}

        {source !== "amount" && (
          <div className={`${styles.sourceBody} ${styles.full}`}>
            {source === "wallet" && (
              <WalletSource
                active
                onAmount={(jlp) => {
                  onChange({ jlpAmount: jlp });
                }}
              />
            )}
            {source === "holders" && (
              <HoldersSource
                active
                selected={holder}
                onPick={(jlp, address) => {
                  setHolder(address);
                  onChange({ jlpAmount: jlp });
                }}
              />
            )}
          </div>
        )}


        <div className={styles.extras}>
        {signDetail}
        <details className={styles.more}>
          <summary className={styles.summary}>Costs and yield source</summary>
          <div className={styles.moreBody}>
            <div className={styles.three}>
              <NumberField
                label="Leverage"
                suffix="x"
                value={inputs.leverage}
                min={1}
                max={20}
                decimals={1}
                onCommit={(n) => onChange({ leverage: n })}
              />
              <NumberField
                label="Taker fee"
                suffix="bps"
                value={inputs.takerFeeBps}
                min={0}
                max={100}
                decimals={1}
                onCommit={(n) => onChange({ takerFeeBps: n })}
              />
              <NumberField
                label="Slippage"
                suffix="bps"
                value={inputs.slippageBps}
                min={0}
                max={200}
                decimals={1}
                onCommit={(n) => onChange({ slippageBps: n })}
              />
            </div>

            <fieldset className={styles.apr}>
              <legend className={shared.label}>Where the JLP yield comes from</legend>
              <div className={styles.aprGrid}>
                {APR_OPTIONS.map((o) => {
                  const fig = model.pool.apr[o.id];
                  return (
                    <label key={o.id} className={styles.aprOption} data-disabled={!fig}>
                      <input
                        type="radio"
                        name={`${groupId}-apr`}
                        checked={inputs.aprSource === o.id}
                        disabled={!fig}
                        onChange={() => onChange({ aprSource: o.id })}
                      />
                      <span className={styles.aprChip}>
                        <span>{o.label}</span>
                        <span className={shared.num}>
                          {fig ? percent(fig.value, 1) : "Unavailable"}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className={shared.hint} aria-live="polite">
                {APR_OPTIONS.find((o) => o.id === inputs.aprSource)?.detail}
              </p>
            </fieldset>
          </div>
        </details>
        </div>
      </div>
    </section>
  );
}
