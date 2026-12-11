"use client";

import type { DeskModel } from "../../lib/desk";
import { percent, percentSigned } from "./fmt";
import { Num } from "./How";
import styles from "./Outcome.module.css";
import shared from "./shared.module.css";

/** Holding JLP against holding it hedged, over the past year and at today's rates. */
export function Outcome({ model }: { model: DeskModel }) {
  const { apy } = model;
  const { replay } = apy;
  return (
    <table className={styles.table}>
      <caption className={shared.srOnly}>Yearly return, holding JLP against this hedge</caption>
      <thead>
        <tr>
          <th scope="col">
            <span className={shared.srOnly}>Period</span>
          </th>
          <th scope="col">Just holding JLP</th>
          <th scope="col">With this hedge</th>
        </tr>
      </thead>
      <tbody>
        {replay && (
          <tr>
            <th scope="row">
              Past year
              <span>Replayed on real prices and funding</span>
            </th>
            <td data-sign={replay.jlpOnlyPct.value < 0 ? "down" : "up"}>
              <Num
                figure={replay.jlpOnlyPct}
                text={percentSigned(replay.jlpOnlyPct.value, 1)}
                label="past year holding JLP"
              />
            </td>
            <td data-sign={replay.onCapitalPct.value < 0 ? "down" : "up"}>
              <Num
                figure={replay.onCapitalPct}
                text={percentSigned(replay.onCapitalPct.value, 1)}
                label="past year replayed yield"
              />
            </td>
          </tr>
        )}
        <tr>
          <th scope="row">
            At today's rates
            <span>A year, if fees and funding stay put</span>
          </th>
          <td>
            <Num
              figure={apy.unhedgedApyPct}
              text={percent(apy.unhedgedApyPct.value, 1)}
              label="unhedged fee yield"
            />
            <span>Fees only, plus or minus price</span>
          </td>
          <td data-sign={apy.netApyOnCapitalPct.value < 0 ? "down" : "up"}>
            <Num
              figure={apy.netApyOnCapitalPct}
              text={percent(apy.netApyOnCapitalPct.value, 1)}
              label="net yield on capital"
            />
            <span>Net yield on capital, margin included</span>
          </td>
        </tr>
      </tbody>
    </table>
  );
}
