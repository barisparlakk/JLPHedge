"use client";

import { useId, useMemo, useState } from "react";
import type { DeskInputs, DeskModel } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { Num } from "./How";
import { dateLabel, monthYear, percentSigned, plain } from "./fmt";
import styles from "./History.module.css";
import shared from "./shared.module.css";
import { niceTicks, useWidth } from "./useWidth";

type Window = DeskInputs["decompositionWindow"];

const WINDOWS: Array<{ id: Window; label: string; short: string }> = [
  { id: 30, label: "30 days", short: "30d" },
  { id: 90, label: "90 days", short: "90d" },
  { id: 180, label: "180 days", short: "180d" },
  { id: 365, label: "365 days", short: "365d" },
  { id: "all", label: "All", short: "All" },
];

type Key = "total" | "basket" | "fees" | "residual";
const SERIES: Array<{ key: Key; label: string; cls: string }> = [
  { key: "total", label: "Total", cls: "total" },
  { key: "basket", label: "Basket", cls: "basket" },
  { key: "fees", label: "Fees", cls: "fees" },
  { key: "residual", label: "Residual", cls: "residual" },
];

const M = { top: 14, right: 82, bottom: 28, left: 46 };

function spread(items: Array<{ key: Key; y: number }>, minGap: number, lo: number, hi: number) {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (cur.y - prev.y < minGap) cur.y = prev.y + minGap;
  }
  const over = (sorted[sorted.length - 1]?.y ?? 0) - hi;
  if (over > 0) for (const s of sorted) s.y -= over;
  for (const s of sorted) s.y = Math.max(lo, s.y);
  return new Map(sorted.map((s) => [s.key, s.y]));
}

