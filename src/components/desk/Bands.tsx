"use client";

import { useEffect, useId, useMemo, useState } from "react";
import type { AssetSymbol, DeskInputs, DeskModel } from "../../lib/desk";
import { formulaFigure } from "./context";
import { How } from "./How";
import styles from "./Bands.module.css";
import { dateLabel, money, percent, percentSigned, plain } from "./fmt";
import shared from "./shared.module.css";
import { useWidth } from "./useWidth";

const SELECTABLE = new Set([0.02, 0.05, 0.1]);

function bandName(b: number | null): string {
  return b === null ? "Never rebalance" : `${percent(b * 100, 0)} band`;
}

function useCompactSparkline(): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 699px)");
    const update = () => setCompact(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return compact;
}

function CurveCard({
  curve,
  row,
  yMin,
  yMax,
  selected,
  selectable,
  compact,
  onPick,
}: {
  curve: DeskModel["bands"]["curves"][number];
  row: DeskModel["bands"]["rows"][number] | undefined;
  yMin: number;
  yMax: number;
  selected: boolean;
  selectable: boolean;
  compact: boolean;
  onPick: () => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(160);
  const W = Math.max(120, width);
  const H = compact ? 36 : 76;
  const pts = curve.points;
  const x = (i: number) => 4 + (i / Math.max(1, pts.length - 1)) * (W - 8);
  const padY = compact ? 4 : 8;
  const y = (v: number) => padY + (1 - (v - yMin) / (yMax - yMin || 1)) * (H - padY * 2);
  const d = pts
    .map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.equity).toFixed(1)}`)
    .join(" ");
  const first = pts[0]?.equity ?? 0;
  const last = pts[pts.length - 1]?.equity ?? 0;

  const body = (
    <>
      <div className={styles.curveTop}>
        <span className={styles.curveTitleWrap}>
          {selectable ? <span className={styles.cardRadio} aria-hidden="true" /> : null}
          <span className={styles.curveTitle}>{bandName(curve.bandPct)}</span>
          {selected ? <span className={styles.activeTag}>Active</span> : null}
        </span>
        <span className={styles.curveHeadRight}>
          <span className={styles.curveEnd}>{money(last)}</span>
          {row ? (
            <span className={row.annualizedReturnPct >= 0 ? styles.curveRetPos : styles.curveRetNeg}>
              {percentSigned(row.annualizedReturnPct, 1)}/yr
            </span>
          ) : null}
        </span>
      </div>
      <div ref={ref} className={styles.curveWell}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          className={styles.curveSvg}
          role="img"
          aria-label={`${bandName(curve.bandPct)} equity from ${money(first)} to ${money(last)}`}
        >
          <line x1={4} x2={W - 4} y1={y(first)} y2={y(first)} className={styles.start} />
          <path d={d} className={selected ? styles.lineSel : styles.line} />
          <circle
            cx={x(pts.length - 1)}
            cy={y(last)}
            r={3.5}
            className={selected ? styles.dotSel : styles.dot}
          />
        </svg>
      </div>
      <div className={styles.curveFoot}>
        <span className={styles.curveEnd}>{money(last)}</span>
        {row ? (
          <span className={row.annualizedReturnPct >= 0 ? styles.curveRetPos : styles.curveRetNeg}>
            {percentSigned(row.annualizedReturnPct, 1)}/yr
          </span>
        ) : null}
      </div>
      {row ? (
        <dl className={styles.mobileMetrics}>
          <div>
            <dt>Rebal</dt>
            <dd>{plain(row.rebalances, 0)}</dd>
          </div>
          <div>
            <dt>Cost</dt>
            <dd>{money(row.costUsd)}</dd>
          </div>
          <div>
            <dt>Ex-fund</dt>
            <dd>{percentSigned(row.annualizedReturnExFundingPct, 1)}</dd>
          </div>
          <div>
            <dt>Track</dt>
            <dd>{percent(row.trackingErrorDailyPct, 2)}</dd>
          </div>
          <div>
            <dt>Max DD</dt>
            <dd className={shared.neg}>{percent(row.maxDrawdownPct, 1)}</dd>
          </div>
        </dl>
      ) : null}
    </>
  );

  if (selectable) {
    return (
      <button
        type="button"
        className={styles.curveCard}
        data-selected={selected}
        data-selectable="true"
        aria-pressed={selected}
        onClick={onPick}
      >
        {body}
      </button>
    );
  }

  return (
    <div className={styles.curveCard} data-selected={false} data-selectable="false">
      {body}
    </div>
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
  const compact = useCompactSparkline();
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
    <section id="bands" className={shared.card} aria-labelledby={`${uid}-h`}>
      <div className={shared.cardHead}>
        <h2 id={`${uid}-h`} className={shared.h2}>
          Rebalance bands
        </h2>
        <span className={styles.daysBadge}>{plain(b.params.days, 0)}d replay</span>
      </div>
      <p className={shared.lede}>
        How far the hedge may drift before trading back to target. Tighter bands hold tighter delta
        and pay slightly more execution cost. Selecting a band updates the rebalance drag in your
        yield breakdown.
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
          <div className={styles.curves}>
            {b.curves.map((c) => {
              const row = b.rows.find((r) => r.bandPct === c.bandPct);
              const canPick = c.bandPct !== null && SELECTABLE.has(c.bandPct);
              const selected = c.bandPct !== null && Math.abs(c.bandPct - inputs.bandPct) < 1e-9;
              return (
                <CurveCard
                  key={String(c.bandPct)}
                  curve={c}
                  row={row}
                  yMin={domain.lo}
                  yMax={domain.hi}
                  selected={selected}
                  selectable={canPick}
                  compact={compact}
                  onPick={() => {
                    if (c.bandPct !== null) onChange({ bandPct: c.bandPct });
                  }}
                />
              );
            })}
          </div>

          <div
            className={`${shared.tableWrap} ${styles.tableDesktop}`}
            role="radiogroup"
            aria-label="Rebalance band"
          >
            <table className={`${shared.table} ${shared.stack}`}>
              <caption className={shared.srOnly}>Backtest of each rebalance band</caption>
              <thead>
                <tr>
                  <th scope="col">Band</th>
                  <th scope="col">Rebalances</th>
                  <th scope="col">Cost</th>
                  <th scope="col">Return a year</th>
                  <th scope="col">Ex-funding</th>
                  <th scope="col">Daily tracking</th>
                  <th scope="col">Max drawdown</th>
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
                          <span className={styles.bandNameMuted}>{bandName(r.bandPct)}</span>
                        )}
                      </td>
                      <td data-label="Rebalances" className={shared.num}>
                        {plain(r.rebalances, 0)}
                      </td>
                      <td data-label="Cost" className={shared.num}>
                        {money(r.costUsd)}
                      </td>
                      <td
                        data-label="Return a year"
                        className={`${shared.num} ${r.annualizedReturnPct >= 0 ? shared.pos : shared.neg}`}
                      >
                        {percentSigned(r.annualizedReturnPct, 1)}
                      </td>
                      <td data-label="Ex-funding" className={shared.num}>
                        {percentSigned(r.annualizedReturnExFundingPct, 1)}
                      </td>
                      <td data-label="Daily tracking" className={shared.num}>
                        {percent(r.trackingErrorDailyPct, 2)}
                      </td>
                      <td data-label="Max drawdown" className={`${shared.num} ${shared.neg}`}>
                        {percent(r.maxDrawdownPct, 1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className={shared.note}>
            {b.params.fundingAssumption === "actual" ? (
              <>
                Replayed from {dateLabel(b.params.startDate)} to {dateLabel(b.params.endDate)} with
                actual daily Hyperliquid funding ({funding} annualised over this window) and rolling
                betas fitted only on prices known the day before, because historic onchain deltas
                are not available.{" "}
                <How
                  figure={formulaFigure(model, "band_backtest", [
                    "cg-market-chart",
                    "defillama-lp-revenue",
                    "hyperliquid-funding",
                  ])}
                  label="the band backtest"
                />
              </>
            ) : (
              <>
                Funding history did not load, so funding is assumed constant in the backtest, held
                at the consensus rate for each asset: {funding} a year. Real funding moves, so read
                the return columns as a comparison between bands, not a forecast.{" "}
                <How
                  figure={formulaFigure(model, "band_backtest", [
                    "cg-market-chart",
                    "defillama-lp-revenue",
                    "cg-derivatives",
                  ])}
                  label="the band backtest"
                />
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}
