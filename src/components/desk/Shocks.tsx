"use client";

import { useId } from "react";
import type { AssetSymbol, DeskModel } from "../../lib/desk";
import { formulaFigure } from "./context";
import { How } from "./How";
import { moneySigned, percentSigned } from "./fmt";
import shared from "./shared.module.css";
import styles from "./Shocks.module.css";

function rehedgeText(r: Record<AssetSymbol, number>): string {
  const parts = (Object.keys(r) as AssetSymbol[])
    .filter((a) => Math.abs(r[a]) >= 1)
    .map((a) => `${a} ${moneySigned(r[a])}`);
  return parts.length ? parts.join(", ") : "None";
}

/** Colour leftover exposure by size of miss: neutral -> amber -> coral. */
function missClass(pct: number): string | undefined {
  const abs = Math.abs(pct);
  if (abs >= 0.5) return shared.neg;
  if (abs >= 0.1) return shared.warn;
  return styles.missNeutral;
}

export function Shocks({ model }: { model: DeskModel }) {
  const uid = useId();
  return (
    <section className={shared.card} aria-labelledby={`${uid}-h`}>
      <div className={shared.cardHead}>
        <h2 id={`${uid}-h`} className={shared.h2}>
          If prices move
        </h2>
        <span className={styles.badge}>Instant stress test</span>
      </div>
      <p className={shared.lede}>
        Ours stays flat because the shorts are sized to the pool's net delta, so what the pool gains
        or loses on price is offset by the shorts. Sizing by pool weight ignores traders' positions
        and leaves a gap that grows with the move.
      </p>

      <div className={shared.tableWrap}>
        <table className={`${shared.table} ${styles.shockTable}`}>
          <caption className={shared.srOnly}>
            Result of an instant price move in SOL, ETH and BTC
          </caption>
          <thead>
            <tr>
              <th scope="col">
                <span className={styles.headFull}>Price shock</span>
                <span className={styles.headShort} aria-hidden="true">
                  Shock
                </span>
              </th>
              <th scope="col">
                <span className={styles.headFull}>JLP value change</span>
                <span className={styles.headShort} aria-hidden="true">
                  JLP
                </span>
              </th>
              <th scope="col" className={styles.deskOnly}>
                Hedge PnL
              </th>
              <th scope="col">
                <span className={styles.headFull}>Left over, our hedge</span>
                <span className={styles.headShort} aria-hidden="true">
                  Our hedge
                </span>
              </th>
              <th scope="col">
                <span className={styles.headFull}>Left over, pool-weight hedge</span>
                <span className={styles.headShort} aria-hidden="true">
                  Pool-weight
                </span>
              </th>
              <th scope="col" className={styles.deskOnly}>
                Re-hedge needed after
              </th>
            </tr>
          </thead>
          <tbody>
            {model.scenarios.map((s) => (
              <tr key={s.shockPct}>
                <td>
                  <span className={s.shockPct < 0 ? styles.shockDown : styles.shockUp}>
                    {percentSigned(s.shockPct, 0)}
                  </span>
                </td>
                <td className={`${shared.num} ${s.navChangePct >= 0 ? shared.pos : shared.neg}`}>
                  {percentSigned(s.navChangePct, 2)}
                </td>
                <td
                  className={`${shared.num} ${styles.deskOnly} ${
                    s.hedgePnlPct >= 0 ? shared.pos : shared.neg
                  }`}
                >
                  {percentSigned(s.hedgePnlPct, 2)}
                </td>
                <td className={`${shared.num} ${missClass(s.netPct)}`}>
                  {percentSigned(s.netPct, 2)}
                </td>
                <td className={`${shared.num} ${missClass(s.naiveNetPct)}`}>
                  {percentSigned(s.naiveNetPct, 2)}
                </td>
                <td className={`${shared.num} ${styles.deskOnly} ${styles.rehedge}`}>
                  {rehedgeText(s.rehedgeUsd)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={shared.note}>
        All figures are a share of your position's value. Leftover columns are coloured by size of
        miss (neutral, amber, coral): any leftover, either way, is risk you did not ask for.{" "}
        <span className={styles.mobileHint}>
          Hedge PnL and post-shock re-hedge dollar amounts appear on wider screens.{" "}
        </span>
        Assumptions: SOL, ETH and BTC move together and instantly, traders' open positions stay as
        they are, nobody is liquidated, and the hedge is the one in your ticket.{" "}
        <How figure={formulaFigure(model, "scenario_shock")} label="the shock table" />
      </p>
    </section>
  );
}
