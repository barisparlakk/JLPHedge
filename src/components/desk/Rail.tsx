"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { AprSource, AssetSymbol, DeskInputs, DeskModel } from "../../lib/desk";
import { fetchTopHolders, useJlpBalance, type TopHoldersResponse } from "../../lib/solana-client";
import { COINGECKO_HREF } from "./context";
import { money, percent, plain, shortAddress } from "./fmt";
import { Num } from "./How";
import { TokenIcon } from "./icons";
import { NumberField } from "./NumberField";
import styles from "./Rail.module.css";
import shared from "./shared.module.css";

export type PositionSource = "wallet" | "holders" | "amount";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];

const RATIO_MAX = 150;
const RATIO_STOPS = [0, 50, 100, 150];

const APR_OPTIONS: Array<{ id: AprSource; label: string; short: string; detail: string }> = [
  {
    id: "trailing_30d",
    label: "Last 30 days",
    short: "30-day fees",
    detail:
      "Each day's fee revenue over that day's pool size, averaged over the past 30 days and annualised. Our calculation from DeFiLlama and CoinGecko data.",
  },
  {
    id: "trailing_7d",
    label: "Last 7 days",
    short: "7-day fees",
    detail: "Same calculation over one week. It reacts fast and swings with trading volume.",
  },
  {
    id: "trailing_365d",
    label: "Last 365 days",
    short: "365-day fees",
    detail: "Same calculation over a full year. Slowest to move, closest to a long-run rate.",
  },
  {
    id: "jupiter_weekly",
    label: "Jupiter's published APR",
    short: "Jupiter's APR",
    detail: "The weekly figure Jupiter reports itself. Not recalculated here.",
  },
];

