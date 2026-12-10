"use client";

import { useEffect, useId, useState } from "react";
import type { AssetSymbol, DeskModel } from "../../lib/desk";
import { Num } from "./How";
import styles from "./Balance.module.css";
import { money, moneyCompact, percent, plain } from "./fmt";
import shared from "./shared.module.css";
import { niceTicks, useWidth } from "./useWidth";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];

const ROW_H = 74;
const STABLE_H = 52;
const LABEL_Y = 14;
const BAR_H = 18;
const TOP = 6;

interface Row {
  symbol: AssetSymbol;
  exposure: number;
  hedge: number;
  naive: number;
}

function balanceRows(model: DeskModel): Row[] {
  return ASSETS.map((symbol) => {
    const exposure = model.balance.exposure.find((e) => e.symbol === symbol)?.usd ?? 0;
    const h = model.balance.hedge.find((e) => e.symbol === symbol);
    return { symbol, exposure, hedge: h?.usd ?? 0, naive: h?.naiveUsd ?? 0 };
  });
}

/** Plain-words summary, generated from the model so it always matches the chart. */
export function balanceSentence(model: DeskModel, hedgeRatio: number): string {
  const amount = model.position.jlpAmount;
  const positionUsd = model.position.positionUsd.value;
  const parts = model.balance.exposure.map((e) => `${money(e.usd)} of ${e.symbol}`);
  const list =
    parts.length > 1
      ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
      : (parts[0] ?? "");
  let text = `Your ${plain(amount, amount < 100 ? 2 : 0)} JLP holds ${list} after traders' positions.`;

  const weighted = model.assets
    .filter((a) => !a.isStable)
    .map((a) => {
      const byDelta = model.balance.exposure.find((e) => e.symbol === a.symbol)?.usd ?? 0;
      const byWeight = (a.weightPct.value / 100) * positionUsd;
      return { symbol: a.symbol, byDelta, byWeight, gap: Math.abs(byWeight - byDelta) };
    })
    .sort((a, b) => b.gap - a.gap)[0];
  if (weighted && positionUsd > 0) {
    text += ` The pool weights alone would say ${money(weighted.byWeight)} of ${weighted.symbol}.`;
  }

  const net = model.balance.netDeltaAfterHedgeUsd;
  if (Math.abs(net) >= 1) {
    text += ` At a ${percent(hedgeRatio * 100, 0)} hedge ratio you are left ${money(Math.abs(net))} ${net > 0 ? "long" : "short"} (${percent(Math.abs(model.balance.netDeltaAfterHedgePct), 1)} of the position).`;
  } else {
    text += " With the shorts below, your net delta is zero.";
  }
  return text;
}

