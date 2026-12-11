"use client";

import { useId } from "react";
import type { DeskModel } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { dateTimeLabel, money, moneyCompact, percent, percentSigned, shortDate } from "./fmt";
import { How, Num } from "./How";
import { LineChart } from "./LineChart";
import shared from "./shared.module.css";
import styles from "./Exit.module.css";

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

/** One-sentence plain-English answer built from `exit.level`. */
export function exitSentence(model: DeskModel): string {
  const exit = model.exit;
  if (!exit) return "";
  const pos = model.position.positionUsd.value;
  const share = exit.positionShareOfTopPoolPct.value;
  const topReserve = exit.pools[0]?.reserveUsd.value ?? 0;

  const jupiter = "Redeeming through Jupiter's own pool is the other way out. Its fee is not estimated here.";
  if (pos <= 0) {
    return `The deepest JLP pool holds ${moneyCompact(topReserve)}. Enter a JLP amount to compare. ${jupiter}`;
  }
  const size = `Your ${money(pos)} is ${percent(share, 1)} of the deepest JLP pool.`;
  if (exit.level === "small") return `${size} A swap should clear with little disruption. ${jupiter}`;
  if (exit.level === "noticeable") return `${size} Expect some slippage, so split the exit. ${jupiter}`;
  return `${size} One swap would move the pool, so spread it over time. ${jupiter}`;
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
  const navUsd = model.pool.navUsd.value;
  const cg = model.sources.find((s) => s.id === "cg-onchain-jlp")?.attribution ?? {
    text: "Powered by CoinGecko API",
    href: COINGECKO_HREF,
  };

  return (
    <section aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2}>
        Getting out
      </h2>

      {!exit || failed ? (
        <div className={`${shared.error} ${styles.gap}`} role="alert">
          <span>
            <strong>DEX liquidity is not loaded.</strong>{" "}
            {failed ?? "Pool depth and recent DEX prices need the CoinGecko JLP feed."}
          </span>
          <button type="button" className={shared.buttonQuiet} onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <p className={shared.lede}>
            {exitSentence(model)}
            {exit.positionShareOfDayVolumePct && model.position.positionUsd.value > 0
              ? ` Against a day's volume in these pools you are ${percent(exit.positionShareOfDayVolumePct.value, 1)}.`
              : ""}
          </p>

          <table className={`${shared.table} ${styles.gap}`}>
            <caption className={shared.srOnly}>Top JLP DEX pools on Solana by liquidity</caption>
            <thead>
              <tr>
                <th scope="col">Pool</th>
                <th scope="col">Liquidity</th>
                <th scope="col">24h volume</th>
                <th scope="col">You, as a share</th>
              </tr>
            </thead>
            <tbody>
              {exit.pools.map((p) => (
                <tr key={p.address}>
                  <th scope="row">
                    {p.name} <span className={styles.dex}>on {dexLabel(p.dex)}</span>
                  </th>
                  <td className={shared.num}>{moneyCompact(p.reserveUsd.value)}</td>
                  <td className={shared.num}>{moneyCompact(p.volume24hUsd.value)}</td>
                  <td
                    className={`${shared.num} ${shared.strong} ${p.sharePct.value > 10 ? shared.neg : ""}`}
                  >
                    {percent(p.sharePct.value, 1)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">All {exit.pools.length} pools</th>
                <td className={shared.num}>{moneyCompact(exit.totalReserveUsd.value)}</td>
                <td />
                <td />
              </tr>
            </tfoot>
          </table>

          <h3 className={`${shared.h3} ${styles.sub}`}>JLP's DEX price, past 7 days</h3>
          {exit.candles.length < 2 ? (
            <p className={shared.hint}>Hourly prices are not available for the deepest pool.</p>
          ) : (
            <LineChart
              title={`Hourly JLP price on ${exit.candlePool.name} (${dexLabel(exit.candlePool.dex)}) over 7 days, from ${money(exit.low7d.value, 4)} to ${money(exit.high7d.value, 4)}, against today's onchain NAV of ${money(navUsd, 4)}`}
              lines={[
                {
                  key: "dex",
                  label: "DEX",
                  color: "var(--short)",
                  main: true,
                  values: exit.candles.map((c) => c.close),
                },
                {
                  key: "nav",
                  label: "NAV now",
                  color: "var(--long)",
                  dashed: true,
                  values: exit.candles.map(() => navUsd),
                },
              ]}
              pointLabels={exit.candles.map((c) => dateTimeLabel(c.t))}
              tickLabels={exit.candles.map((c) => shortDate(c.t))}
              format={(v) => money(v, 4)}
              formatTick={(v) => money(v, 2)}
            />
          )}

          <p className={shared.note}>
            Hourly close on {exit.candlePool.name} ({dexLabel(exit.candlePool.dex)}),{" "}
            <Num
              figure={exit.change7dPct}
              text={percentSigned(exit.change7dPct.value, 1)}
              label="7-day DEX price change"
            />{" "}
            over the week. The dashed line is today's onchain NAV, not historical NAV. Pool
            liquidity does not give a reliable slippage figure, so check a live quote before
            trading. <How figure={exit.high7d} label="7-day DEX price range" />
          </p>
          <a href={cg.href} target="_blank" rel="noreferrer" className={shared.credit}>
            {cg.text}
          </a>
        </>
      )}
    </section>
  );
}
