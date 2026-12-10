"use client";

import { useEffect, useId, useState } from "react";
import type { AssetSymbol, DeskModel } from "../../lib/desk";
import styles from "./Balance.module.css";
import { money, percent, percentSigned, plain } from "./fmt";
import { orderParts } from "./Orders";
import shared from "./shared.module.css";
import { niceTicks, useWidth } from "./useWidth";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];

const AXIS = 3;
const LANE_GAP = 6;
const SEG_GAP = 3;

interface Row {
  symbol: AssetSymbol;
  exposure: number;
  hedge: number;
  naive: number;
  size: string;
  venue: string;
  fundingAprPct: number | null;
}

function balanceRows(model: DeskModel): Row[] {
  return ASSETS.map((symbol) => {
    const exposure = model.balance.exposure.find((e) => e.symbol === symbol)?.usd ?? 0;
    const h = model.balance.hedge.find((e) => e.symbol === symbol);
    const leg = model.ticket.find((t) => t.symbol === symbol);
    const parts = leg ? orderParts(leg) : { size: "", venue: "" };
    const fundingAprPct = leg
      ? leg.fundingAprPct.value
      : (model.consensusFundingAprPct[symbol]?.value ?? null);
    return {
      symbol,
      exposure,
      hedge: h?.usd ?? 0,
      naive: h?.naiveUsd ?? 0,
      size: parts.size,
      venue: parts.venue,
      fundingAprPct,
    };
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

/** Conservative text width estimate so in-bar labels never clip. */
const est = (text: string, px: number) => text.length * px * 0.62;

/** Format all axis ticks in one consistent unit (e.g. $0, $5K, $10K, $15K, $20K). */
function formatAxisTick(value: number, step: number, maxTick: number): string {
  if (value === 0) return "$0";
  const scale = maxTick >= 1e9 ? 1e9 : maxTick >= 1e6 ? 1e6 : maxTick >= 1e3 ? 1e3 : 1;
  const suffix = scale === 1e9 ? "B" : scale === 1e6 ? "M" : scale === 1e3 ? "K" : "";
  const scaled = value / scale;
  const decimals = step < scale && !Number.isInteger(scaled) ? 1 : 0;
  return `$${plain(scaled, decimals)}${suffix}`;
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
  const isNeutral = Math.abs(net) < 1;

  const W = Math.max(260, width);
  const narrow = W < 520;
  const padX = 4;
  const innerW = W - padX * 2;
  const BAR = narrow ? 44 : 58;
  const nameFont = narrow ? 11 : 12;
  const bigFont = narrow ? 14 : 17;

  const totalExp = rows.reduce((s, r) => s + r.exposure, 0);
  const totalHedge = rows.reduce((s, r) => s + r.hedge, 0);
  const totalNaive = rows.reduce((s, r) => s + r.naive, 0);
  const domain = Math.max(1, totalExp, totalHedge, totalNaive);
  const x = (v: number) => padX + (Math.max(0, v) / domain) * innerW;
  const wScale = (v: number) => (Math.max(0, v) / domain) * innerW;
  const grow = (v: number) => (drawn ? v : 0);

  const segs = (side: "exp" | "sh") => {
    let acc = 0;
    return rows.map((r) => {
      const value = side === "exp" ? r.exposure : r.hedge;
      const start = acc;
      acc += value;
      const xs = x(start);
      const xe = x(acc);
      return { row: r, value, xs, xe, w: xe - xs };
    });
  };
  const expSegs = segs("exp");
  const hedSegs = segs("sh");

  const gap = totalExp - totalHedge;
  const hasGap = Math.abs(gap) >= 0.5;
  const under = gap > 0;
  const xEnd = x(Math.max(totalExp, totalHedge));
  const gapW = wScale(Math.abs(gap));

  const gapText = under ? `Unhedged ${money(gap)}` : `Over-hedged ${money(-gap)}`;
  const gapInside = hasGap && gapW >= est(gapText, 12) + 18;

  const rawTicks = niceTicks(0, domain, narrow ? 4 : 5).filter((v) => v >= 0 && v <= domain * 1.001);
  const tickStep = rawTicks.length >= 2 ? rawTicks[1]! - rawTicks[0]! : domain;
  const maxTick = rawTicks[rawTicks.length - 1] ?? domain;
  const ticks: number[] = [];
  for (const v of rawTicks) {
    const px = x(v);
    const prev = ticks.length ? x(ticks[ticks.length - 1]!) : -Infinity;
    if (ticks.length === 0 || px - prev >= 34) ticks.push(v);
  }

  const TOP_ROW = 14;
  const TICK_ROW = 31;
  const upperTop = TICK_ROW + 9;
  const axisTop = upperTop + BAR + LANE_GAP;
  const axisMid = axisTop + AXIS / 2;
  const lowerTop = axisTop + AXIS + LANE_GAP;
  const lowerBot = lowerTop + BAR;
  const footBase = lowerBot + 24;
  const H = footBase + (narrow ? 20 : 6);

  const title = "The balance: what your JLP exposes you to, mirrored by the shorts that offset it";
  const desc = `Above the axis is your exposure to SOL, ETH and BTC, ${money(totalExp)} in all. Below it are the shorts, ${money(totalHedge)}. Net delta after the hedge is ${money(net)}.`;

  const renderSegLabel = (
    side: "exp" | "sh",
    s: { row: Row; value: number; xs: number; w: number },
    top: number,
  ) => {
    if (s.value <= 0) return null;
    const avail = s.w - SEG_GAP;
    const primary = side === "exp" ? s.row.symbol : s.row.venue || s.row.symbol;
    const amount = side === "exp" ? money(s.value) : `${s.row.size} ${s.row.symbol}`;
    const fitsFull =
      avail >= Math.max(est(primary, nameFont), est(amount, bigFont)) + 20 && avail >= 92;
    const fitsSymbol = !fitsFull && avail >= 22;
    const cx = s.xs + s.w / 2;

    if (!fitsFull && !fitsSymbol) {
      const outsideY = side === "exp" ? top - 6 : top + BAR + 12;
      const tickY1 = side === "exp" ? top - 1 : top + BAR + 1;
      const tickY2 = side === "exp" ? top - 4 : top + BAR + 4;
      return (
        <g
          key={`${side}-${s.row.symbol}-label`}
          className={styles.outsideLabelGroup}
          style={{ opacity: drawn ? 1 : 0 }}
          aria-hidden="true"
        >
          <line x1={cx} x2={cx} y1={tickY1} y2={tickY2} className={styles.outsideTick} />
          <text
            x={Math.min(W - 14, Math.max(14, cx))}
            y={outsideY}
            textAnchor="middle"
            className={styles.outsideLabel}
          >
            {s.row.symbol}
          </text>
        </g>
      );
    }

    return (
      <g
        key={`${side}-${s.row.symbol}-label`}
        className={styles.label}
        data-side={side}
        data-asset={s.row.symbol}
        style={{ opacity: drawn ? 1 : 0 }}
        aria-hidden="true"
      >
        {fitsFull ? (
          <>
            <text
              x={s.xs + SEG_GAP / 2 + 10}
              y={top + BAR / 2 - (narrow ? 3 : 4)}
              className={styles.name}
              fontSize={nameFont}
            >
              {primary}
            </text>
            <text
              x={s.xs + SEG_GAP / 2 + 10}
              y={top + BAR / 2 + bigFont - (narrow ? 2 : 2)}
              className={styles.amount}
              fontSize={bigFont}
            >
              {amount}
            </text>
          </>
        ) : (
          <text
            x={cx}
            y={top + BAR / 2 + 3.5}
            textAnchor="middle"
            className={styles.compactLabel}
            fontSize={avail >= 36 ? 12 : 10}
          >
            {s.row.symbol}
          </text>
        )}
      </g>
    );
  };

  const segRect = (
    side: "exp" | "sh",
    s: { row: Row; value: number; xs: number; xe: number; w: number },
    top: number,
  ) => {
    const w = Math.max(0, s.w - SEG_GAP);
    return (
      <rect
        key={`${side}-${s.row.symbol}`}
        className={styles.seg}
        data-side={side}
        data-asset={s.row.symbol}
        x={s.xs + SEG_GAP / 2}
        y={top}
        height={BAR}
        width={grow(w)}
        rx={5}
        style={{ x: s.xs + SEG_GAP / 2, width: grow(w) }}
      >
        <title>
          {side === "exp"
            ? `${s.row.symbol} exposure ${money(s.value)}`
            : `${s.row.symbol} short ${money(s.value)}${s.row.venue ? ` on ${s.row.venue}` : ""}`}
        </title>
      </rect>
    );
  };

  return (
    <section id="balance" className={shared.card} aria-labelledby={`${uid}-h`}>
      <div className={styles.head}>
        <h2 id={`${uid}-h`} className={shared.h2}>
          The balance
        </h2>
        <ul className={styles.legend} aria-label="Chart key">
          <li>
            <span className={styles.dotExp} aria-hidden="true" />
            Long JLP exposure
          </li>
          <li>
            <span className={styles.dotShort} aria-hidden="true" />
            Short perp hedge
          </li>
          <li>
            <span className={styles.dotGhost} aria-hidden="true" />
            Pool-weight hedge
          </li>
          <li>
            <span className={styles.dotGap} aria-hidden="true" />
            Unhedged
          </li>
        </ul>
      </div>

      <p className={styles.sentence}>{balanceSentence(model, hedgeRatio)}</p>

      <div className={styles.chartWell}>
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
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="8" height="8" className={styles.hatchGround} />
                <line x1="0" y1="0" x2="0" y2="8" className={styles.hatchLine} />
              </pattern>
            </defs>

            {/* Subtle vertical dollar gridlines with uniform rounded ticks */}
            {ticks.map((val, idx) => {
              const gx = x(val);
              const isFirst = idx === 0;
              const nearRight = gx > W - padX - 18;
              const anchor = isFirst ? "start" : nearRight ? "end" : "middle";
              return (
                <g key={val} aria-hidden="true">
                  {val > 0 ? (
                    <line
                      x1={gx}
                      x2={gx}
                      y1={upperTop - 4}
                      y2={lowerBot + 6}
                      className={styles.gridLine}
                    />
                  ) : null}
                  <text
                    x={nearRight ? Math.min(gx, W - padX) : gx}
                    y={TICK_ROW}
                    textAnchor={anchor}
                    className={styles.tickLabel}
                  >
                    {formatAxisTick(val, tickStep, maxTick)}
                  </text>
                </g>
              );
            })}

            <text x={padX} y={TOP_ROW} className={styles.laneTitle}>
              {`Long exposure ${money(totalExp)}`}
            </text>

            {/* Long exposure lane */}
            {expSegs.map((s) => segRect("exp", s, upperTop))}

            {/* Over-hedged hatch in exposure lane */}
            {hasGap && !under && (
              <rect
                className={styles.gap}
                x={x(totalExp) + SEG_GAP / 2}
                y={upperTop}
                height={BAR}
                width={Math.max(0, grow(gapW - SEG_GAP))}
                rx={5}
                style={{ x: x(totalExp) + SEG_GAP / 2, width: Math.max(0, grow(gapW - SEG_GAP)) }}
                fill={`url(#${uid}-hatch)`}
              >
                <title>{`Over-hedged by ${money(-gap)}`}</title>
              </rect>
            )}

            {/* Zero axis */}
            <rect
              className={styles.axis}
              x={padX}
              y={axisTop}
              width={innerW}
              height={AXIS}
              rx={1.5}
            />

            {/* Short hedge lane */}
            {hedSegs.map((s) => segRect("sh", s, lowerTop))}

            {/* Unhedged hatch in shorts lane */}
            {hasGap && under && (
              <rect
                className={styles.gap}
                x={x(totalHedge) + SEG_GAP / 2}
                y={lowerTop}
                height={BAR}
                width={Math.max(0, grow(gapW - SEG_GAP))}
                rx={5}
                style={{
                  x: x(totalHedge) + SEG_GAP / 2,
                  width: Math.max(0, grow(gapW - SEG_GAP)),
                }}
                fill={`url(#${uid}-hatch)`}
              >
                <title>{`Unhedged ${money(gap)}`}</title>
              </rect>
            )}

            {/* Dashed pool-weight comparison ghost */}
            <rect
              className={styles.ghost}
              x={padX + 1}
              y={lowerTop - 2}
              height={BAR + 4}
              width={Math.max(0, grow(wScale(totalNaive)) - 2)}
              style={{ width: Math.max(0, grow(wScale(totalNaive)) - 2) }}
              rx={6}
            >
              <title>{`Pool-weight hedge ${money(totalNaive)}`}</title>
            </rect>

            {/* In-bar labels */}
            {expSegs.map((s) => renderSegLabel("exp", s, upperTop))}
            {hedSegs.map((s) => renderSegLabel("sh", s, lowerTop))}

            {hasGap && gapInside && (
              <text
                className={styles.gapText}
                x={x(Math.min(totalExp, totalHedge)) + gapW / 2}
                y={(under ? lowerTop : upperTop) + BAR / 2 + 4}
                textAnchor="middle"
              >
                {gapText}
              </text>
            )}

            {/* Diamond net-delta marker on axis */}
            <g
              className={styles.needle}
              style={{ transform: `translate(${Math.min(W - 9, grow(xEnd))}px, ${axisMid}px)` }}
              aria-hidden="true"
            >
              <path
                d="M 0 -8 L 8 0 L 0 8 L -8 0 Z"
                className={isNeutral ? styles.diamondNeutral : styles.diamondOpen}
              />
            </g>

            {/* Footer captions */}
            <text x={padX} y={footBase} className={styles.laneTitle}>
              {`Short hedges ${money(totalHedge)}`}
            </text>
            <text
              x={narrow ? padX : W - padX}
              y={narrow ? footBase + 16 : footBase}
              textAnchor={narrow ? "start" : "end"}
              className={styles.ghostCaption}
            >
              {`Pool-weight hedge ${money(totalNaive)}`}
            </text>
          </svg>
        </div>
      </div>

      {/* Visible Pool Custody Breakdown Table (Jupiter Perps composition style) */}
      <div className={styles.breakdownWrap}>
        <div className={shared.tableWrap}>
          <table className={`${shared.table} ${styles.breakdownTable}`}>
            <caption className={shared.srOnly}>Exposure and hedge by asset, in US dollars</caption>
            <thead>
              <tr>
                <th scope="col">Asset</th>
                <th scope="col">Exposure</th>
                <th scope="col">Pool-weight hedge</th>
                <th scope="col">Short hedge</th>
                <th scope="col">Funding APR</th>
                <th scope="col">Unhedged</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const unhedged = Math.abs(r.exposure - r.hedge) < 0.5 ? 0 : r.exposure - r.hedge;
                return (
                  <tr key={r.symbol}>
                    <td className={styles.cellAsset}>
                      <span className={styles.assetCell}>
                        <span
                          className={styles.assetSwatch}
                          data-asset={r.symbol}
                          aria-hidden="true"
                        />
                        <span className={styles.assetSym}>{r.symbol}</span>
                        {r.venue ? <span className={styles.assetVenue}>{r.venue}</span> : null}
                      </span>
                    </td>
                    <td data-label="Exposure" className={`${shared.num} ${styles.cellExp}`}>
                      {money(r.exposure)}
                    </td>
                    <td
                      data-label="Pool-wt"
                      className={`${shared.num} ${styles.mutedCell} ${styles.cellNaive}`}
                    >
                      {money(r.naive)}
                    </td>
                    <td data-label="Short" className={`${shared.num} ${styles.cellShort}`}>
                      {money(r.hedge)}
                    </td>
                    <td
                      data-label="Funding"
                      className={`${shared.num} ${styles.cellFunding} ${
                        r.fundingAprPct === null
                          ? styles.mutedCell
                          : r.fundingAprPct >= 0
                            ? shared.pos
                            : shared.neg
                      }`}
                    >
                      {r.fundingAprPct === null ? "None" : percentSigned(r.fundingAprPct, 1)}
                    </td>
                    <td
                      data-label="Unhedged"
                      className={`${shared.num} ${styles.cellUnhedged} ${
                        Math.abs(unhedged) >= 1 ? shared.neg : shared.pos
                      }`}
                    >
                      {money(unhedged)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className={styles.stableRow}>
          <span>
            Stablecoins and fixed claims (not drawn): <strong>{money(stable)}</strong>
          </span>
          <span>
            Net delta after hedge:{" "}
            <strong className={isNeutral ? shared.pos : shared.neg}>
              {isNeutral ? "$0 (0.0%)" : `${money(net)} (${percent(netPct, 1)})`}
            </strong>
          </span>
        </div>
      </div>
    </section>
  );
}