export function Balance({ model, hedgeRatio }: { model: DeskModel; hedgeRatio: number }) {
  const uid = useId().replace(/:/g, "");
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const rows = balanceRows(model);
  const stable = model.balance.stableUsd;
  const net = model.balance.netDeltaAfterHedgeUsd;
  const netPct = model.balance.netDeltaAfterHedgePct;

  const W = Math.max(280, width);
  const gutter = 64;
  const left = 2;
  const right = W - gutter;
  const dMaxRaw = Math.max(1, stable, net, ...rows.flatMap((r) => [r.exposure, r.hedge, r.naive]));
  const dMinRaw = Math.min(0, net * 1.15);
  // Leave a little room past the longest bar so its end label never meets the next element.
  const dMax = dMaxRaw * 1.02;
  const x = (v: number) => left + ((v - dMinRaw) / (dMax - dMinRaw)) * (right - left);
  const x0 = x(0);
  const grow = (v: number) => (drawn ? Math.max(0, v) : 0);
  const barW = (v: number) => Math.max(0, x(grow(v)) - x0);

  const rowsH = rows.length * ROW_H;
  const stableY = TOP + rowsH;
  const axisY = stableY + STABLE_H + 46;
  const H = axisY + 34;
  const ticks = niceTicks(Math.min(0, dMinRaw), dMax, Math.max(2, Math.floor((right - left) / 90)));

  const needleX = x(net);
  const needleLabel = `Net delta ${money(net)} (${percent(netPct, 1)})`;
  const labelW = needleLabel.length * 7.2;
  const flip = needleX + 10 + labelW > W - 2;

  const title = "The balance: what your JLP exposes you to against the shorts that offset it";
  const desc = `Above each axis is your exposure in dollars, below it the short hedge. Net delta after the hedge is ${money(net)}.`;

  return (
    <section className={shared.section} aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2}>
        The balance
      </h2>
      <p className={shared.lede}>{balanceSentence(model, hedgeRatio)}</p>
      <p className={styles.yield}>
        Net yield after funding:{" "}
        <strong>
          <Num
            figure={model.apy.netApyOnCapitalPct}
            text={percent(model.apy.netApyOnCapitalPct.value, 1)}
            label="net yield on capital"
          />
        </strong>{" "}
        on capital, against {percent(model.apy.unhedgedApyPct.value, 1)} unhedged.
      </p>

      <div ref={wrapRef} className={styles.wrap}>
        <svg
          className={styles.svg}
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          role="img"
          aria-labelledby={`${uid}-t ${uid}-d`}
        >
          <title id={`${uid}-t`}>{title}</title>
          <desc id={`${uid}-d`}>{desc}</desc>
          <defs>
            <pattern
              id={`${uid}-hatch`}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="6" height="6" className={styles.hatchGround} />
              <line x1="0" y1="0" x2="0" y2="6" className={styles.hatchLine} />
            </pattern>
          </defs>

          {ticks.map((t) => (
            <line key={t} x1={x(t)} x2={x(t)} y1={TOP} y2={axisY} className={styles.grid} />
          ))}

          {rows.map((r, i) => {
            const y = TOP + i * ROW_H;
            const expY = y + LABEL_Y + 6;
            const spineY = expY + BAR_H + 2;
            const hedY = spineY + 3;
            const solid = Math.min(r.hedge, r.exposure);
            const gap = r.exposure - r.hedge;
            const gapFrom = Math.min(r.hedge, r.exposure);
            const gapTo = Math.max(r.hedge, r.exposure);
            const laneEnd = Math.max(r.hedge, r.exposure, r.naive);
            return (
              <g key={r.symbol}>
                <text x={left} y={y + LABEL_Y} className={styles.rowLabel}>
                  {r.symbol}
                </text>
                <line x1={left} x2={right} y1={spineY} y2={spineY} className={styles.spine} />
                <line
                  x1={x0}
                  x2={x0}
                  y1={expY - 2}
                  y2={hedY + BAR_H + 2}
                  className={styles.origin}
                />
                <rect
                  className={styles.exposure}
                  x={x0}
                  y={expY}
                  height={BAR_H}
                  width={barW(r.exposure)}
                  style={{ width: barW(r.exposure) }}
                >
                  <title>{`${r.symbol} exposure ${money(r.exposure)}`}</title>
                </rect>
                <text
                  className={styles.value}
                  y={expY + BAR_H - 2}
                  style={{ transform: `translateX(${x(grow(r.exposure)) + 6}px)` }}
                >
                  {money(r.exposure)}
                </text>

                <rect
                  className={styles.hedge}
                  x={x0}
                  y={hedY}
                  height={BAR_H}
                  width={barW(solid)}
                  style={{ width: barW(solid) }}
                >
                  <title>{`${r.symbol} short ${money(r.hedge)}`}</title>
                </rect>
                {Math.abs(gap) > 0.5 && (
                  <rect
                    className={styles.residual}
                    y={hedY}
                    height={BAR_H}
                    x={x(grow(gapFrom))}
                    width={Math.max(0, x(grow(gapTo)) - x(grow(gapFrom)))}
                    style={{
                      fill: `url(#${uid}-hatch)`,
                      x: x(grow(gapFrom)),
                      width: Math.max(0, x(grow(gapTo)) - x(grow(gapFrom))),
                    }}
                  >
                    <title>
                      {gap > 0
                        ? `${r.symbol} unhedged ${money(gap)}`
                        : `${r.symbol} over-hedged by ${money(-gap)}`}
                    </title>
                  </rect>
                )}
                {r.naive > 0 && (
                  <rect
                    className={styles.naive}
                    x={x0}
                    y={hedY - 1}
                    height={BAR_H + 2}
                    width={barW(r.naive)}
                    rx={2}
                    style={{ width: barW(r.naive) }}
                  >
                    <title>{`${r.symbol} pool-weight hedge ${money(r.naive)}`}</title>
                  </rect>
                )}
                <text
                  className={styles.value}
                  y={hedY + BAR_H - 2}
                  style={{ transform: `translateX(${x(grow(laneEnd)) + 6}px)` }}
                >
                  {money(r.hedge)}
                </text>
              </g>
            );
          })}

          <g>
            <text x={left} y={stableY + LABEL_Y} className={styles.rowLabel}>
              Stablecoins and fixed claims
            </text>
            <rect
              className={styles.stable}
              x={x0}
              y={stableY + LABEL_Y + 6}
              height={BAR_H}
              width={barW(stable)}
              style={{ width: barW(stable) }}
            >
              <title>{`Stablecoins and fixed claims ${money(stable)}, not hedged`}</title>
            </rect>
            <text
              className={styles.value}
              y={stableY + LABEL_Y + 6 + BAR_H - 2}
              style={{ transform: `translateX(${x(grow(stable)) + 6}px)` }}
            >
              {money(stable)}
            </text>
          </g>

          <line x1={x0} x2={x0} y1={stableY + LABEL_Y + 4} y2={axisY} className={styles.origin} />
          <line x1={left} x2={right} y1={axisY} y2={axisY} className={styles.axis} />
          {ticks.map((t) => (
            <g key={`t${t}`}>
              <line x1={x(t)} x2={x(t)} y1={axisY} y2={axisY + 5} className={styles.axis} />
              <text
                x={x(t)}
                y={axisY + 20}
                textAnchor={x(t) < left + 16 ? "start" : "middle"}
                className={styles.tick}
              >
                {moneyCompact(t)}
              </text>
            </g>
          ))}

          <g
            className={styles.needle}
            style={{ transform: `translateX(${needleX}px)` }}
            aria-hidden="true"
          >
            <line x1={0} x2={0} y1={axisY - 26} y2={axisY + 1} className={styles.needleLine} />
            <path
              d="M -6 -1 L 6 -1 L 0 9 Z"
              transform={`translate(0 ${axisY - 36})`}
              className={styles.needleHead}
            />
            <text
              x={flip ? -10 : 10}
              y={axisY - 28}
              textAnchor={flip ? "end" : "start"}
              className={styles.needleText}
            >
              {needleLabel}
            </text>
          </g>
        </svg>
      </div>

      <ul className={styles.legend} aria-label="Chart key">
        <li>
          <svg width="22" height="12" aria-hidden="true">
            <rect width="22" height="12" rx="2" className={styles.exposure} />
          </svg>
          Exposure inside your JLP
        </li>
        <li>
          <svg width="22" height="12" aria-hidden="true">
            <rect width="22" height="12" rx="2" className={styles.hedge} />
          </svg>
          Short hedge
        </li>
        <li>
          <svg width="22" height="12" aria-hidden="true">
            <rect x="1" y="1" width="20" height="10" rx="2" className={styles.naive} />
          </svg>
          Pool-weight hedge, for comparison
        </li>
        <li>
          <svg width="22" height="12" aria-hidden="true">
            <defs>
              <pattern
                id={`${uid}-hatch-key`}
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="6" height="6" className={styles.hatchGround} />
                <line x1="0" y1="0" x2="0" y2="6" className={styles.hatchLine} />
              </pattern>
            </defs>
            <rect
              width="22"
              height="12"
              rx="2"
              fill={`url(#${uid}-hatch-key)`}
              className={styles.residualKey}
            />
          </svg>
          Unhedged
        </li>
      </ul>

      <div className={shared.srOnly}>
        <table>
          <caption>Exposure and hedge by asset, in US dollars</caption>
          <thead>
            <tr>
              <th scope="col">Asset</th>
              <th scope="col">Exposure</th>
              <th scope="col">Short hedge</th>
              <th scope="col">Pool-weight hedge</th>
              <th scope="col">Unhedged</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.symbol}>
                <th scope="row">{r.symbol}</th>
                <td>{money(r.exposure)}</td>
                <td>{money(r.hedge)}</td>
                <td>{money(r.naive)}</td>
                <td>{money(Math.abs(r.exposure - r.hedge) < 0.5 ? 0 : r.exposure - r.hedge)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">Stablecoins and fixed claims</th>
              <td>{money(stable)}</td>
              <td>{money(0)}</td>
              <td>{money(0)}</td>
              <td>{money(stable)}</td>
            </tr>
            <tr>
              <th scope="row">Net delta after hedge</th>
              <td colSpan={4}>{`${money(net)} (${percent(netPct, 1)} of the position)`}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
