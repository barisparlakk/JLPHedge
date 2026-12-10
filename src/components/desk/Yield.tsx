"use client";

import { useId } from "react";
import type { DeskModel } from "../../lib/desk";
import { How, Num } from "./How";
import { money, moneyCompact, moneySigned, percent, percentSigned, plain } from "./fmt";
import styles from "./Yield.module.css";

/** 5-card horizontal KPI strip matching Solana DeFi vault/perps desks. */
export function YieldHero({ model }: { model: DeskModel }) {
  const headingId = useId();
  const apy = model.apy;
  const net = apy.netApyOnCapitalPct.value;
  const unhedged = apy.unhedgedApyPct.value;
  const delta = net - unhedged;
  const netDeltaUsd = model.balance.netDeltaAfterHedgeUsd;
  const netDeltaPct = model.balance.netDeltaAfterHedgePct;
  const isNeutral = Math.abs(netDeltaPct) < 1 && Math.abs(netDeltaUsd) < 1;

  return (
    <section className={styles.strip} aria-labelledby={headingId}>
      {/* Card 1: Featured Net Hedged APY */}
      <div className={`${styles.kpi} ${styles.kpiFeatured}`}>
        <div className={styles.kpiTop}>
          <h2 id={headingId} className={styles.kpiLabel}>
            Net yield, current rate
          </h2>
          <How figure={apy.netApyOnCapitalPct} label="net yield on capital" />
        </div>
        <p className={styles.kpiHeroValue}>{percent(net, 1)}</p>
        <div className={styles.kpiMeta}>
          <p className={styles.kpiSub}>
            <span className={styles.kpiSubStrong}>net yield on capital</span>
            <span className={delta >= 0 ? styles.pillGood : styles.pillBad}>
              {delta >= 0 ? `+${plain(delta, 1)}` : `−${plain(Math.abs(delta), 1)}`} pts vs{" "}
              {percent(unhedged, 1)} unhedged
            </span>
          </p>
          {apy.replay ? (
            <p className={styles.kpiReplay}>
              Past year, replayed:{" "}
              <strong className={styles.kpiReplayVal}>
                <Num
                  figure={apy.replay.onCapitalPct}
                  text={percent(apy.replay.onCapitalPct.value, 1)}
                  label="past year replayed yield"
                />
              </strong>{" "}
              <span className={styles.kpiReplayMuted}>
                holding JLP: {percentSigned(apy.replay.jlpOnlyPct.value, 1)}
              </span>
            </p>
          ) : null}
        </div>
      </div>

      {/* Card 2: JLP Pool NAV */}
      <div className={styles.kpi}>
        <div className={styles.kpiTop}>
          <span className={styles.kpiLabel}>JLP price, pool NAV</span>
          <How figure={model.pool.navUsd} label="NAV" />
        </div>
        <p className={styles.kpiValue}>{money(model.pool.navUsd.value, 4)}</p>
        <p className={styles.kpiSub}>
          {model.pool.dexPriceUsd && model.pool.dexPremiumPct ? (
            <>
              <span>DEX {money(model.pool.dexPriceUsd.value, 4)}</span>
              <Num
                figure={model.pool.dexPremiumPct}
                text={`${percentSigned(model.pool.dexPremiumPct.value, 2)} to NAV`}
                label="DEX premium"
              />
            </>
          ) : (
            <span>DEX Not loaded</span>
          )}
        </p>
      </div>

      {/* Card 3: Pool Size (TVL) */}
      <div className={styles.kpi}>
        <div className={styles.kpiTop}>
          <span className={styles.kpiLabel}>Pool size</span>
          <How figure={model.pool.recomputedAumUsd} label="pool size" />
        </div>
        <p className={styles.kpiValue}>{moneyCompact(model.pool.recomputedAumUsd.value)}</p>
        <p className={styles.kpiSub}>
          <span>{money(model.pool.recomputedAumUsd.value)} decoded custodies</span>
        </p>
      </div>

      {/* Card 4: Your JLP Position */}
      <div className={styles.kpi}>
        <div className={styles.kpiTop}>
          <span className={styles.kpiLabel}>Your position</span>
          <How figure={model.position.positionUsd} label="position value" />
        </div>
        <p className={styles.kpiValue}>{money(model.position.positionUsd.value)}</p>
        <p className={styles.kpiSub}>
          <span>
            {plain(model.position.jlpAmount, model.position.jlpAmount < 100 ? 2 : 0)} JLP
          </span>
          <span>{percent(model.position.shareOfPoolPct.value, 4)} of pool</span>
        </p>
      </div>

      {/* Card 5: Net Delta Status */}
      <div className={styles.kpi}>
        <div className={styles.kpiTop}>
          <span className={styles.kpiLabel}>Net delta</span>
        </div>
        <p className={styles.kpiValue}>
          {Math.abs(netDeltaUsd) < 1 ? "$0" : moneySigned(netDeltaUsd)}
        </p>
        <p className={styles.kpiSub}>
          {isNeutral ? (
            <span className={styles.pillGood}>Delta neutral</span>
          ) : netDeltaUsd > 0 ? (
            <span className={styles.pillBad}>
              Unhedged exposure ({percent(Math.abs(netDeltaPct), 1)})
            </span>
          ) : (
            <span className={styles.pillWarn}>
              Over-hedged short ({percent(Math.abs(netDeltaPct), 1)})
            </span>
          )}
        </p>
      </div>
    </section>
  );
}
