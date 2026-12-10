"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useState } from "react";
import type { DeskModel } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { agoLabel, dateLabel, plain, shortAddress } from "./fmt";
import styles from "./Header.module.css";

const NAV_LINKS = [
  { href: "#balance", label: "Balance" },
  { href: "#venues", label: "Venues" },
  { href: "#history", label: "Return history" },
  { href: "#bands", label: "Rebalance" },
  { href: "#exit", label: "Exit" },
  { href: "#methods", label: "Verification" },
];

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
  const fixture = model?.meta.mode === "fixture";
  const cg = model?.sources.find((s) => s.provider === "CoinGecko" && s.attribution)
    ?.attribution ?? {
    text: "Data provided by CoinGecko",
    href: COINGECKO_HREF,
  };

  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <div className={styles.left}>
          <a href="#desk" className={styles.brand} aria-label="JLPHedge home">
            <svg
              className={styles.mark}
              width="28"
              height="28"
              viewBox="0 0 32 32"
              aria-hidden="true"
            >
              <rect width="32" height="32" rx="7" fill="#121923" stroke="#223042" strokeWidth="1.5" />
              <rect x="6" y="7" width="20" height="6" rx="2" fill="#f59e0b" />
              <rect x="6" y="15" width="20" height="2" rx="1" fill="#c7f284" />
              <rect x="6" y="19" width="15" height="6" rx="2" fill="#38bdf8" />
            </svg>
            <span className={styles.wordmark}>
              <h1 className={styles.h1}>JLPHedge</h1>
              <span className={styles.tag}>JLP Risk Desk</span>
            </span>
          </a>

          <nav className={styles.nav} aria-label="Desk sections">
            {NAV_LINKS.map((l) => (
              <a key={l.href} href={l.href} className={styles.navLink}>
                {l.label}
              </a>
            ))}
          </nav>
        </div>

        <div className={styles.right}>
          <div className={styles.statusPill}>
            <span
              className={fixture ? styles.dotFixture : styles.dotLive}
              aria-hidden="true"
            />
            {model ? (
              fixture ? (
                <span className={styles.statusText}>
                  Snapshot from {dateLabel(model.meta.capturedAt ?? model.meta.builtAt)}
                </span>
              ) : (
                <>
                  <span
                    className={styles.statusText}
                    title={`Live data from slot ${plain(model.meta.slot, 0)}`}
                  >
                    Live
                  </span>
                  <span className={styles.sep} aria-hidden="true" />
                  <Updated at={fetchedAt} />
                </>
              )
            ) : (
              <span className={styles.statusText}>Loading pool data</span>
            )}
          </div>

          <button
            type="button"
            className={styles.refreshBtn}
            onClick={onRefresh}
            disabled={refreshing}
            aria-live="polite"
          >
            {refreshing ? "Refreshing" : "Refresh"}
          </button>

          <a href={cg.href} target="_blank" rel="noreferrer" className={styles.attr}>
            {cg.text}
          </a>

          {connected && owner ? (
            <button
              type="button"
              className={styles.walletConnected}
              onClick={onConnectClick}
              aria-label={`Wallet connected ${shortAddress(owner)}`}
            >
              <span className={styles.dotLive} aria-hidden="true" />
              <span>{shortAddress(owner)}</span>
            </button>
          ) : (
            <button
              type="button"
              className={styles.walletBtn}
              onClick={onConnectClick}
            >
              Connect wallet
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
