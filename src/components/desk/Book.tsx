"use client";

import { useEffect, useState } from "react";
import type { AssetSymbol, DeskModel, TicketLine } from "../../lib/desk";
import styles from "./Book.module.css";
import { money, moneyCompact, percent, percentSigned, plain } from "./fmt";
import { Num } from "./How";
import { TokenIcon } from "./icons";
import shared from "./shared.module.css";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];

/** `text` is "Short 255.0 SOL on Binance"; take the size and venue back out of it. */
export function orderParts(line: TicketLine): { size: string; venue: string } {
  const m = /^Short (\S+) \S+(?: on (.+))?$/.exec(line.text);
  return { size: m?.[1] ?? line.text, venue: m?.[2] ?? "" };
}

function joinWords(parts: string[]): string {
  return parts.length > 1
    ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
    : (parts[0] ?? "");
}

/** The trade in one sentence. */
export function tradeSentence(model: DeskModel): string {
  const amount = model.position.jlpAmount;
  const jlp = `${plain(amount, amount < 100 ? 2 : 0)} JLP`;
  const legs = model.ticket.filter((l) => l.tokens.value > 0);
  if (amount <= 0) return "Enter a JLP amount to size the shorts that hedge it";
  if (legs.length === 0) return `No shorts, so ${jlp} carries all of its price risk`;
  return `Short ${joinWords(legs.map((l) => `${orderParts(l).size} ${l.symbol}`))} to hedge ${jlp}`;
}

/** Why these sizes differ from the pool weights, and what is left over. Always built from the model. */
export function reasonSentence(model: DeskModel, hedgeRatio: number): string {
  const positionUsd = model.position.positionUsd.value;
  const widest = model.assets
    .filter((a) => !a.isStable)
    .map((a) => {
      const held = model.balance.exposure.find((e) => e.symbol === a.symbol)?.usd ?? 0;
      const byWeight = (a.weightPct.value / 100) * positionUsd;
      return { symbol: a.symbol, held, byWeight, gap: Math.abs(byWeight - held) };
    })
    .sort((a, b) => b.gap - a.gap)[0];

  let text = "";
  if (widest && positionUsd > 0 && widest.gap >= 1) {
    const big = widest.byWeight > widest.held;
    text = `Pool weights say you hold ${money(widest.byWeight)} of ${widest.symbol}. Traders' open positions make it ${money(widest.held)}, so a hedge sized from the weights is too ${big ? "big" : "small"}.`;
  }

  const net = model.balance.netDeltaAfterHedgeUsd;
  if (Math.abs(net) >= 1) {
    text += ` At a ${percent(hedgeRatio * 100, 0)} hedge you stay ${money(Math.abs(net))} ${net > 0 ? "long" : "short"}, ${percent(Math.abs(model.balance.netDeltaAfterHedgePct), 1)} of the position.`;
  }
  return text.trim();
}

/** Totals sit in narrow columns, so millions are shortened. */
function total(value: number): string {
  return Math.abs(value) < 1e6 ? money(value) : moneyCompact(value);
}

/**
 * The hedge book: what JLP leaves you long on the left of each asset, the short that offsets it on the right.
 * Bars grow out from the middle, so a balanced hedge is symmetric and anything unhedged is a hole.
 */
