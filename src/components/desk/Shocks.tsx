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
        <table className={`${shared.table} ${shared.stack}`}>
          <caption className={shared.srOnly}>
            Result of an instant price move in SOL, ETH and BTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Price shock</th>
              <th scope="col">JLP value change</th>
              <th scope="col">Hedge PnL</th>
              <th scope="col">Left over, our hedge</th>
              <th scope="col">Left over, pool-weight hedge</th>
              <th scope="col">Re-hedge needed after</th>
            </tr>
          </thead>
          <tbody>
            {model.scenarios.map((s) => {
              const ourFlat = Math.abs(s.netPct) < 0.05;
              const naiveAbs = Math.abs(s.naiveNetPct);
              return (
                <tr key={s.shockPct}>
                  <td data-primary="true">
                    <span className={s.shockPct < 0 ? styles.shockDown : styles.shockUp}>
                      {percentSigned(s.shockPct, 0)}
                    </span>
                  </td>
                  <td
                    data-label="JLP value change"
                    className={`${shared.num} ${s.navChangePct >= 0 ? shared.pos : shared.neg}`}
                  >
                    {percentSigned(s.navChangePct, 2)}
                  </td>
                  <td
                    data-label="Hedge PnL"
                    className={`${shared.num} ${s.hedgePnlPct >= 0 ? shared.pos : shared.neg}`}
                  >
                    {percentSigned(s.hedgePnlPct, 2)}
                  </td>
                  <td
                    data-label="Left over, our hedge"
                    className={`${shared.num} ${ourFlat ? shared.pos : shared.neg}`}
                  >
                    {percentSigned(s.netPct, 2)}
                  </td>
                  <td
                    data-label="Left over, pool-weight hedge"
                    className={`${shared.num} ${
                      naiveAbs >= 0.5 ? shared.neg : naiveAbs >= 0.1 ? shared.warn : ""
                    }`}
                  >
                    {percentSigned(s.naiveNetPct, 2)}
                  </td>
                  <td data-label="Re-hedge needed after" className={`${shared.num} ${styles.rehedge}`}>
                    {rehedgeText(s.rehedgeUsd)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className={shared.note}>
        All figures are a share of your position's value. Assumptions: SOL, ETH and BTC move
        together and instantly, traders' open positions stay as they are, nobody is liquidated, and
        the hedge is the one in your ticket.{" "}
        <How figure={formulaFigure(model, "scenario_shock")} label="the shock table" />
      </p>
    </section>
  );
}
