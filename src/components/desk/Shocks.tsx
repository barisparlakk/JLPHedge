"use client";

import { useId } from "react";
import type { AssetSymbol, DeskModel } from "../../lib/desk";
import { formulaFigure } from "./context";
import { How } from "./How";
import { moneySigned, percentSigned } from "./fmt";
import shared from "./shared.module.css";

function rehedgeText(r: Record<AssetSymbol, number>): string {
  const parts = (Object.keys(r) as AssetSymbol[])
    .filter((a) => Math.abs(r[a]) >= 1)
    .map((a) => `${a} ${moneySigned(r[a])}`);
  return parts.length ? parts.join(", ") : "None";
}

export function Shocks({ model }: { model: DeskModel }) {
  const uid = useId();
  return (
    <section className={shared.section} aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2}>
        If prices move
      </h2>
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
              <th scope="col">Move in SOL, ETH and BTC</th>
              <th scope="col">JLP value change</th>
              <th scope="col">Hedge profit or loss</th>
              <th scope="col">Left over, our hedge</th>
              <th scope="col">Left over, pool-weight hedge</th>
              <th scope="col">Re-hedge needed after</th>
            </tr>
          </thead>
          <tbody>
            {model.scenarios.map((s) => (
              <tr key={s.shockPct}>
                <td data-primary="true">{percentSigned(s.shockPct, 0)}</td>
                <td data-label="JLP value change" className={shared.num}>
                  {percentSigned(s.navChangePct, 2)}
                </td>
                <td data-label="Hedge profit or loss" className={shared.num}>
                  {percentSigned(s.hedgePnlPct, 2)}
                </td>
                <td data-label="Left over, our hedge" className={shared.num}>
                  {percentSigned(s.netPct, 2)}
                </td>
                <td data-label="Left over, pool-weight hedge" className={shared.num}>
                  {percentSigned(s.naiveNetPct, 2)}
                </td>
                <td data-label="Re-hedge needed after" className={shared.num}>
                  {rehedgeText(s.rehedgeUsd)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={shared.note}>
        All figures are a share of your position's value. Assumptions: SOL, ETH and BTC move
        together and instantly, traders' open positions stay as they are, and nobody is liquidated,
        and the hedge is the one in your ticket.{" "}
        <How figure={formulaFigure(model, "scenario_shock")} label="the shock table" />
      </p>
    </section>
  );
}