function Amount({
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
    <div className={styles.amount}>
      <label className={shared.label} htmlFor={id}>
        JLP to hedge
      </label>
      <div className={styles.amountRow}>
        <input
          id={id}
          className={styles.amountInput}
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
        <span aria-hidden="true">JLP</span>
      </div>
      <p className={shared.hint}>
        {money(model.position.positionUsd.value)},{" "}
        {percent(model.position.shareOfPoolPct.value, 4)} of the pool
      </p>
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
        <div className={styles.owner}>
          <p>
            <strong>{shortAddress(owner)}</strong>
            {wallet ? ` in ${wallet.adapter.name}` : ""}
          </p>
          <button
            type="button"
            className={shared.linkButton}
            onClick={() => disconnect().catch(() => {})}
          >
            Disconnect
          </button>
        </div>
        {balance.status === "loading" && <p className={shared.hint}>Reading JLP balance</p>}
        {balance.status === "ready" && (
          <p className={shared.hint}>
            {balance.uiAmount && balance.uiAmount > 0
              ? `Holds ${plain(balance.uiAmount, 2)} JLP. The amount above now uses it.`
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
      </div>
    );
  }

  if (wallets.length === 0) {
    return (
      <div className={styles.walletBox}>
        <p className={shared.hint}>
          No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, then
          reload. Or switch to Top holders or Type.
        </p>
      </div>
    );
  }

  return (
    <div className={styles.walletBox}>
      <ul className={styles.wallets}>
        {wallets.map((w) => (
          <li key={w.adapter.name}>
            <button
              type="button"
              className={shared.buttonQuiet}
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
    <div className={styles.walletBox}>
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
              <span>
                {h.rank}. {h.label ?? shortAddress(h.address)}
              </span>
              <strong>{money(h.valueUsd)}</strong>
            </label>
          </li>
        ))}
      </ul>
      <p className={shared.hint}>
        <a href={COINGECKO_HREF} target="_blank" rel="noreferrer">
          Powered by CoinGecko API
        </a>
        {data.mode === "fixture" ? ", from the snapshot." : "."}
      </p>
    </div>
  );
}

/** The order form: how much JLP, how much of it to hedge, what that costs, and the signature. */
export function Rail({
  model,
  inputs,
  onChange,
  source,
  onSourceChange,
  children,
}: {
  model: DeskModel;
  inputs: DeskInputs;
  onChange: (patch: Partial<DeskInputs>) => void;
  source: PositionSource;
  onSourceChange: (next: PositionSource) => void;
  /** The sign button and what it produced. */
  children?: ReactNode;
}) {
  const [holder, setHolder] = useState<string | null>(null);
  const uid = useId();
  const ratioPct = Math.round(inputs.hedgeRatio * 100);
  const { apy } = model;
  const shortUsd = model.ticket.reduce((sum, l) => sum + l.notionalUsd.value, 0);

  const toggleAsset = (symbol: AssetSymbol) => {
    const has = inputs.hedgedAssets.includes(symbol);
    onChange({
      hedgedAssets: ASSETS.filter((a) => (a === symbol ? !has : inputs.hedgedAssets.includes(a))),
    });
  };

  return (
    <section
      id="position-panel"
      tabIndex={-1}
      className={styles.rail}
      aria-labelledby={`${uid}-h`}
    >
      <h2 id={`${uid}-h`} className={shared.srOnly}>
        Your position
      </h2>

      <Amount inputs={inputs} model={model} onChange={onChange} />

      <fieldset className={shared.segmented}>
        <legend>JLP amount from</legend>
        {(
          [
            ["amount", "Type"],
            ["wallet", "Wallet"],
            ["holders", "Top holders"],
          ] as const
        ).map(([id, text]) => (
          <label key={id} className={shared.segment}>
            <input
              type="radio"
              name={`${uid}-source`}
              checked={source === id}
              onChange={() => onSourceChange(id)}
            />
            <span>{text}</span>
          </label>
        ))}
      </fieldset>

      {source === "wallet" && (
        <WalletSource active onAmount={(jlp) => onChange({ jlpAmount: jlp })} />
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

      <div>
        <div className={styles.ratioTop}>
          <label className={shared.label} htmlFor={`${uid}-ratio`}>
            Hedge ratio
          </label>
          <output htmlFor={`${uid}-ratio`}>{percent(ratioPct, 0)}</output>
        </div>
        <input
          id={`${uid}-ratio`}
          className={styles.range}
          style={{ "--at": ratioPct / RATIO_MAX } as CSSProperties}
          type="range"
          min={0}
          max={RATIO_MAX}
          step={1}
          value={ratioPct}
          onChange={(e) => onChange({ hedgeRatio: Number(e.target.value) / 100 })}
          aria-valuetext={`${ratioPct} percent`}
        />
        <div className={styles.stops} role="group" aria-label="Quick hedge ratios">
          {RATIO_STOPS.map((stop) => (
            <button
              key={stop}
              type="button"
              style={{ "--at": stop / RATIO_MAX } as CSSProperties}
              aria-pressed={ratioPct === stop}
              onClick={() => onChange({ hedgeRatio: stop / 100 })}
            >
              {stop}%
            </button>
          ))}
        </div>
      </div>

      <fieldset>
        <legend className={shared.label}>Assets to hedge</legend>
        <div className={styles.assets}>
          {ASSETS.map((a) => (
            <label key={a}>
              <input
                type="checkbox"
                checked={inputs.hedgedAssets.includes(a)}
                onChange={() => toggleAsset(a)}
              />
              <span>
                <TokenIcon symbol={a} size={18} />
                {a}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <details className={styles.more}>
        <summary>
          Assumptions
          <span>
            {APR_OPTIONS.find((o) => o.id === inputs.aprSource)?.short}, {inputs.leverage}x margin
          </span>
        </summary>
        <div className={styles.moreBody}>
          <div className={shared.field}>
            <label className={shared.label} htmlFor={`${uid}-apr`}>
              JLP fee yield from
            </label>
            <select
              id={`${uid}-apr`}
              className={shared.input}
              value={inputs.aprSource}
              onChange={(e) => onChange({ aprSource: e.target.value as AprSource })}
            >
              {APR_OPTIONS.map((o) => {
                const fig = model.pool.apr[o.id];
                return (
                  <option key={o.id} value={o.id} disabled={!fig}>
                    {o.label}
                    {fig ? ` (${percent(fig.value, 1)})` : " (not loaded)"}
                  </option>
                );
              })}
            </select>
          </div>
          <p className={shared.hint}>
            {APR_OPTIONS.find((o) => o.id === inputs.aprSource)?.detail}
          </p>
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
              label="Fee"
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
        </div>
      </details>

      <dl className={styles.sums}>
        <div>
          <dt>Shorts, total</dt>
          <dd>{money(shortUsd)}</dd>
        </div>
        <div>
          <dt>Margin to post</dt>
          <dd>
            <Num figure={apy.marginUsd} text={money(apy.marginUsd.value)} label="margin" />
          </dd>
        </div>
        <div>
          <dt>Capital in use</dt>
          <dd>
            <Num figure={apy.capitalUsd} text={money(apy.capitalUsd.value)} label="capital" />
          </dd>
        </div>
        <div className={styles.total}>
          <dt>Net yield, today's rates</dt>
          <dd>{percent(apy.netApyOnCapitalPct.value, 1)}</dd>
        </div>
      </dl>

      {children}
    </section>
  );
}