export function Book({
  model,
  onVenue,
}: {
  model: DeskModel;
  /** Opens the venue list for one asset. */
  onVenue?: (asset: AssetSymbol) => void;
}) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const rows = ASSETS.map((symbol) => {
    const h = model.balance.hedge.find((e) => e.symbol === symbol);
    return {
      symbol,
      held: model.balance.exposure.find((e) => e.symbol === symbol)?.usd ?? 0,
      short: h?.usd ?? 0,
      byWeight: h?.naiveUsd ?? 0,
      leg: model.ticket.find((t) => t.symbol === symbol),
    };
  });
  const domain = Math.max(1, ...rows.flatMap((r) => [r.held, r.short, r.byWeight]));
  const pct = (v: number) => `${(Math.max(0, v) / domain) * 100}%`;
  const grow = (v: number) => (drawn ? pct(v) : "0%");

  const totalHeld = rows.reduce((s, r) => s + r.held, 0);
  const totalShort = rows.reduce((s, r) => s + r.short, 0);
  const totalByWeight = rows.reduce((s, r) => s + r.byWeight, 0);
  const net = model.balance.netDeltaAfterHedgeUsd;
  const flat = Math.abs(net) < 1;

  return (
    <div>
      <table className={styles.book}>
        <caption className={shared.srOnly}>Exposure and hedge by asset, in US dollars</caption>
        <thead>
          <tr>
            <th scope="col">JLP leaves you long</th>
            <th scope="col">
              <span className={shared.srOnly}>Asset</span>
            </th>
            <th scope="col">
              <span className={styles.heads}>
                <span>You short</span>
                <span>Funding a year</span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const covered = Math.min(r.held, r.short);
            const missing = r.held - r.short;
            const parts = r.leg ? orderParts(r.leg) : null;
            return (
              <tr key={r.symbol}>
                <td>
                  <p className={styles.line}>
                    <strong>{money(r.held)}</strong>
                  </p>
                  <div className={styles.track} aria-hidden="true">
                    <span className={styles.long} style={{ width: grow(r.held) }} />
                  </div>
                </td>
                <th scope="row">
                  <TokenIcon symbol={r.symbol} size={28} />
                  {r.symbol}
                </th>
                <td>
                  <div className={styles.line}>
                    {r.leg && parts ? (
                      <>
                        <strong>
                          <Num
                            figure={r.leg.tokens}
                            text={`${parts.size} ${r.symbol}`}
                            label={`${r.symbol} short size`}
                          />
                        </strong>
                        <span className={styles.where}>
                          {parts.venue ? (
                            <>
                              <span className={styles.on}>on </span>
                              {onVenue ? (
                                <button
                                  type="button"
                                  className={styles.venue}
                                  onClick={() => onVenue(r.symbol)}
                                >
                                  {parts.venue}
                                  <span className={shared.srOnly}>, change venue</span>
                                </button>
                              ) : (
                                parts.venue
                              )}
                              {r.leg.contract ? (
                                <span className={styles.contract}>, {r.leg.contract}</span>
                              ) : null}
                            </>
                          ) : (
                            "no venue loaded"
                          )}
                        </span>
                        <span className={styles.funding}>
                          <Num
                            figure={r.leg.fundingAprPct}
                            text={percentSigned(r.leg.fundingAprPct.value, 1)}
                            label={`${r.symbol} funding`}
                          />
                        </span>
                      </>
                    ) : (
                      <span className={styles.where}>Not hedged</span>
                    )}
                  </div>
                  <div className={styles.track} aria-hidden="true">
                    <span className={styles.short} style={{ width: grow(covered) }} />
                    {Math.abs(missing) >= 1 && (
                      <span
                        className={missing > 0 ? styles.hole : styles.excess}
                        style={{ width: grow(Math.abs(missing)) }}
                      />
                    )}
                    {r.byWeight > 0 && (
                      <span
                        className={styles.byWeight}
                        style={{ left: pct(r.byWeight), opacity: drawn ? 1 : 0 }}
                      />
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td>
              <strong>{total(totalHeld)}</strong>{" "}
              <span>long</span>
            </td>
            <td data-flat={flat}>
              <strong>{flat ? "$0" : `${net > 0 ? "+" : ""}${total(net)}`}</strong>
              <span>Net delta</span>
            </td>
            <td>
              <strong>{total(totalShort)}</strong>{" "}
              <span>short</span>
            </td>
          </tr>
        </tfoot>
      </table>
      <p className={styles.key}>
        <span>
          <i className={styles.keyMark} aria-hidden="true" />
          What pool weights would have you short, {money(totalByWeight)} in all
        </span>
        {!flat && (
          <span>
            <i className={net > 0 ? styles.keyHole : styles.keyExcess} aria-hidden="true" />
            {net > 0 ? "Not hedged" : "Shorted beyond what you hold"}
          </span>
        )}
        <span>{money(model.balance.stableUsd)} more is in stablecoins and needs no hedge</span>
      </p>
    </div>
  );
}
