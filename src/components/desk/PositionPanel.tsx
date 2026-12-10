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

export type PositionSource = "wallet" | "holders" | "amount";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];

const AMOUNT_PRESETS: Array<{ label: string; value: number }> = [
  { label: "1k", value: 1_000 },
  { label: "10k", value: 10_000 },
  { label: "50k", value: 50_000 },
  { label: "100k", value: 100_000 },
];

const RATIO_PRESETS = [0, 50, 100, 125];

const APR_OPTIONS: Array<{ id: AprSource; label: string; detail: string }> = [
  {
    id: "trailing_30d",
    label: "Last 30 days",
    detail:
      "Each day's fee revenue over that day's pool size, averaged over the past 30 days and annualised. Our calculation from DeFiLlama and CoinGecko data.",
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

function AmountWell({
  inputs,
  onChange,
  model,
}: {
  inputs: DeskInputs;
  onChange: (patch: Partial<DeskInputs>) => void;
  model: DeskModel;
}) {
  const id = useId();
  const [draft, setDraft] = useState(plain(inputs.jlpAmount, inputs.jlpAmount < 100 ? 2 : 0));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(
        Number.isFinite(inputs.jlpAmount)
          ? plain(inputs.jlpAmount, Number.isInteger(inputs.jlpAmount) ? 0 : 2)
          : "",
      );
    }
  }, [inputs.jlpAmount, focused]);

  return (
    <div className={styles.amountWell}>
      <div className={styles.wellTop}>
        <label className={styles.wellLabel} htmlFor={id}>
          JLP to hedge
        </label>
        <span className={styles.wellUsd}>
          {money(model.position.positionUsd.value)} at {money(model.pool.navUsd.value, 4)} NAV
        </span>
      </div>
      <div className={styles.wellInputRow}>
        <span className={styles.tokenPill} aria-hidden="true">
          <span className={styles.tokenDot} />
          JLP
        </span>
        <input
          id={id}
          className={styles.wellInput}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={draft}
          onFocus={() => {
            setFocused(true);
            setDraft(
              Number.isFinite(inputs.jlpAmount)
                ? String(Number(inputs.jlpAmount.toFixed(2)))
                : "",
            );
          }}
          onChange={(e) => {
            const text = e.target.value;
            setDraft(text);
            const n = Number(text.replace(/,/g, ""));
            if (text.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 1_000_000_000) {
              onChange({ jlpAmount: n });
            }
          }}
          onBlur={() => {
            setFocused(false);
            const n = Number(draft.replace(/,/g, ""));
            if (draft.trim() === "" || !Number.isFinite(n)) {
              setDraft(plain(inputs.jlpAmount, Number.isInteger(inputs.jlpAmount) ? 0 : 2));
              return;
            }
            const clamped = Math.min(1_000_000_000, Math.max(0, n));
            onChange({ jlpAmount: clamped });
            setDraft(plain(clamped, Number.isInteger(clamped) ? 0 : 2));
          }}
        />
      </div>
      <div className={styles.presets} role="group" aria-label="Quick JLP amounts">
        {AMOUNT_PRESETS.map((p) => {
          const active = Math.abs(inputs.jlpAmount - p.value) < 0.01;
          return (
            <button
              key={p.label}
              type="button"
              className={styles.chip}
              data-active={active}
              onClick={() => onChange({ jlpAmount: p.value })}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </div>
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
        <div className={styles.walletRow}>
          <span className={styles.walletDot} aria-hidden="true" />
          <p className={styles.walletAddr}>
            Connected as <strong>{shortAddress(owner)}</strong>
            {wallet ? ` in ${wallet.adapter.name}` : ""}
          </p>
        </div>
        {balance.status === "loading" && <p className={shared.hint}>Reading JLP balance</p>}
        {balance.status === "ready" && (
          <p className={styles.walletBal}>
            {balance.uiAmount && balance.uiAmount > 0
              ? `Holds ${plain(balance.uiAmount, 2)} JLP. The amount below now uses it.`
              : "This wallet holds no JLP. Pick a top holder or type an amount."}
            {balance.mode === "fixture" ? " This is an example balance: snapshot mode does not read wallets." : ""}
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
      <div className={styles.walletBox}>
        <p className={shared.hint}>
          No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, then
          reload. Or switch to Top holders or Type it.
        </p>
      </div>
    );
  }

  return (
    <div className={styles.walletBox}>
      <ul className={styles.walletUl}>
        {wallets.map((w) => (
          <li key={w.adapter.name}>
            <button
              type="button"
              className={styles.walletOption}
              disabled={connecting}
              onClick={() => {
                select(w.adapter.name);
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
  if (!data) {
    return (
      <div className={styles.walletBox}>
        <p className={shared.hint}>Loading top holders</p>
      </div>
    );
  }

  return (
    <div className={styles.holdersWrap}>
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
      <p className={styles.holdersAttr}>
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
  source: controlledSource,
  onSourceChange,
  ordersSlot,
  signAction,
  signDetail,
}: {
  model: DeskModel;
  inputs: DeskInputs;
  onChange: (patch: Partial<DeskInputs>) => void;
  source?: PositionSource;
  onSourceChange?: (next: PositionSource) => void;
  ordersSlot?: ReactNode;
  signAction?: ReactNode;
  signDetail?: ReactNode;
}) {
  const [internalSource, setInternalSource] = useState<PositionSource>("amount");
  const source = controlledSource ?? internalSource;
  const setSource = onSourceChange ?? setInternalSource;

  const [holder, setHolder] = useState<string | null>(null);
  const groupId = useId();
  const ratioId = useId();
  const aprId = useId();

  const ratioPct = Math.round(inputs.hedgeRatio * 100);

  const toggleAsset = (symbol: AssetSymbol) => {
    const has = inputs.hedgedAssets.includes(symbol);
    const next = has
      ? inputs.hedgedAssets.filter((a) => a !== symbol)
      : ASSETS.filter((a) => a === symbol || inputs.hedgedAssets.includes(a));
    onChange({ hedgedAssets: next });
  };

  return (
    <section
      id="position-panel"
      tabIndex={-1}
      className={styles.card}
      aria-labelledby={`${groupId}-h`}
    >
      <div className={styles.head}>
        <h2 id={`${groupId}-h`} className={styles.title}>
          Your position
        </h2>
        <span className={styles.capitalPill}>
          {money(model.apy.capitalUsd.value)} capital
        </span>
      </div>

      {/* Source Segmented Tabs */}
      <fieldset className={`${shared.segmented} ${styles.sourceTabs}`}>
        <legend>JLP amount from</legend>
        {(
          [
            ["amount", "Type it"],
            ["wallet", "Wallet"],
            ["holders", "Top holders"],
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

      {/* Source Body */}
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

      {/* Position Input Well (always visible so users see and tweak active JLP size) */}
      <AmountWell inputs={inputs} model={model} onChange={onChange} />

      {/* Hedge Ratio Control */}
      <div className={styles.block}>
        <div className={styles.blockTop}>
          <label className={styles.blockLabel} htmlFor={ratioId}>
            Hedge ratio
          </label>
          <span className={styles.ratioReadout}>{percent(ratioPct, 0)}</span>
        </div>
        <input
          id={ratioId}
          className={styles.range}
          type="range"
          min={0}
          max={150}
          step={1}
          value={ratioPct}
          onChange={(e) => onChange({ hedgeRatio: Number(e.target.value) / 100 })}
          aria-valuetext={`${ratioPct} percent`}
        />
        <div className={styles.presets} role="group" aria-label="Quick hedge ratios">
          {RATIO_PRESETS.map((pct) => (
            <button
              key={pct}
              type="button"
              className={styles.chip}
              data-active={ratioPct === pct}
              onClick={() => onChange({ hedgeRatio: pct / 100 })}
            >
              {pct}%
            </button>
          ))}
        </div>
      </div>

      {/* Assets to Hedge */}
      <fieldset className={styles.assets}>
        <legend className={styles.blockLabel}>Assets to hedge</legend>
        <div className={styles.assetRow}>
          {ASSETS.map((a) => (
            <label key={a} className={styles.asset} data-asset={a}>
              <input
                type="checkbox"
                checked={inputs.hedgedAssets.includes(a)}
                onChange={() => toggleAsset(a)}
              />
              <span>
                <span className={styles.assetDot} aria-hidden="true" />
                {a}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Fee APR Baseline */}
      <div className={styles.aprRow}>
        <label className={styles.blockLabel} htmlFor={aprId}>
          Fee APR baseline
        </label>
        <div className={styles.selectWrap}>
          <select
            id={aprId}
            className={styles.select}
            value={inputs.aprSource}
            onChange={(e) => onChange({ aprSource: e.target.value as AprSource })}
          >
            {APR_OPTIONS.map((o) => {
              const fig = model.pool.apr[o.id];
              return (
                <option key={o.id} value={o.id} disabled={!fig}>
                  {o.label}
                  {fig ? ` (${percent(fig.value, 1)})` : " (Unavailable)"}
                </option>
              );
            })}
          </select>
          <svg
            className={styles.selectChevron}
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3.5 5.25L7 8.75L10.5 5.25"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      {/* Execution Costs Disclosure */}
      <details className={styles.more}>
        <summary className={styles.summary}>
          <span>Execution assumptions</span>
          <span className={styles.summaryMeta}>
            {inputs.leverage}x margin, {inputs.takerFeeBps} bps fee
          </span>
        </summary>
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
          <p className={shared.hint}>
            {APR_OPTIONS.find((o) => o.id === inputs.aprSource)?.detail}
          </p>
        </div>
      </details>

      {/* Embedded Active Short Orders Slip */}
      {ordersSlot ? <div className={styles.ordersWrap}>{ordersSlot}</div> : null}

      {/* Primary Jupiter Lime Sign Action & Verification Detail */}
      {signAction ? <div className={styles.signWrap}>{signAction}</div> : null}
      {signDetail ? <div className={styles.signDetailWrap}>{signDetail}</div> : null}
    </section>
  );
}
