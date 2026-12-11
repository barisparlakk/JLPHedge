"use client";

import { useId } from "react";
import type { AssetSymbol, DeskInputs, DeskModel } from "../../lib/desk";
import styles from "./Bands.module.css";
import { formulaFigure } from "./context";
import { dateLabel, money, moneyCompact, monthYear, percent, percentSigned, plain } from "./fmt";
import { How } from "./How";
import { LineChart } from "./LineChart";
import shared from "./shared.module.css";

const SELECTABLE = new Set([0.02, 0.05, 0.1]);

function bandName(b: number | null): string {
  return b === null ? "Never" : `${percent(b * 100, 0)} drift`;
}

export function Bands({
  model,
  inputs,
  onChange,
  failed,
  onRetry,
}: {
  model: DeskModel;
  inputs: DeskInputs;
  onChange: (patch: Partial<DeskInputs>) => void;
  failed?: string;
  onRetry: () => void;
}) {
  const uid = useId();
  const { params, rows, curves } = model.bands;
  const isPicked = (b: number | null) => b !== null && Math.abs(b - inputs.bandPct) < 1e-9;
  const points = curves[0]?.points ?? [];
  const funding = (["SOL", "ETH", "BTC"] as AssetSymbol[])
    .map((a) => `${a} ${percentSigned(params.fundingAprByAsset[a], 1)}`)
    .join(", ");
  const actual = params.fundingAssumption === "actual";

  return (
    <section aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2}>
        When to rebalance
      </h2>
      <p className={shared.lede}>
        JLP's mix shifts every day, so the shorts drift off target. Trade back too often and you pay
        for it. Wait too long and you carry risk. Pick how far it may drift.
      </p>

      {!model.meta.available.history || failed || rows.length === 0 ? (
        <div className={`${shared.error} ${styles.gap}`} role="alert">
          <span>
            <strong>The rebalance backtest is not available.</strong>{" "}
            {failed ?? "It needs the price and fee history."}
          </span>
          <button type="button" className={shared.buttonQuiet} onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <div role="radiogroup" aria-label="Rebalance band" className={styles.gap}>
            <table className={`${shared.table} ${styles.bands}`}>
              <caption className={shared.srOnly}>Backtest of each rebalance band</caption>
              <thead>
                <tr>
                  <th scope="col">Rebalance at</th>
                  <th scope="col" className={shared.wideOnly}>
                    Trades
                  </th>
                  <th scope="col">Cost</th>
                  <th scope="col">Return a year</th>
                  <th scope="col" className={shared.wideOnly}>
                    Without funding
                  </th>
                  <th scope="col" className={shared.wideOnly}>
                    Daily drift
                  </th>
                  <th scope="col">Worst fall</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const { bandPct } = r;
                  const rid = `${uid}-${bandPct ?? "never"}`;
                  return (
                    <tr key={String(bandPct)} data-selected={r.isSelected}>
                      <td>
                        {bandPct !== null && SELECTABLE.has(bandPct) ? (
                          <label className={styles.pick} htmlFor={rid}>
                            <input
                              id={rid}
                              type="radio"
                              name={`${uid}-band`}
                              checked={r.isSelected}
                              onChange={() => onChange({ bandPct })}
                            />
                            {bandName(bandPct)}
                          </label>
                        ) : (
                          <span className={styles.pick}>{bandName(bandPct)}</span>
                        )}
                      </td>
                      <td className={shared.wideOnly}>{plain(r.rebalances, 0)}</td>
                      <td>{money(r.costUsd)}</td>
                      <td
                        className={`${shared.strong} ${r.annualizedReturnPct < 0 ? shared.neg : ""}`}
                      >
                        {percentSigned(r.annualizedReturnPct, 1)}
                      </td>
                      <td className={shared.wideOnly}>
                        {percentSigned(r.annualizedReturnExFundingPct, 1)}
                      </td>
                      <td className={shared.wideOnly}>{percent(r.trackingErrorDailyPct, 2)}</td>
                      <td>{percent(r.maxDrawdownPct, 1)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {points.length > 1 && (
            <LineChart
              title={`Hedged position value over ${params.days} days for each rebalance band`}
              lines={curves.map((c) => ({
                key: String(c.bandPct),
                label: bandName(c.bandPct),
                color: isPicked(c.bandPct) ? "var(--short)" : "var(--edge)",
                main: isPicked(c.bandPct),
                dashed: c.bandPct === null,
                values: c.points.map((p) => p.equity),
              }))}
              pointLabels={points.map((p) => dateLabel(p.date))}
              tickLabels={points.map((p) => monthYear(p.date))}
              format={(v) => money(v)}
              formatTick={(v) => moneyCompact(v)}
            />
          )}

          <p className={shared.note}>
            {actual ? (
              <>
                Replayed from {dateLabel(params.startDate)} to {dateLabel(params.endDate)} with
                actual daily Hyperliquid funding ({funding} a year over this window). Past onchain
                exposure is not available, so each day's hedge uses betas fitted only on prices
                known the day before.{" "}
              </>
            ) : (
              <>
                Funding history did not load, so funding is assumed constant at today's consensus:{" "}
                {funding} a year. Compare the bands with each other, not as a forecast.{" "}
              </>
            )}
            <How
              figure={formulaFigure(model, "band_backtest", [
                "cg-market-chart",
                "defillama-lp-revenue",
                actual ? "hyperliquid-funding" : "cg-derivatives",
              ])}
              label="the band backtest"
            />
          </p>
        </>
      )}
    </section>
  );
}
