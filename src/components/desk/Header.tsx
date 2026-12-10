"use client";

import { useEffect, useState } from "react";
import type { DeskModel } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { agoLabel, dateLabel, plain } from "./fmt";
import styles from "./Header.module.css";
import shared from "./shared.module.css";

function Updated({ at }: { at: number | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (at === null || now === null) return <span className={styles.updated}>Loading</span>;
  return <span className={styles.updated}>Updated {agoLabel(now - at)}</span>;
}

export function Header({
  model,
  fetchedAt,
  refreshing,
  onRefresh,
}: {
  model: DeskModel | null;
  fetchedAt: number | null;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const fixture = model?.meta.mode === "fixture";
  const cg = model?.sources.find((s) => s.provider === "CoinGecko" && s.attribution)
    ?.attribution ?? {
    text: "Data provided by CoinGecko",
    href: COINGECKO_HREF,
  };

  return (
    <header className={styles.header}>
      <div className={styles.name}>
        <h1 className={styles.h1}>JLPHedge</h1>
        <p className={styles.tagline}>
          Size the SOL, ETH and BTC shorts that hedge a Jupiter JLP position, and see the yield
          left after funding.
        </p>
      </div>
      <div className={styles.status}>
        {model ? (
          fixture ? (
            <p className={styles.badge}>
              Snapshot from {dateLabel(model.meta.capturedAt ?? model.meta.builtAt)}
            </p>
          ) : (
            <p className={styles.live}>Live data from slot {plain(model.meta.slot, 0)}</p>
          )
        ) : (
          <p className={styles.live}>Loading pool data</p>
        )}
        <Updated at={fetchedAt} />
        <button
          type="button"
          className={shared.buttonQuiet}
          onClick={onRefresh}
          disabled={refreshing}
          aria-live="polite"
        >
          {refreshing ? "Refreshing" : "Refresh"}
        </button>
        <p className={styles.attr}>
          <a href={cg.href} target="_blank" rel="noreferrer">
            {cg.text}
          </a>
        </p>
      </div>
    </header>
  );
}