function Chart({ model }: { model: DeskModel }) {
  const uid = useId().replace(/:/g, "");
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const series = model.decomposition.series;
  const W = Math.max(260, width);
  const H = W < 480 ? 185 : 270;
  const pw = W - M.left - M.right;
  const ph = H - M.top - M.bottom;

  const { yMin, yMax } = useMemo(() => {
    let lo = 0;
    let hi = 0;
    for (const p of series) {
      for (const s of SERIES) {
        lo = Math.min(lo, p[s.key]);
        hi = Math.max(hi, p[s.key]);
      }
    }
    const pad = (hi - lo) * 0.08 || 1;
    return { yMin: lo - pad, yMax: hi + pad };
  }, [series]);

  if (series.length < 2) {
    return <p className={shared.hint}>There are not enough days in this window to draw a chart.</p>;
  }

  const x = (i: number) => M.left + (i / (series.length - 1)) * pw;
  const y = (v: number) => M.top + (1 - (v - yMin) / (yMax - yMin)) * ph;
  const yTicks = niceTicks(yMin, yMax, 4);
  const xCount = W < 480 ? 3 : 5;
  const xIdx: number[] = [];
  for (let i = 0; i < xCount; i++) xIdx.push(Math.round((i / (xCount - 1)) * (series.length - 1)));
  const last = series[series.length - 1]!;
  const labelY = spread(
    SERIES.map((s) => ({ key: s.key, y: y(last[s.key]) })),
    18,
    M.top + 8,
    H - M.bottom - 4,
  );

  const path = (key: Key) =>
    series
      .map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`)
      .join(" ");

  const point = hover !== null ? series[hover] : undefined;
  const tipRight = hover !== null && x(hover) > W * 0.55;

  const sample = series.filter(
    (_, i) => i % Math.max(1, Math.round(series.length / 12)) === 0 || i === series.length - 1,
  );

  return (
    <div className={styles.chartWell}>
      <div ref={ref} className={styles.chartWrap}>
        <svg
          className={styles.svg}
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          role="img"
          aria-labelledby={`${uid}-t`}
        >
          <title id={`${uid}-t`}>
            {`Cumulative JLP return over ${model.decomposition.days} days, split into basket, fees and residual. Ends at ${percentSigned(last.total, 1)} in total.`}
          </title>
          {yTicks.map((t) => (
            <g key={t}>
              <line
                x1={M.left}
                x2={W - M.right}
                y1={y(t)}
                y2={y(t)}
                className={t === 0 ? styles.zero : styles.grid}
              />
              <text x={M.left - 8} y={y(t) + 4} textAnchor="end" className={styles.tick}>
                {plain(t, 0)}%
              </text>
            </g>
          ))}
          {xIdx.map((i, k) => (
            <text
              key={`${i}-${k}`}
              x={x(i)}
              y={H - 6}
              textAnchor={k === 0 ? "start" : k === xIdx.length - 1 ? "end" : "middle"}
              className={styles.tick}
            >
              {monthYear(series[i]!.date)}
            </text>
          ))}

          {SERIES.filter((s) => s.key !== "total").map((s) => (
            <path key={s.key} d={path(s.key)} className={`${styles.line} ${styles[s.cls]}`} />
          ))}
          <path d={path("total")} className={`${styles.line} ${styles.total}`} />

          {SERIES.map((s) => {
            const ly = labelY.get(s.key) ?? y(last[s.key]);
            return (
              <g key={s.key}>
                <circle
                  cx={x(series.length - 1)}
                  cy={y(last[s.key])}
                  r={3.5}
                  className={`${styles.dot} ${styles[s.cls]}`}
                />
                <line
                  x1={x(series.length - 1) + 4}
                  y1={y(last[s.key])}
                  x2={W - M.right + 8}
                  y2={ly}
                  className={styles.leader}
                />
                <text
                  x={W - M.right + 12}
                  y={ly + 4}
                  className={`${styles.endLabel} ${styles[`lbl_${s.cls}`]}`}
                >
                  {s.label}
                </text>
              </g>
            );
          })}

          {point && hover !== null && (
            <g pointerEvents="none">
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={M.top}
                y2={H - M.bottom}
                className={styles.cross}
              />
              {SERIES.map((s) => (
                <circle
                  key={s.key}
                  cx={x(hover)}
                  cy={y(point[s.key])}
                  r={4}
                  className={`${styles.dot} ${styles[s.cls]}`}
                />
              ))}
            </g>
          )}
          <rect
            x={M.left}
            y={M.top}
            width={pw}
            height={ph}
            fill="transparent"
            onPointerMove={(e) => {
              const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
              const rel = (e.clientX - r.left) / r.width;
              setHover(
                Math.min(series.length - 1, Math.max(0, Math.round(rel * (series.length - 1)))),
              );
            }}
            onPointerLeave={() => setHover(null)}
          />
        </svg>

        {point && hover !== null && (
          <div
            className={styles.tip}
            style={{
              left: tipRight ? undefined : x(hover) + 12,
              right: tipRight ? W - x(hover) + 12 : undefined,
            }}
            aria-hidden="true"
          >
            <p className={styles.tipDate}>{dateLabel(point.date)}</p>
            {SERIES.map((s) => (
              <p key={s.key} className={styles.tipRow}>
                <span className={`${styles.swatch} ${styles[`sw_${s.cls}`]}`} />
                <span>{s.label}</span>
                <span>{percentSigned(point[s.key], 1)}</span>
              </p>
            ))}
          </div>
        )}

        <div className={shared.srOnly}>
          <table>
            <caption>Cumulative return by component, sampled through the window</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Total</th>
                <th scope="col">Basket</th>
                <th scope="col">Fees</th>
                <th scope="col">Residual</th>
              </tr>
            </thead>
            <tbody>
              {sample.map((p) => (
                <tr key={p.date}>
                  <th scope="row">{dateLabel(p.date)}</th>
                  <td>{percentSigned(p.total, 1)}</td>
                  <td>{percentSigned(p.basket, 1)}</td>
                  <td>{percentSigned(p.fees, 1)}</td>
                  <td>{percentSigned(p.residual, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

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
  const cg = model.sources.find((s) => s.id === "cg-market-chart")?.attribution ?? {
    text: "Data provided by CoinGecko",
    href: COINGECKO_HREF,
  };

  return (
    <section id="history" className={shared.card} aria-labelledby={`${uid}-h`}>
      <div className={shared.cardHead}>
        <h2 id={`${uid}-h`} className={shared.h2}>
          Where JLP's return came from
        </h2>
        {model.meta.available.history && !failed ? (
          <fieldset className={`${shared.segmented} ${styles.windowTabs}`}>
            <legend>Window</legend>
            {WINDOWS.map((w) => (
              <label key={String(w.id)} className={shared.segment}>
                <input
                  type="radio"
                  name={`${uid}-window`}
                  checked={inputs.decompositionWindow === w.id}
                  onChange={() => onChange({ decompositionWindow: w.id })}
                />
                <span>
                  <span className={styles.winFull}>{w.label}</span>
                  <span className={styles.winShort} aria-hidden="true">
                    {w.short}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
      </div>

      <p className={shared.lede}>
        Daily JLP return decomposed into SOL, ETH and BTC basket move, fee income, and trader PnL
        residual.
      </p>

      {!model.meta.available.history || failed ? (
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
          <div className={styles.metaBar}>
            <span className={styles.range}>
              {dateLabel(d.startDate)} to {dateLabel(d.endDate)} ({plain(d.days, 0)} days)
            </span>
            <span className={d.betaSum.agrees ? styles.betaGood : styles.betaWarn}>
              Beta {plain(d.betaSum.realized, 3)} vs onchain {plain(d.betaSum.onchain, 3)}:{" "}
              {d.betaSum.agrees ? "These agree." : "These do not agree."}
            </span>
          </div>

          <div className={styles.tiles}>
            <div className={styles.tile}>
              <span className={styles.tileLabel}>
                <span className={`${styles.tileDot} ${styles.sw_total}`} aria-hidden="true" />
                Total return
              </span>
              <span className={styles.tileVal}>
                <Num
                  figure={d.totals.totalPct}
                  text={percentSigned(d.totals.totalPct.value, 1)}
                  label="total return"
                />
              </span>
              <span className={styles.tileSub}>
                Compounded{" "}
                <Num
                  figure={d.compoundedTotalPct}
                  text={percentSigned(d.compoundedTotalPct.value, 1)}
                  label="compounded return"
                />
              </span>
            </div>

            <div className={styles.tile}>
              <span className={styles.tileLabel}>
                <span className={`${styles.tileDot} ${styles.sw_fees}`} aria-hidden="true" />
                Fee revenue
              </span>
              <span className={`${styles.tileVal} ${shared.pos}`}>
                <Num
                  figure={d.totals.feesPct}
                  text={percentSigned(d.totals.feesPct.value, 1)}
                  label="fee return"
                />
              </span>
              <span className={styles.tileSub}>Protocol fee income</span>
            </div>

            <div className={styles.tile}>
              <span className={styles.tileLabel}>
                <span className={`${styles.tileDot} ${styles.sw_basket}`} aria-hidden="true" />
                Price move
              </span>
              <span
                className={`${styles.tileVal} ${
                  d.totals.basketPct.value >= 0 ? shared.pos : styles.amberVal
                }`}
              >
                <Num
                  figure={d.totals.basketPct}
                  text={percentSigned(d.totals.basketPct.value, 1)}
                  label="basket return"
                />
              </span>
              <span className={styles.tileSub}>SOL, ETH and BTC</span>
            </div>

            <div className={styles.tile}>
              <span className={styles.tileLabel}>
                <span className={`${styles.tileDot} ${styles.sw_residual}`} aria-hidden="true" />
                Trader PnL residual
              </span>
              <span
                className={`${styles.tileVal} ${
                  d.totals.residualPct.value >= 0 ? shared.pos : shared.neg
                }`}
              >
                <Num
                  figure={d.totals.residualPct}
                  text={percentSigned(d.totals.residualPct.value, 1)}
                  label="residual"
                />
              </span>
              <span className={styles.tileSub}>Unexplained daily drift</span>
            </div>
          </div>

          <Chart model={model} />

          <div className={styles.beta}>
            <div className={styles.betaHead}>
              <h3 className={shared.h3}>Realized beta vs onchain delta</h3>
              <p className={styles.betaSummary}>
                Measured total exposure {plain(d.betaSum.realized, 3)} ± {plain(d.betaSum.se, 3)}{" "}
                against onchain {plain(d.betaSum.onchain, 3)}.
              </p>
            </div>
            <div className={shared.tableWrap}>
              <table className={`${shared.table} ${styles.betaTable}`}>
                <caption className={shared.srOnly}>Beta by asset</caption>
                <thead>
                  <tr>
                    <th scope="col">Asset</th>
                    <th scope="col">
                      <span className={styles.headFull}>Measured beta</span>
                      <span className={styles.headShort} aria-hidden="true">
                        Beta
                      </span>
                    </th>
                    <th scope="col">
                      <span className={styles.headFull}>Onchain delta share</span>
                      <span className={styles.headShort} aria-hidden="true">
                        Onchain
                      </span>
                    </th>
                    <th scope="col">Reading</th>
                  </tr>
                </thead>
                <tbody>
                  {d.betas.map((b) => (
                    <tr key={b.symbol}>
                      <td className={styles.betaSym}>{b.symbol}</td>
                      <td className={shared.num}>
                        {plain(b.beta, 3)} ± {plain(b.se, 3)}
                      </td>
                      <td className={shared.num}>{plain(b.onchainDeltaShare, 3)}</td>
                      <td>
                        <span className={b.noisy ? styles.readingWarn : styles.readingGood}>
                          {b.noisy ? "Noisy" : "Clear"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <p className={shared.note}>{d.startReason}.</p>
          <div className={shared.attribution}>
            <p>
              JLP and spot prices from CoinGecko. Fee income is from DeFiLlama. The split is
              calculated by JLPHedge.
            </p>
            <a href={cg.href} target="_blank" rel="noreferrer">
              {cg.text}
            </a>
          </div>
        </>
      )}
    </section>
  );
}
