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

export function Orders({ model, inputs }: { model: DeskModel; inputs: DeskInputs }) {
  const headingId = useId();

  return (
    <section className={styles.orders} aria-labelledby={headingId}>
      <h2 id={headingId} className={shared.h2}>
        Hedge ticket
      </h2>

      {model.ticket.length === 0 ? (
        <p className={shared.lede}>No assets are selected, so there is nothing to short.</p>
      ) : (
        <ol className={styles.list}>
          {model.ticket.map((l) => {
            const { size, venue } = orderParts(l);
            return (
              <li key={l.symbol} className={styles.order} data-asset={l.symbol}>
                <p className={styles.line}>
                  <span className={styles.verb}>Short</span>
                  <span className={styles.size}>{size}</span>
                  <span className={styles.symbol}>{l.symbol}</span>
                  {venue ? <span className={styles.venue}>on {venue}</span> : null}
                  <How figure={l.tokens} label={`${l.symbol} short size`} />
                </p>
                <p className={styles.small}>
                  <span>
                    Funding{" "}
                    <Num
                      figure={l.fundingAprPct}
                      text={`${percentSigned(l.fundingAprPct.value)} APR`}
                      label={`${l.symbol} funding`}
                    />
                    {l.venue
                      ? `, paid every ${intervalLabel({
                          hours: l.intervalHours,
                          verified: l.intervalVerified,
                          assumed: l.intervalAssumed,
                        })}`
                      : ", no venue loaded"}
                  </span>
                  <span>
                    {money(l.notionalUsd.value)} notional, margin{" "}
                    <Num
                      figure={l.marginUsd}
                      text={money(l.marginUsd.value)}
                      label={`${l.symbol} margin`}
                    />{" "}
                    at {inputs.leverage}x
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
