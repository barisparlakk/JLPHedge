"use client";

import { useEffect, useId, useState } from "react";
import type { AssetSymbol, DeskModel } from "../../lib/desk";
import styles from "./Balance.module.css";
import { money, percent, plain } from "./fmt";
import { orderParts } from "./Orders";
import shared from "./shared.module.css";
import { useWidth } from "./useWidth";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];

/** Axis thickness, the gap between segments and the room kept right of the bars for the net delta readout. */
const AXIS = 12;
const SEG_GAP = 2;
const GUTTER = 212;
const ROW = 20;

interface Row {
  symbol: AssetSymbol;
  exposure: number;
  hedge: number;
  naive: number;
  size: string;
  venue: string;
}

function balanceRows(model: DeskModel): Row[] {
  return ASSETS.map((symbol) => {
    const exposure = model.balance.exposure.find((e) => e.symbol === symbol)?.usd ?? 0;
    const h = model.balance.hedge.find((e) => e.symbol === symbol);
    const leg = model.ticket.find((t) => t.symbol === symbol);
    const parts = leg ? orderParts(leg) : { size: "", venue: "" };
    return {
      symbol,
      exposure,
      hedge: h?.usd ?? 0,
      naive: h?.naiveUsd ?? 0,
      size: parts.size,
      venue: parts.venue,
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

/** Rough text width for fit decisions; deliberately a little wide so a label never touches the bar end. */
const est = (text: string, px: number, em: number) => text.length * px * em;

interface Outside {
  key: string;
  text: string;
  x: number;
  w: number;
  anchorX: number;
  row: number;
}

/** Place outside labels on the first row where they don't touch an earlier one. */
function layoutOutside(
  items: Array<{ key: string; text: string; cx: number; anchorX: number }>,
  maxX: number,
  px: number,
): { placed: Outside[]; rows: number } {
  const rowEnd: number[] = [];
  const placed: Outside[] = [];
  for (const it of [...items].sort((a, b) => a.cx - b.cx)) {
    const w = est(it.text, px, 0.6) + 4;
    const x = Math.max(0, Math.min(it.cx - w / 2, maxX - w));
    let row = 0;
    while (rowEnd[row] !== undefined && x < rowEnd[row]! + 10) row++;
    rowEnd[row] = x + w;
    placed.push({ key: it.key, text: it.text, x, w, anchorX: it.anchorX, row });
  }
  return { placed, rows: rowEnd.length };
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
  const narrow = W < 640;
  const gutter = W >= 900 ? GUTTER : 0;
  const innerW = W - gutter;
  const BAR = narrow ? 52 : 64;
  const nameFont = narrow ? 12 : 13;
  const bigFont = narrow ? 22 : 26;

  const totalExp = rows.reduce((s, r) => s + r.exposure, 0);
  const totalHedge = rows.reduce((s, r) => s + r.hedge, 0);
  const totalNaive = rows.reduce((s, r) => s + r.naive, 0);
  // One scale for both lanes and the ghost, so a longer pool-weight hedge still fits inside the band.
  const domain = Math.max(1, totalExp, totalHedge, totalNaive);
  const x = (v: number) => (Math.max(0, v) / domain) * innerW;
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

  // Inside or outside, decided per segment from the widths we will draw.
  const fitsInside = (w: number, name: string, amount: string) =>
    w - SEG_GAP >= Math.max(est(name, nameFont, 0.6), est(amount, bigFont, 0.44)) + 20;

  const expLabels = expSegs.map((s) => {
    const name = s.row.symbol;
    const amount = money(s.value);
    return { s, name, amount, inside: s.value > 0 && fitsInside(s.w, name, amount) };
  });
  const hedLabels = hedSegs.map((s) => {
    const name = s.row.venue || "No venue";
    const amount = `${s.row.size} ${s.row.symbol}`;
    return { s, name, amount, inside: s.value > 0 && fitsInside(s.w, name, amount) };
  });

  const gapText = under
    ? `Unhedged ${money(gap)}`
    : `Over-hedged ${money(-gap)}`;
  const gapW = Math.abs(x(totalExp) - x(totalHedge));
  const gapInside = hasGap && gapW >= est(gapText, 14, 0.6) + 16;

  const topOut = layoutOutside(
    expLabels
      .filter((l) => l.s.value > 0 && !l.inside)
      .map((l) => ({
        key: l.s.row.symbol,
        text: `${l.name} ${l.amount}`,
        cx: (l.s.xs + l.s.xe) / 2,
        anchorX: (l.s.xs + l.s.xe) / 2,
      })),
    W,
    13,
  );
  const botItems: Array<{ key: string; text: string; cx: number; anchorX: number }> = hedLabels
    .filter((l) => l.s.value > 0 && !l.inside)
    .map((l) => ({
      key: l.s.row.symbol,
      text: `${l.amount} on ${l.name}`,
      cx: (l.s.xs + l.s.xe) / 2,
      anchorX: (l.s.xs + l.s.xe) / 2,
    }));
  if (hasGap && !gapInside && under) {
    botItems.push({
      key: "gap",
      text: gapText,
      cx: (x(totalExp) + x(totalHedge)) / 2,
      anchorX: (x(totalExp) + x(totalHedge)) / 2,
    });
  }
  const botOut = layoutOutside(botItems, W, 13);
  const topExtra = hasGap && !gapInside && !under;
  const topOutAll = topExtra
    ? layoutOutside(
        [
          ...expLabels
            .filter((l) => l.s.value > 0 && !l.inside)
            .map((l) => ({
              key: l.s.row.symbol,
              text: `${l.name} ${l.amount}`,
              cx: (l.s.xs + l.s.xe) / 2,
              anchorX: (l.s.xs + l.s.xe) / 2,
            })),
          {
            key: "gap",
            text: gapText,
            cx: (x(totalExp) + x(totalHedge)) / 2,
            anchorX: (x(totalExp) + x(totalHedge)) / 2,
          },
        ],
        W,
        13,
      )
    : topOut;

  const CAP = 22;
  const upperTop = CAP + (topOutAll.rows ? topOutAll.rows * ROW + 6 : 0);
  const axisTop = upperTop + BAR;
  const lowerTop = axisTop + AXIS;
  const lowerBot = lowerTop + BAR;
  const ghostBot = lowerBot + 6;
  const botTop = ghostBot + (botOut.rows ? 8 : 0);
  const footBase = botTop + botOut.rows * ROW + 20;
  const H = footBase + (gutter === 0 ? 28 : 0) + 6;
  const axisMid = axisTop + AXIS / 2;

  const netLabel =
    Math.abs(net) < 1 ? "$0" : `${money(Math.abs(net))} ${net > 0 ? "long" : "short"}`;
  const ghostText = `Pool-weight hedge ${money(totalNaive)}`;
  // The readout sits in a fixed column, so long amounts step the numeral down instead of running off the page.
  const netFont = Math.max(20, Math.min(32, (GUTTER - 30) / (netLabel.length * 0.46)));

  const title = "The balance: what your JLP exposes you to, mirrored by the shorts that offset it";
  const desc = `Above the axis is your exposure to SOL, ETH and BTC, ${money(totalExp)} in all. Below it are the shorts, ${money(totalHedge)}. Net delta after the hedge is ${money(net)}.`;

  const inBar = (
    side: "exp" | "sh",
    l: { s: { row: Row; value: number; xs: number; w: number }; name: string; amount: string },
    top: number,
  ) => {
    const tx = x(0) + l.s.xs + SEG_GAP / 2 + 10;
    return (
      <g
        key={`${side}-${l.s.row.symbol}-label`}
        className={styles.label}
        data-side={side}
        data-asset={l.s.row.symbol}
        style={{ transform: `translate(${tx}px, ${top}px)`, opacity: drawn ? 1 : 0 }}
        aria-hidden="true"
      >
        <text y={BAR / 2 - (narrow ? 3 : 5)} className={styles.name} fontSize={nameFont}>
          {l.name}
        </text>
        <text y={BAR / 2 + bigFont - (narrow ? 5 : 7)} className={styles.amount} fontSize={bigFont}>
          {l.amount}
        </text>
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
        rx={3}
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

  const outsideText = (o: Outside, baseY: number, from: number, keyPrefix: string) => (
    <g key={`${keyPrefix}-${o.key}`} aria-hidden="true">
      <line x1={o.anchorX} x2={o.anchorX} y1={from} y2={baseY + (from > baseY ? 3 : -11)} className={styles.leader} />
      <text x={o.x} y={baseY} className={styles.outside}>
        {o.text}
      </text>
    </g>
  );

  return (
    <section className={shared.section} aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2} data-mark="both">
        The balance
      </h2>
      <p className={shared.srOnly}>{balanceSentence(model, hedgeRatio)}</p>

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

          <text x={0} y={14} className={styles.caption}>
            {`Exposure ${money(totalExp)}`}
          </text>

          {/* Outside labels above the exposure lane. */}
          {topOutAll.placed.map((o) =>
            outsideText(o, upperTop - 10 - o.row * ROW, upperTop, "top"),
          )}

          {expSegs.map((s) => segRect("exp", s, upperTop))}

          {/* Over-hedged: the hatch fills the exposure lane where the shorts run past it. */}
          {hasGap && !under && (
            <rect
              className={styles.gap}
              x={x(totalExp)}
              y={upperTop}
              height={BAR}
              width={grow(gapW)}
              style={{ x: x(totalExp), width: grow(gapW) }}
              fill={`url(#${uid}-hatch)`}
            >
              <title>{`Over-hedged by ${money(-gap)}`}</title>
            </rect>
          )}

          <rect
            className={styles.axis}
            x={0}
            y={axisTop}
            width={innerW + (gutter ? 14 : 0)}
            height={AXIS}
          />

          {hedSegs.map((s) => segRect("sh", s, lowerTop))}

          {/* Unhedged: the hatch fills the shorts lane where the shorts stop short of the exposure. */}
          {hasGap && under && (
            <rect
              className={styles.gap}
              x={x(totalHedge)}
              y={lowerTop}
              height={BAR}
              width={grow(gapW)}
              style={{ x: x(totalHedge), width: grow(gapW) }}
              fill={`url(#${uid}-hatch)`}
            >
              <title>{`Unhedged ${money(gap)}`}</title>
            </rect>
          )}

          {/* Pool-weight hedge: the naive size, as a dashed outline under the shorts. */}
          <rect
            className={styles.ghost}
            x={1}
            y={lowerTop + 1}
            height={BAR + 5}
            width={Math.max(0, grow(x(totalNaive)) - 2)}
            style={{ width: Math.max(0, grow(x(totalNaive)) - 2) }}
            rx={3}
          >
            <title>{`Pool-weight hedge ${money(totalNaive)}`}</title>
          </rect>

          {expLabels
            .filter((l) => l.inside)
            .map((l) => inBar("exp", l, upperTop))}
          {hedLabels
            .filter((l) => l.inside)
            .map((l) => inBar("sh", l, lowerTop))}

          {hasGap && gapInside && (
            <text
              className={styles.gapText}
              x={Math.min(x(totalExp), x(totalHedge)) + gapW / 2}
              y={(under ? lowerTop : upperTop) + BAR / 2 + 5}
              textAnchor="middle"
            >
              {gapText}
            </text>
          )}

          {botOut.placed.map((o) => outsideText(o, botTop + o.row * ROW + 12, ghostBot, "bot"))}

          {/* Foot row: the shorts total on the left, the pool-weight hedge at its end. */}
          <text x={0} y={footBase} className={styles.caption}>
            {`Shorts ${money(totalHedge)}`}
          </text>
          <text
            x={Math.min(W, Math.max(x(totalNaive) + 4, 290))}
            y={footBase}
            textAnchor="end"
            className={styles.ghostText}
          >
            {ghostText}
          </text>

          {/* The net delta: a diamond on the axis at the end of the longer lane. */}
          <g
            className={styles.needle}
            style={{ transform: `translate(${grow(xEnd)}px, ${axisMid}px)` }}
            aria-hidden="true"
          >
            <path d="M 0 -15 L 15 0 L 0 15 L -15 0 Z" className={styles.diamond} />
          </g>

          {gutter > 0 ? (
            <g aria-hidden="true">
              <text x={innerW + 26} y={axisMid - 10} className={styles.netCaption}>
                Net delta
              </text>
              <text
                x={innerW + 26}
                y={axisMid + 22}
                className={styles.netValue}
                fontSize={netFont}
              >
                {netLabel}
              </text>
              <text x={innerW + 26} y={axisMid + 40} className={styles.netCaption}>
                {Math.abs(net) < 1 ? "fully hedged" : `${percent(Math.abs(netPct), 1)} of position`}
              </text>
            </g>
          ) : (
            <g aria-hidden="true">
              <path
                d="M 0 -7 L 7 0 L 0 7 L -7 0 Z"
                transform={`translate(8 ${footBase + 18})`}
                className={styles.diamond}
              />
              <text x={22} y={footBase + 22} className={styles.netCaption}>
                {`Net delta ${netLabel} (${percent(Math.abs(netPct), 1)})`}
              </text>
            </g>
          )}
        </svg>
      </div>

      <ul className={styles.legend} aria-label="Chart key">
        <li>
          <svg width="22" height="12" aria-hidden="true">
            <rect width="22" height="12" rx="2" className={styles.keyExp} />
          </svg>
          Exposure inside your JLP
        </li>
        <li>
          <svg width="22" height="12" aria-hidden="true">
            <rect width="22" height="12" rx="2" className={styles.keyShort} />
          </svg>
          Short hedge
        </li>
        <li>
          <svg width="22" height="12" aria-hidden="true">
            <defs>
              <pattern
                id={`${uid}-hatch-key`}
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="8" height="8" className={styles.hatchGround} />
                <line x1="0" y1="0" x2="0" y2="8" className={styles.hatchLine} />
              </pattern>
            </defs>
            <rect width="22" height="12" rx="2" fill={`url(#${uid}-hatch-key)`} />
          </svg>
          Unhedged
        </li>
        <li>
          <svg width="22" height="12" aria-hidden="true">
            <rect x="1" y="1" width="20" height="10" rx="2" className={styles.ghostKey} />
          </svg>
          Pool-weight hedge, for comparison
        </li>
        <li>
          <svg width="14" height="14" aria-hidden="true">
            <path d="M 7 0 L 14 7 L 7 14 L 0 7 Z" className={styles.diamond} />
          </svg>
          Net delta
        </li>
        <li className={styles.stableNote}>
          Not drawn: {money(stable)} in stablecoins and fixed claims, which carry no price risk.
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
