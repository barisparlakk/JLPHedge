"use client";

import { useId } from "react";
import type { DeskInputs, DeskModel, TicketLine } from "../../lib/desk";
import { How, Num } from "./How";
import { intervalLabel, money, percentSigned } from "./fmt";
import styles from "./Orders.module.css";
import shared from "./shared.module.css";

/** `text` is "Short 255.0 SOL on Binance"; split it so only the size takes the numeral face. */
export function orderParts(line: TicketLine): { size: string; venue: string } {
  const m = /^Short (\S+) \S+(?: on (.+))?$/.exec(line.text);
  return { size: m?.[1] ?? line.text, venue: m?.[2] ?? "" };
}

export function Orders({
  model,
  inputs,
  embedded = false,
}: {
  model: DeskModel;
  inputs: DeskInputs;
  embedded?: boolean;
}) {
  const headingId = useId();
  const totalMargin = model.apy.marginUsd.value;

  return (
    <section
      className={embedded ? styles.embedded : `${shared.card} ${styles.standalone}`}
      aria-labelledby={headingId}
    >
      <div className={styles.head}>
        <h2 id={headingId} className={embedded ? styles.embeddedTitle : shared.h2}>
          Hedge ticket
        </h2>
        <span className={styles.marginBadge}>Margin {money(totalMargin)}</span>
      </div>

      {model.ticket.length === 0 ? (
        <p className={styles.empty}>No assets are selected, so there is nothing to short.</p>
      ) : (
        <ol className={styles.list}>
          {model.ticket.map((l) => {
            const { size, venue } = orderParts(l);
            const posFunding = l.fundingAprPct.value >= 0;
            return (
              <li key={l.symbol} className={styles.order} data-asset={l.symbol}>
                <div className={styles.topRow}>
                  <p className={styles.line}>
                    <span className={styles.verb}>Short</span>
                    <span className={styles.size}>{size}</span>
                    <span className={styles.symbol}>{l.symbol}</span>
                    {venue ? <span className={styles.venue}>on {venue}</span> : null}
                    {l.contract ? <span className={styles.contract}>{l.contract}</span> : null}
                  </p>
                  <How figure={l.tokens} label={`${l.symbol} short size`} />
                </div>
                <p className={styles.metaRow}>
                  <span className={styles.notional}>
                    {money(l.notionalUsd.value)} notional, margin{" "}
                    <Num
                      figure={l.marginUsd}
                      text={money(l.marginUsd.value)}
                      label={`${l.symbol} margin`}
                    />{" "}
                    at {inputs.leverage}x
                  </span>
                  <span className={posFunding ? styles.fundPos : styles.fundNeg}>
                    <Num
                      figure={l.fundingAprPct}
                      text={`${percentSigned(l.fundingAprPct.value)} APR`}
                      label={`${l.symbol} funding`}
                    />
                    {l.venue
                      ? ` (${intervalLabel({
                          hours: l.intervalHours,
                          verified: l.intervalVerified,
                          assumed: l.intervalAssumed,
                        })})`
                      : " (no venue)"}
                  </span>
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
