"use client";

import { useId } from "react";
import type { DeskModel } from "../../lib/desk";
import { How, Num } from "./How";
import { money, percent, percentSigned, plain } from "./fmt";
import shared from "./shared.module.css";
import styles from "./Yield.module.css";

/** The answer in one number: what is left per year after funding and costs, set against holding unhedged. */
export function YieldHero({ model }: { model: DeskModel }) {
  const headingId = useId();
  const apy = model.apy;
  const net = apy.netApyOnCapitalPct.value;
  const unhedged = apy.unhedgedApyPct.value;
  const delta = net - unhedged;

  return (
    <section className={styles.yield} aria-labelledby={headingId}>
      <h2 id={headingId} className={shared.h2}>
        Net yield after funding
      </h2>

      <div className={styles.answer}>
        <p className={styles.numeral}>{percent(net, 1)}</p>
        <div className={styles.say}>
          <p className={styles.label}>
            net yield on capital
            <How figure={apy.netApyOnCapitalPct} label="net yield on capital" />
          </p>
          <p className={styles.versus}>
            vs {percent(unhedged, 1)} unhedged
            <span className={styles.delta}>
              {delta >= 0 ? " The hedge adds " : " The hedge costs "}
              {plain(Math.abs(delta), 1)} points a year.
            </span>
          </p>
        </div>
      </div>

      <dl className={styles.facts}>
        <div>
          <dt>JLP price, pool NAV</dt>
          <dd>
            <Num
              figure={model.pool.navUsd}
              text={money(model.pool.navUsd.value, 4)}
              label="NAV"
            />
          </dd>
        </div>
        <div>
          <dt>JLP price, DEXes</dt>
          <dd>
            {model.pool.dexPriceUsd && model.pool.dexPremiumPct ? (
              <>
                {money(model.pool.dexPriceUsd.value, 4)}{" "}
                <Num
                  figure={model.pool.dexPremiumPct}
                  text={`${percentSigned(model.pool.dexPremiumPct.value, 2)} to NAV`}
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
              figure={model.pool.recomputedAumUsd}
              text={money(model.pool.recomputedAumUsd.value)}
              label="pool size"
            />
          </dd>
        </div>
        <div>
          <dt>Your position</dt>
          <dd>
            <Num
              figure={model.position.positionUsd}
              text={money(model.position.positionUsd.value)}
              label="position value"
            />
          </dd>
        </div>
      </dl>
    </section>
  );
}
