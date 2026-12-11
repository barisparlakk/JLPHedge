"use client";

import { useId } from "react";
import type { AprSource, AssetSymbol, DeskInputs, DeskModel } from "../../lib/desk";
import { money, moneySigned, percent, percentSigned } from "./fmt";
import { Num } from "./How";
import shared from "./shared.module.css";
import styles from "./Yield.module.css";

const PERIOD_PHRASE: Record<AprSource, string> = {
  trailing_7d: "the last 7 days' fees",
  trailing_30d: "the last 30 days' fees",
  trailing_365d: "the last 365 days' fees",
  jupiter_weekly: "Jupiter's weekly fee rate",
};

/** Net yield as a ledger: fees in, funding in or out, costs out, then divided by the capital in use. */
export function Yield({ model, inputs }: { model: DeskModel; inputs: DeskInputs }) {
  const apy = model.apy;
  const headingId = useId();
  const posUsd = model.position.positionUsd.value || 1;
  const fundingPct = (apy.fundingUsd.value / posUsd) * 100;
  const costPct = (apy.tradingCostUsd.value / posUsd) * 100;
  const periodPhrase = PERIOD_PHRASE[apy.aprSourceUsed];

  const pastYearAssets = (["SOL", "ETH", "BTC"] as AssetSymbol[]).filter(
    (a) => model.fundingPastYearPct[a] !== null,
  );
  const pastYearSummary =
    pastYearAssets.length > 0
      ? pastYearAssets
          .map((a) => `${a} ${percentSigned(model.fundingPastYearPct[a]!.value, 1)}`)
          .join(", ")
      : null;

  let todayWeightedFunding: number | null = null;
  let pastYearWeightedFunding: number | null = null;
  const totalTicketShort = model.ticket.reduce((s, l) => s + l.notionalUsd.value, 0);
  if (
    totalTicketShort > 0 &&
    model.ticket.every((l) => model.fundingPastYearPct[l.symbol] !== null)
  ) {
    todayWeightedFunding =
      model.ticket.reduce((s, l) => s + l.notionalUsd.value * l.fundingAprPct.value, 0) /
      totalTicketShort;
    pastYearWeightedFunding =
      model.ticket.reduce(
        (s, l) => s + l.notionalUsd.value * model.fundingPastYearPct[l.symbol]!.value,
        0,
      ) / totalTicketShort;
  }
  const fundingFarFromTypical =
    todayWeightedFunding !== null &&
    pastYearWeightedFunding !== null &&
    Math.abs(todayWeightedFunding - pastYearWeightedFunding) > 3;

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className={shared.h2}>
        Net yield, line by line
      </h2>
      <p className={shared.lede}>
        {money(apy.capitalUsd.value)} at work: {money(model.position.positionUsd.value)} of JLP plus{" "}
        {money(apy.marginUsd.value)} margin at {inputs.leverage}x.
      </p>

      <table className={`${shared.table} ${styles.ledger}`}>
        <thead>
          <tr>
            <th scope="col">One year at today's rates</th>
            <th scope="col">Of JLP value</th>
            <th scope="col">Dollars</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Fees JLP earns</th>
            <td>{percentSigned(apy.unhedgedApyPct.value, 1)}</td>
            <td>
              <Num
                figure={apy.jlpYieldUsd}
                text={moneySigned(apy.jlpYieldUsd.value)}
                label="JLP yield"
              />
            </td>
          </tr>
          <tr>
            <th scope="row">
              Funding the shorts {apy.fundingUsd.value >= 0 ? "receive" : "pay"}
              {pastYearSummary && <span>Past year on Hyperliquid: {pastYearSummary}</span>}
            </th>
            <td className={apy.fundingUsd.value < 0 ? shared.neg : undefined}>
              {percentSigned(fundingPct, 1)}
            </td>
            <td className={apy.fundingUsd.value < 0 ? shared.neg : undefined}>
              <Num
                figure={apy.fundingUsd}
                text={moneySigned(apy.fundingUsd.value)}
                label="funding"
              />
            </td>
          </tr>
          <tr>
            <th scope="row">Opening and rebalancing the shorts</th>
            <td className={shared.neg}>{percentSigned(-costPct, 2)}</td>
            <td className={shared.neg}>
              <Num
                figure={apy.tradingCostUsd}
                text={money(-apy.tradingCostUsd.value)}
                label="trading cost"
              />
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Net, on the JLP alone</th>
            <td>
              <Num
                figure={apy.netApyOnPositionPct}
                text={percentSigned(apy.netApyOnPositionPct.value, 1)}
                label="net yield on position"
              />
            </td>
            <td>
              <Num figure={apy.netUsd} text={moneySigned(apy.netUsd.value)} label="net return" />
            </td>
          </tr>
          <tr>
            <th scope="row">Net, on all capital including margin</th>
            <td>
              <Num
                figure={apy.netApyOnCapitalPct}
                text={percentSigned(apy.netApyOnCapitalPct.value, 1)}
                label="net yield on capital"
              />
            </td>
            <td />
          </tr>
        </tfoot>
      </table>

      <p className={shared.note}>
        This current rate assumes {periodPhrase} and today's funding continue while the hedge
        offsets SOL, ETH and BTC price moves.{" "}
        {fundingFarFromTypical &&
          todayWeightedFunding !== null &&
          pastYearWeightedFunding !== null && (
            <>
              Today's funding ({percentSigned(todayWeightedFunding, 1)}) is far from typical: over
              the past year on Hyperliquid the same legs averaged{" "}
              {percentSigned(pastYearWeightedFunding, 1)}.{" "}
            </>
          )}
        {apy.replay ? (
          <>
            It leaves out traders' wins and losses against the pool, which moved JLP by{" "}
            <Num
              figure={apy.replay.residualPct}
              text={percentSigned(apy.replay.residualPct.value, 1)}
              label="trader PnL residual"
            />{" "}
            over the past year.
          </>
        ) : (
          "It leaves out traders' wins and losses against the pool, which also move JLP."
        )}
      </p>
    </section>
  );
}
