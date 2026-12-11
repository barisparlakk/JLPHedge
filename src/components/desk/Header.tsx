"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useState } from "react";
import type { DeskModel } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { agoLabel, dateLabel, money, moneyCompact, percentSigned, plain, shortAddress } from "./fmt";
import { Num } from "./How";
import { Mark } from "./icons";
import styles from "./Header.module.css";

function Updated({ at }: { at: number | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (at === null || now === null) return null;
  return <>, updated {agoLabel(now - at)}</>;
}

export function Header({
  model,
  fetchedAt,
  refreshing,
  onRefresh,
  onConnectClick,
}: {
  model: DeskModel | null;
  fetchedAt: number | null;
  refreshing: boolean;
  onRefresh: () => void;
  onConnectClick?: () => void;
}) {
  const { connected, publicKey } = useWallet();
  const owner = publicKey?.toBase58();
  const cg = model?.sources.find((s) => s.provider === "CoinGecko" && s.attribution)
    ?.attribution ?? {
    text: "Powered by CoinGecko API",
    href: COINGECKO_HREF,
  };
  const pool = model?.pool;

  return (
    <header className={styles.bar} data-surface="cobalt">
      <a href="/" className={styles.brand}>
        <Mark />
        JLPHedge
      </a>

      {pool && model && (
        <dl className={styles.market}>
          <div>
            <dt>JLP, pool value</dt>
            <dd>
              <Num figure={pool.navUsd} text={money(pool.navUsd.value, 4)} label="NAV" />
            </dd>
          </div>
          <div>
            <dt>JLP, DEX price</dt>
            <dd>
              {pool.dexPriceUsd && pool.dexPremiumPct ? (
                <>
                  {money(pool.dexPriceUsd.value, 4)}{" "}
                  <Num
                    figure={pool.dexPremiumPct}
                    text={percentSigned(pool.dexPremiumPct.value, 2)}
                    label="DEX premium"
                  />
                </>
              ) : (
                "Not loaded"
              )}
            </dd>
          </div>
          <div>
            <dt>Pool size</dt>
            <dd>
              <Num
                figure={pool.recomputedAumUsd}
                text={moneyCompact(pool.recomputedAumUsd.value)}
                label="pool size"
              />
            </dd>
          </div>
        </dl>
      )}

      <div className={styles.status}>
        <p className={styles.feed}>
          <span title={model ? `Solana slot ${plain(model.meta.slot, 0)}` : undefined}>
            {!model ? (
              "Loading pool data"
            ) : model.meta.mode === "fixture" ? (
              `Snapshot from ${dateLabel(model.meta.capturedAt ?? model.meta.builtAt)}`
            ) : (
              <>
                Live
                <Updated at={fetchedAt} />
              </>
            )}
          </span>
          <a href={cg.href} target="_blank" rel="noreferrer">
            {cg.text}
          </a>
        </p>
        <button
          type="button"
          className={styles.refresh}
          onClick={onRefresh}
          disabled={refreshing}
          aria-live="polite"
        >
          {refreshing ? "Refreshing" : "Refresh"}
        </button>
      </div>

      <button
        type="button"
        className={styles.wallet}
        onClick={onConnectClick}
        aria-label={connected && owner ? `Wallet connected ${shortAddress(owner)}` : undefined}
      >
        {connected && owner ? shortAddress(owner) : "Connect wallet"}
      </button>
    </header>
  );
}
