"use client";

import { useId, useMemo, useState } from "react";
import type { DeskExit, DeskModel } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { dateTimeLabel, money, moneyCompact, percent, percentSigned, shortDate } from "./fmt";
import { How, Num } from "./How";
import shared from "./shared.module.css";
import styles from "./Exit.module.css";
import { niceTicks, useWidth } from "./useWidth";

const DEX_NAMES: Record<string, string> = {
  orca: "Orca",
  meteora: "Meteora",
  "meteora-dlmm-pro": "Meteora DLMM",
  "raydium-clmm": "Raydium CLMM",
  raydium: "Raydium",
  byreal: "Byreal",
};

export function dexLabel(id: string): string {
  if (!id) return "DEX";
  const known = DEX_NAMES[id.toLowerCase()];
  if (known) return known;
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function shareToneClass(sharePct: number): string | undefined {
  if (sharePct > 10) return shared.neg;
  if (sharePct >= 1) return shared.warn;
  return shared.pos;
}

function levelBadge(
  level: DeskExit["level"],
  hasPosition: boolean,
): { text: string; cls: string | undefined } {
  if (!hasPosition) return { text: "DEX liquidity", cls: styles.badgeNeutral };
  if (level === "small") return { text: "Small vs pool", cls: styles.badgeSmall };
  if (level === "noticeable") return { text: "Noticeable share", cls: styles.badgeNoticeable };
  return { text: "Too big for one pool", cls: styles.badgeBig };
}

/** One-sentence plain-English answer built from `exit.level`. */
export function exitSentence(model: DeskModel): string {
  const exit = model.exit;
  if (!exit) return "";
  const pos = model.position.positionUsd.value;
  const share = exit.positionShareOfTopPoolPct.value;
  const topReserve = exit.pools[0]?.reserveUsd.value ?? 0;

  if (pos <= 0) {
    return `Deepest JLP pool holds ${moneyCompact(topReserve)}. Enter a JLP amount to size your exit against DEX liquidity; redeeming through Jupiter's own pool is the other route (its fee is not estimated here).`;
  }
  if (exit.level === "small") {
    return `Your ${money(pos)} is ${percent(share, 1)} of the deepest JLP pool. A DEX swap should clear with little disruption; redeeming through Jupiter's own pool is the other route (its fee is not estimated here).`;
  }
  if (exit.level === "noticeable") {
    return `Your ${money(pos)} is ${percent(share, 1)} of the deepest JLP pool. Expect some slippage; split the exit or redeem through Jupiter (Jupiter's redemption fee is not estimated here).`;
  }
  return `Your ${money(pos)} is ${percent(share, 1)} of the deepest JLP pool. One DEX swap would move the pool; split across time or redeem through Jupiter's own pool (its fee is not estimated here).`;
}

function spreadTwo(a: number, b: number, minGap: number, lo: number, hi: number): [number, number] {
  if (Math.abs(a - b) >= minGap) return [Math.min(hi, Math.max(lo, a)), Math.min(hi, Math.max(lo, b))];
  const mid = (a + b) / 2;
  const topFirst = a <= b;
  let first = mid - minGap / 2;
  let second = mid + minGap / 2;
  if (first < lo) {
    second += lo - first;
    first = lo;
  }
  if (second > hi) {
    first -= second - hi;
    second = hi;
  }
  first = Math.max(lo, first);
  return topFirst ? [first, second] : [second, first];
}

function ExitChart({ exit, navUsd }: { exit: DeskExit; navUsd: number }) {
  const uid = useId().replace(/:/g, "");
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const candles = exit.candles;
  const W = Math.max(260, width);
  const narrow = W < 480;
  const H = narrow ? 142 : 178;
  const M = { top: 22, right: narrow ? 80 : 108, bottom: 24, left: 48 };
  const pw = Math.max(80, W - M.left - M.right);
  const ph = H - M.top - M.bottom;

  const stats = useMemo(() => {
    if (candles.length === 0) return null;
    let lo = navUsd;
    let hi = navUsd;
    let highIdx = 0;
    let lowIdx = 0;
    for (let i = 0; i < candles.length; i += 1) {
      const c = candles[i]!.close;
      if (c > candles[highIdx]!.close) highIdx = i;
      if (c < candles[lowIdx]!.close) lowIdx = i;
      if (c < lo) lo = c;
      if (c > hi) hi = c;
    }
    const pad = Math.max((hi - lo) * 0.18, navUsd * 0.006, 0.01);
    return { yMin: lo - pad, yMax: hi + pad, highIdx, lowIdx };
  }, [candles, navUsd]);

  if (candles.length < 2 || !stats) {
    return <p className={shared.hint}>Hourly price history is not available for the deepest pool.</p>;
  }

  const { yMin, yMax, highIdx, lowIdx } = stats;
  const x = (i: number) => M.left + (i / (candles.length - 1)) * pw;
  const y = (v: number) => M.top + (1 - (v - yMin) / (yMax - yMin || 1)) * ph;

  const yTicks = niceTicks(yMin, yMax, 4).filter((t) => t >= yMin && t <= yMax);
  const xCount = narrow ? 3 : 4;
  const xIdx: number[] = [];
  for (let i = 0; i < xCount; i += 1) {
    xIdx.push(Math.round((i / (xCount - 1)) * (candles.length - 1)));
  }

  const d = candles
    .map((c, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(c.close).toFixed(1)}`)
    .join(" ");

  const last = candles[candles.length - 1]!;
  const navY = y(navUsd);
  const lastY = y(last.close);
  const [navLabelY, dexLabelY] = spreadTwo(navY, lastY, 30, M.top + 8, H - M.bottom - 12);

  const highCandle = candles[highIdx]!;
  const lowCandle = candles[lowIdx]!;
  const highX = x(highIdx);
  const highY = y(highCandle.close);
  const lowX = x(lowIdx);
  const lowY = y(lowCandle.close);

  const anchorFor = (px: number): "start" | "middle" | "end" => {
    if (px < M.left + 58) return "start";
    if (px > W - M.right - 58) return "end";
    return "middle";
  };

  const point = hover !== null ? candles[hover] : undefined;
  const tipRight = hover !== null && x(hover) > W * 0.52;
  const sample = candles.filter(
    (_, i) => i % Math.max(1, Math.round(candles.length / 8)) === 0 || i === candles.length - 1,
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
          aria-labelledby={`${uid}-t ${uid}-d`}
        >
          <title id={`${uid}-t`}>
            {`7-day hourly JLP DEX price on ${exit.candlePool.name} (${dexLabel(exit.candlePool.dex)}) compared with today's onchain NAV`}
          </title>
          <desc id={`${uid}-d`}>
            {`Hourly closes ranged from ${money(exit.low7d.value, 4)} to ${money(exit.high7d.value, 4)} (${percentSigned(exit.change7dPct.value, 2)} over 7 days), ending at ${money(last.close, 4)}. Today's onchain NAV is ${money(navUsd, 4)}.`}
          </desc>

          {yTicks.map((t) => (
            <g key={t} aria-hidden="true">
              <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className={styles.grid} />
              <text x={M.left - 7} y={y(t) + 3.5} textAnchor="end" className={styles.tick}>
                {money(t, 2)}
              </text>
            </g>
          ))}

          {xIdx.map((i, k) => (
            <text
              key={`${i}-${k}`}
              x={x(i)}
              y={H - 5}
              textAnchor={k === 0 ? "start" : k === xIdx.length - 1 ? "end" : "middle"}
              className={styles.tick}
              aria-hidden="true"
            >
              {shortDate(candles[i]!.t)}
            </text>
          ))}

          {/* Today's onchain NAV reference line */}
          <line x1={M.left} x2={W - M.right} y1={navY} y2={navY} className={styles.navLine} />

          {/* 7d hourly close line */}
          <path d={d} className={styles.priceLine} />

          {/* High and low markers with direct labels */}
          <g aria-hidden="true">
            <circle cx={highX} cy={highY} r={3} className={styles.extDot} />
            <text
              x={highX}
              y={Math.max(12, highY - 7)}
              textAnchor={anchorFor(highX)}
              className={styles.extLabel}
            >
              {`High ${money(highCandle.close, 3)}`}
            </text>
            <circle cx={lowX} cy={lowY} r={3} className={styles.extDot} />
            <text
              x={lowX}
              y={Math.min(H - M.bottom - 2, lowY + 15)}
              textAnchor={anchorFor(lowX)}
              className={styles.extLabel}
            >
              {`Low ${money(lowCandle.close, 3)}`}
            </text>
          </g>

          {/* Direct end labels for DEX close and today's NAV */}
          <g aria-hidden="true">
            <circle cx={x(candles.length - 1)} cy={lastY} r={3.5} className={styles.endDot} />
            <line
              x1={W - M.right + 2}
              y1={navY}
              x2={W - M.right + 8}
              y2={navLabelY}
              className={styles.leader}
            />
            <text x={W - M.right + 10} y={navLabelY - 1} className={styles.navLbl}>
              {narrow ? "NAV now" : "Today's NAV"}
            </text>
            <text x={W - M.right + 10} y={navLabelY + 10} className={styles.navVal}>
              {money(navUsd, 4)}
            </text>

            <line
              x1={x(candles.length - 1) + 4}
              y1={lastY}
              x2={W - M.right + 8}
              y2={dexLabelY}
              className={styles.leader}
            />
            <text x={W - M.right + 10} y={dexLabelY - 1} className={styles.dexLbl}>
              {narrow ? "DEX" : "DEX close"}
            </text>
            <text x={W - M.right + 10} y={dexLabelY + 10} className={styles.dexVal}>
              {money(last.close, 4)}
            </text>
          </g>

          {point && hover !== null && (
            <g pointerEvents="none">
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={M.top}
                y2={H - M.bottom}
                className={styles.cross}
              />
              <circle cx={x(hover)} cy={y(point.close)} r={4} className={styles.endDot} />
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
                Math.min(candles.length - 1, Math.max(0, Math.round(rel * (candles.length - 1)))),
              );
            }}
            onPointerLeave={() => setHover(null)}
          />
        </svg>

        {point && hover !== null && (
          <div
            className={styles.tip}
            style={{
              left: tipRight ? undefined : x(hover) + 10,
              right: tipRight ? W - x(hover) + 10 : undefined,
            }}
            aria-hidden="true"
          >
            <p className={styles.tipDate}>{dateTimeLabel(point.t)}</p>
            <p className={styles.tipRow}>
              <span>DEX close</span>
              <strong>{money(point.close, 4)}</strong>
            </p>
            <p className={styles.tipRow}>
              <span>vs today&apos;s NAV</span>
              <strong>{percentSigned(((point.close - navUsd) / navUsd) * 100, 2)}</strong>
            </p>
          </div>
        )}

        <div className={shared.srOnly}>
          <table>
            <caption>7-day hourly DEX price sample for {exit.candlePool.name}</caption>
            <thead>
              <tr>
                <th scope="col">Time (UTC)</th>
                <th scope="col">Close (USD)</th>
              </tr>
            </thead>
            <tbody>
              {sample.map((c) => (
                <tr key={c.t}>
                  <th scope="row">{dateTimeLabel(c.t)}</th>
                  <td>{money(c.close, 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function Exit({
  model,
  failed,
  onRetry,
}: {
  model: DeskModel;
  failed?: string;
  onRetry: () => void;
}) {
  const uid = useId();
  const exit = model.exit;
  const cg = model.sources.find((s) => s.id === "cg-onchain-jlp")?.attribution ?? {
    text: "Data provided by CoinGecko",
    href: COINGECKO_HREF,
  };
  const hasPosition = model.position.positionUsd.value > 0;
  const badge = exit ? levelBadge(exit.level, hasPosition) : null;

  return (
    <section id="exit" className={shared.card} aria-labelledby={`${uid}-h`}>
      <div className={shared.cardHead}>
        <h2 id={`${uid}-h`} className={shared.h2}>
          Getting out
        </h2>
        {badge ? <span className={badge.cls}>{badge.text}</span> : null}
      </div>

      {!exit || failed ? (
        <>
          <p className={shared.lede}>
            Whether Solana DEX pools can absorb your JLP position, and where JLP traded over the
            last week against today&apos;s onchain NAV.
          </p>
          <div className={shared.error} role="alert">
            <span>
              <strong>DEX liquidity is not loaded.</strong>{" "}
              {failed ?? "Pool depth and recent DEX prices need the CoinGecko JLP feed."}
            </span>
            <button type="button" className={shared.buttonQuiet} onClick={onRetry}>
              Try again
            </button>
          </div>
        </>
      ) : (
        <>
          <p className={shared.lede}>{exitSentence(model)}</p>

          <div className={styles.summaryStrip}>
            <div className={styles.tile}>
              <span className={styles.tileLabel}>Share of deepest pool</span>
              <span className={`${styles.tileVal} ${shareToneClass(exit.positionShareOfTopPoolPct.value)}`}>
                <Num
                  figure={exit.positionShareOfTopPoolPct}
                  text={percent(exit.positionShareOfTopPoolPct.value, 1)}
                  label="position share of deepest pool"
                />
              </span>
              <span className={styles.tileSub}>
                {moneyCompact(exit.pools[0]!.reserveUsd.value)} on {dexLabel(exit.pools[0]!.dex)}
              </span>
            </div>

            <div className={styles.tile}>
              <span className={styles.tileLabel}>Top 5 pools liquidity</span>
              <span className={styles.tileVal}>
                {moneyCompact(exit.totalReserveUsd.value)}
              </span>
              <span className={styles.tileSub}>
                {exit.positionShareOfDayVolumePct !== null
                  ? `${percent(exit.positionShareOfDayVolumePct.value, 1)} of 24h volume`
                  : "No 24h volume reported"}
              </span>
            </div>

            <div className={styles.tile}>
              <span className={styles.tileLabel}>7-day DEX change</span>
              <span
                className={`${styles.tileVal} ${
                  exit.change7dPct.value >= 0 ? shared.pos : shared.neg
                }`}
              >
                <Num
                  figure={exit.change7dPct}
                  text={percentSigned(exit.change7dPct.value, 1)}
                  label="7-day DEX price change"
                />
              </span>
              <span className={styles.tileSub}>
                {money(exit.low7d.value, 3)} to {money(exit.high7d.value, 3)}
              </span>
            </div>
          </div>

          <ExitChart exit={exit} navUsd={model.pool.navUsd.value} />

          <p className={styles.chartCaption}>
            Hourly close on {exit.candlePool.name} ({dexLabel(exit.candlePool.dex)}). The dashed
            line is today&apos;s onchain NAV ({money(model.pool.navUsd.value, 4)}), not historical
            NAV. <How figure={exit.high7d} label="7-day DEX price range" />
          </p>

          <div className={shared.tableWrap}>
            <table className={`${shared.table} ${styles.poolTable}`}>
              <caption className={shared.srOnly}>Top JLP DEX pools on Solana by liquidity</caption>
              <thead>
                <tr>
                  <th scope="col">Pool</th>
                  <th scope="col" className={styles.headDex}>
                    DEX
                  </th>
                  <th scope="col">Liquidity</th>
                  <th scope="col">24h volume</th>
                  <th scope="col">Your position</th>
                </tr>
              </thead>
              <tbody>
                {exit.pools.map((p) => (
                  <tr key={p.address}>
                    <td className={styles.cellPool}>
                      <span className={styles.poolName}>{p.name}</span>
                      <span className={styles.dexMobile}>{dexLabel(p.dex)}</span>
                    </td>
                    <td className={styles.cellDex}>{dexLabel(p.dex)}</td>
                    <td className={`${shared.num} ${styles.cellLiquidity}`}>
                      <span className={styles.mobilePrefix} aria-hidden="true">
                        Liq{" "}
                      </span>
                      {moneyCompact(p.reserveUsd.value)}
                    </td>
                    <td className={`${shared.num} ${styles.cellVolume}`}>
                      <span className={styles.mobilePrefix} aria-hidden="true">
                        24h vol{" "}
                      </span>
                      {moneyCompact(p.volume24hUsd.value)}
                    </td>
                    <td
                      className={`${shared.num} ${styles.cellShare} ${shareToneClass(p.sharePct.value)}`}
                    >
                      {percent(p.sharePct.value, 1)}
                      <span className={styles.mobileSuffix} aria-hidden="true">
                        {" "}
                        of pool
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={shared.attribution}>
            <p>
              Concentrated-liquidity reserves do not give a reliable slippage percentage; check a
              live quote before trading.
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
