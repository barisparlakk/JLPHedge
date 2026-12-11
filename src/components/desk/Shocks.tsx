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

/** Anything left over, up or down, is risk you did not ask for. */
function missClass(pct: number): string | undefined {
  return Math.abs(pct) >= 0.1 ? shared.neg : undefined;
}

export function Shocks({ model }: { model: DeskModel }) {
  const uid = useId();
  return (
    <section aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2}>
        If prices move
      </h2>
      <p className={shared.lede}>
        What your position gains or loses when SOL, ETH and BTC all jump at once. A hedge sized from
        pool weights ignores traders' positions, so it leaves a gap that grows with the move.
      </p>

      <table className={`${shared.table} ${styles.shocks}`}>
        <caption className={shared.srOnly}>
          Result of an instant price move in SOL, ETH and BTC
        </caption>
        <thead>
          <tr>
            <th scope="col">Prices</th>
            <th scope="col">JLP alone</th>
            <th scope="col" className={shared.wideOnly}>
              The shorts
            </th>
            <th scope="col">Left over, this hedge</th>
            <th scope="col">Left over, pool-weight hedge</th>
            <th scope="col" className={shared.wideOnly}>
              Trade needed after
            </th>
          </tr>
        </thead>
        <tbody>
          {model.scenarios.map((s) => (
            <tr key={s.shockPct}>
              <th scope="row">{percentSigned(s.shockPct, 0)}</th>
              <td className={shared.num}>{percentSigned(s.navChangePct, 2)}</td>
              <td className={`${shared.num} ${shared.wideOnly}`}>
                {percentSigned(s.hedgePnlPct, 2)}
              </td>
              <td className={`${shared.num} ${shared.strong} ${missClass(s.netPct) ?? ""}`}>
                {percentSigned(s.netPct, 2)}
              </td>
              <td className={`${shared.num} ${missClass(s.naiveNetPct) ?? ""}`}>
                {percentSigned(s.naiveNetPct, 2)}
              </td>
              <td className={`${shared.wideOnly} ${styles.trade}`}>{rehedgeText(s.rehedgeUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={shared.note}>
        Shares of your position's value. Assumes the three move together and instantly, traders'
        open positions stay as they are, and nobody is liquidated.{" "}
        <How figure={formulaFigure(model, "scenario_shock")} label="the price move table" />
      </p>
    </section>
  );
}
