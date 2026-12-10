"use client";

import { useId, useMemo } from "react";
import type { AssetSymbol, DeskInputs, DeskModel } from "../../lib/desk";
import { formulaFigure } from "./context";
import { How } from "./How";
import styles from "./Bands.module.css";
import { money, percent, percentSigned, plain } from "./fmt";
import shared from "./shared.module.css";
import { useWidth } from "./useWidth";

const SELECTABLE = new Set([0.02, 0.05, 0.1]);

function bandName(b: number | null): string {
  return b === null ? "Never rebalance" : `${percent(b * 100, 0)} band`;
}

function Curve({
  curve,
  yMin,
  yMax,
  selected,
}: {
  curve: DeskModel["bands"]["curves"][number];
  yMin: number;
  yMax: number;
  selected: boolean;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(160);
  const W = Math.max(120, width);
  const H = 84;
  const pts = curve.points;
  const x = (i: number) => 2 + (i / Math.max(1, pts.length - 1)) * (W - 4);
  const y = (v: number) => 6 + (1 - (v - yMin) / (yMax - yMin || 1)) * (H - 14);
  const d = pts
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.equity).toFixed(1)}`)
    .join(" ");
  const first = pts[0]?.equity ?? 0;
  const last = pts[pts.length - 1]?.equity ?? 0;
  return (
    <figure className={styles.curve} data-selected={selected}>
      <figcaption className={styles.curveTitle}>{bandName(curve.bandPct)}</figcaption>
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          className={styles.curveSvg}
          role="img"
          aria-label={`${bandName(curve.bandPct)} equity from ${money(first)} to ${money(last)}`}
        >
          <line x1={2} x2={W - 2} y1={y(first)} y2={y(first)} className={styles.start} />
          <path d={d} className={selected ? styles.lineSel : styles.line} />
          <circle
            cx={x(pts.length - 1)}
            cy={y(last)}
            r={4}
            className={selected ? styles.dotSel : styles.dot}
          />
        </svg>
      </div>
      <p className={styles.curveEnd}>Ends at {money(last)}</p>
    </figure>
  );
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
  const b = model.bands;
  const hasRows = b.rows.length > 0;

  const domain = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of b.curves) {
      for (const p of c.points) {
        lo = Math.min(lo, p.equity);
        hi = Math.max(hi, p.equity);
      }
    }
    return { lo: lo === Infinity ? 0 : lo, hi: hi === -Infinity ? 1 : hi };
  }, [b.curves]);

  const funding = (["SOL", "ETH", "BTC"] as AssetSymbol[])
    .map((a) => `${a} ${percentSigned(b.params.fundingAprByAsset[a], 1)}`)
    .join(", ");

  return (
    <section className={shared.section} aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2}>
        Rebalance bands
      </h2>
      <p className={shared.lede}>
        A band is how far the hedge may drift from its target, as a share of the position, before it
        is traded back. Tighter bands track better and cost more. This replays each band over{" "}
        {plain(b.params.days, 0)} days of daily prices.
      </p>

      {!model.meta.available.history || failed || !hasRows ? (
        <div className={shared.error} role="alert">
          <span>
            <strong>The band backtest is not available.</strong>{" "}
            {failed ?? "It needs the price and fee history."}
          </span>
          <button type="button" className={shared.buttonQuiet} onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className={shared.tableWrap} role="radiogroup" aria-label="Rebalance band">
            <table className={`${shared.table} ${shared.stack}`}>
              <caption className={shared.srOnly}>Backtest of each rebalance band</caption>
              <thead>
                <tr>
                  <th scope="col">Band</th>
                  <th scope="col">Rebalances</th>
                  <th scope="col">Cost</th>
                  <th scope="col">Return a year</th>
                  <th scope="col">Return before funding</th>
                  <th scope="col">Daily tracking error</th>
                  <th scope="col">Worst drawdown</th>
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r) => {
                  const rid = `${uid}-${r.bandPct ?? "never"}`;
                  const canPick = r.bandPct !== null && SELECTABLE.has(r.bandPct);
                  return (
                    <tr key={String(r.bandPct)} data-selected={r.isSelected}>
                      <td data-primary="true">
                        {canPick ? (
                          <label className={styles.pick} htmlFor={rid}>
                            <input
                              id={rid}
                              type="radio"
                              name={`${uid}-band`}
                              checked={r.isSelected}
                              onChange={() => onChange({ bandPct: r.bandPct as number })}
                            />
                            <span className={styles.radio} aria-hidden="true" />
                            <span className={styles.bandName}>{bandName(r.bandPct)}</span>
                          </label>
                        ) : (
                          <span className={styles.bandName}>{bandName(r.bandPct)}</span>
                        )}
                      </td>
                      <td data-label="Rebalances" className={shared.num}>
                        {plain(r.rebalances, 0)}
                      </td>
                      <td data-label="Cost" className={shared.num}>
                        {money(r.costUsd)}
                      </td>
                      <td data-label="Return a year" className={shared.num}>
                        {percentSigned(r.annualizedReturnPct, 1)}
                      </td>
                      <td data-label="Return before funding" className={shared.num}>
                        {percentSigned(r.annualizedReturnExFundingPct, 1)}
                      </td>
                      <td data-label="Daily tracking error" className={shared.num}>
                        {percent(r.trackingErrorDailyPct, 2)}
                      </td>
                      <td data-label="Worst drawdown" className={shared.num}>
                        {percent(r.maxDrawdownPct, 1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className={shared.note}>
            Funding is assumed constant in the backtest, held at the consensus rate for each asset:{" "}
            {funding} a year. Real funding moves, so read the return columns as a comparison between
            bands, not a forecast. The selected band also sets the trading cost in your ticket.{" "}
            <How
              figure={formulaFigure(model, "band_backtest", [
                "cg-market-chart",
                "defillama-lp-revenue",
                "cg-derivatives",
              ])}
              label="the band backtest"
            />
          </p>

          <div className={styles.curves}>
            {b.curves.map((c) => (
              <Curve
                key={String(c.bandPct)}
                curve={c}
                yMin={domain.lo}
                yMax={domain.hi}
                selected={c.bandPct !== null && Math.abs(c.bandPct - inputs.bandPct) < 1e-9}
              />
            ))}
          </div>
          <p className={shared.note}>
            Equity of the hedged position, same scale in every panel. The thin line marks where it
            started.
          </p>
        </>
      )}
    </section>
  );
}
