"use client";

import { useId } from "react";
import type { DeskInputs, DeskModel, Figure } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { dateLabel, monthYear, percentSigned, plain, shortDate } from "./fmt";
import { Num } from "./How";
import styles from "./History.module.css";
import { LineChart } from "./LineChart";
import shared from "./shared.module.css";

const WINDOWS: Array<{ id: DeskInputs["decompositionWindow"]; label: string }> = [
  { id: 30, label: "30d" },
  { id: 90, label: "90d" },
  { id: 180, label: "180d" },
  { id: 365, label: "1y" },
  { id: "all", label: "All" },
];

const PARTS = [
  { key: "basket", label: "Prices", color: "var(--long)" },
  { key: "fees", label: "Fees", color: "var(--fees)" },
  { key: "residual", label: "Traders", color: "var(--rest)" },
  { key: "total", label: "JLP", color: "var(--ink)" },
] as const;

export function History({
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
  const d = model.decomposition;
  const ready = model.meta.available.history && !failed;
  const cg = model.sources.find((s) => s.id === "cg-market-chart")?.attribution ?? {
    text: "Powered by CoinGecko API",
    href: COINGECKO_HREF,
  };
  const totals: Array<{ color: string; name: string; detail: string; figure: Figure }> = [
    {
      color: "var(--long)",
      name: "SOL, ETH and BTC prices",
      detail: "What the hedge offsets",
      figure: d.totals.basketPct,
    },
    {
      color: "var(--fees)",
      name: "Fees",
      detail: "What you hold JLP for",
      figure: d.totals.feesPct,
    },
    {
      color: "var(--rest)",
      name: "Traders and the rest",
      detail: "Not hedged by anything here",
      figure: d.totals.residualPct,
    },
    {
      color: "var(--ink)",
      name: "JLP, sum of the days",
      detail: `${percentSigned(d.compoundedTotalPct.value, 1)} compounded`,
      figure: d.totals.totalPct,
    },
  ];

  return (
    <section aria-labelledby={`${uid}-h`}>
      <div className={shared.headRow}>
        <div>
          <h2 id={`${uid}-h`} className={shared.h2}>
            Where JLP's return came from
          </h2>
          <p className={shared.lede}>
            Each day's return split into price moves, fees, and what is left, which is mostly
            traders winning or losing against the pool.
          </p>
        </div>
        {ready && (
          <fieldset className={shared.segmented}>
            <legend>Window</legend>
            {WINDOWS.map((w) => (
              <label key={w.id} className={shared.segment}>
                <input
                  type="radio"
                  name={`${uid}-window`}
                  checked={inputs.decompositionWindow === w.id}
                  onChange={() => onChange({ decompositionWindow: w.id })}
                />
                <span>{w.label}</span>
              </label>
            ))}
          </fieldset>
        )}
      </div>

      {!ready ? (
        <div className={shared.error} role="alert">
          <span>
            <strong>Price and fee history did not load.</strong>{" "}
            {failed ?? "The breakdown, trailing yields and rebalance backtest need it."}
          </span>
          <button type="button" className={shared.buttonQuiet} onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <dl className={styles.totals}>
            {totals.map((t) => (
              <div key={t.name} style={{ borderColor: t.color }}>
                <dt>{t.name}</dt>
                <dd>
                  <Num
                    figure={t.figure}
                    text={percentSigned(t.figure.value, 1)}
                    label={t.name}
                  />
                </dd>
                <dd>{t.detail}</dd>
              </div>
            ))}
          </dl>

          {d.series.length < 2 ? (
            <p className={shared.hint}>There are not enough days in this window to draw a chart.</p>
          ) : (
            <LineChart
              title={`Cumulative JLP return over ${d.days} days, split into prices, fees and traders. It ends at ${percentSigned(d.totals.totalPct.value, 1)} in total.`}
              lines={PARTS.map((p) => ({
                key: p.key,
                label: p.label,
                color: p.color,
                main: p.key === "total",
                values: d.series.map((s) => s[p.key]),
              }))}
              pointLabels={d.series.map((s) => dateLabel(s.date))}
              tickLabels={d.series.map((s) => (d.days > 120 ? monthYear(s.date) : shortDate(s.date)))}
              format={(v) => percentSigned(v, 1)}
              formatTick={(v) => `${plain(v, 0)}%`}
              zero
            />
          )}

          <p className={shared.note}>
            {dateLabel(d.startDate)} to {dateLabel(d.endDate)}, {plain(d.days, 0)} days.{" "}
            {d.startReason}. JLP and spot prices come from CoinGecko, fee income from DeFiLlama. The
            split is our calculation.{" "}
            <a href={cg.href} target="_blank" rel="noreferrer">
              {cg.text}
            </a>
          </p>

          <div className={styles.beta}>
            <div>
              <h3 className={shared.h3}>Does the price history back up the onchain reading?</h3>
              <p className={shared.lede}>
                {d.betaSum.agrees ? "Yes, these agree. " : "No, these do not agree. "}
                JLP moved {plain(d.betaSum.realized, 3)} ± {plain(d.betaSum.se, 3)} for every 1 the
                market moved. The pool's accounts say {plain(d.betaSum.onchain, 3)}.
              </p>
            </div>
            <table className={shared.table}>
              <caption className={shared.srOnly}>Beta by asset</caption>
              <thead>
                <tr>
                  <th scope="col">Share of JLP</th>
                  <th scope="col">From prices</th>
                  <th scope="col">From the pool</th>
                </tr>
              </thead>
              <tbody>
                {d.betas.map((b) => (
                  <tr key={b.symbol}>
                    <th scope="row">{b.symbol}</th>
                    <td className={shared.num}>
                      {plain(b.beta, 3)} ± {plain(b.se, 3)}
                      {b.noisy ? ", noisy" : ""}
                    </td>
                    <td className={shared.num}>{plain(b.onchainDeltaShare, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
