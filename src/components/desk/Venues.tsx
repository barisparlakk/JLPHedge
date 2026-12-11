"use client";

import { useId, useMemo, useState } from "react";
import type { AssetSymbol, DeskInputs, DeskModel, VenueRow } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { Num } from "./How";
import { TokenIcon } from "./icons";
import { intervalLabel, intervalLabelShort, moneyCompact, percent, percentSigned } from "./fmt";
import shared from "./shared.module.css";
import styles from "./Venues.module.css";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];
const COLLAPSED = 6;

export function Venues({
  model,
  inputs,
  onChange,
  asset,
  onAsset,
  failed,
  onRetry,
}: {
  model: DeskModel;
  inputs: DeskInputs;
  onChange: (patch: Partial<DeskInputs>) => void;
  asset: AssetSymbol;
  onAsset: (asset: AssetSymbol) => void;
  failed?: string;
  onRetry: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const uid = useId();
  const attribution = model.sources.find((s) => s.id === "cg-derivatives")?.attribution ?? {
    text: "Powered by CoinGecko API",
    href: COINGECKO_HREF,
  };

  const rows: VenueRow[] = useMemo(
    () => [...model.venues[asset]].sort((a, b) => b.netApyIfUsedPct - a.netApyIfUsedPct),
    [model.venues, asset],
  );
  const visible = useMemo(() => {
    if (showAll || rows.length <= COLLAPSED) return rows;
    const head = rows.slice(0, COLLAPSED);
    const selected = rows.find((r) => r.isSelected);
    return selected && !head.includes(selected) ? [...head, selected] : head;
  }, [rows, showAll]);

  const consensus = model.consensusFundingAprPct[asset];
  const pastYearFunding = model.fundingPastYearPct[asset];
  const marketOi = model.market[asset];
  const hedged = inputs.hedgedAssets.includes(asset);
  const chosen = inputs.venueByAsset[asset];

  return (
    <section aria-labelledby={`${uid}-h`}>
      <div className={shared.headRow}>
        <div>
          <h2 id={`${uid}-h`} className={shared.h2}>
            Where to short {asset}
          </h2>
          <p className={shared.lede}>
            Every venue pays or charges shorts a different funding rate. Pick one and the order form
            updates.
          </p>
        </div>
        <fieldset className={shared.segmented}>
          <legend>Asset</legend>
          {ASSETS.map((a) => (
            <label key={a} className={shared.segment}>
              <input
                type="radio"
                name={`${uid}-asset`}
                checked={asset === a}
                onChange={() => {
                  onAsset(a);
                  setShowAll(false);
                }}
              />
              <span>
                <TokenIcon symbol={a} size={18} />
                {a}
              </span>
            </label>
          ))}
        </fieldset>
      </div>

      {!model.meta.available.derivatives || failed ? (
        <div className={shared.error} role="alert">
          <span>
            <strong>Venue funding did not load.</strong>{" "}
            {failed ?? "Without it the ticket has no venue and funding is treated as zero."}
          </span>
          <button type="button" className={shared.buttonQuiet} onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <dl className={styles.facts}>
            <div>
              <dt>Consensus funding, a year</dt>
              <dd>
                <Num
                  figure={consensus}
                  text={percentSigned(consensus.value)}
                  label={`${asset} consensus funding`}
                />
              </dd>
            </div>
            {pastYearFunding && (
              <div>
                <dt>Past year on Hyperliquid</dt>
                <dd>
                  <Num
                    figure={pastYearFunding}
                    text={percentSigned(pastYearFunding.value, 1)}
                    label={`${asset} past-year Hyperliquid funding`}
                  />
                </dd>
              </div>
            )}
            {marketOi && (
              <div>
                <dt>Open interest, all venues</dt>
                <dd>
                  <Num
                    figure={marketOi.openInterestUsd}
                    text={moneyCompact(marketOi.openInterestUsd.value)}
                    label={`${asset} market-wide open interest`}
                  />{" "}
                  <small>{percentSigned(marketOi.oiChange24hPct.value, 1)} in 24h</small>
                </dd>
              </div>
            )}
            {!hedged && (
              <div>
                <dt>In your hedge</dt>
                <dd>No, {asset} is off</dd>
              </div>
            )}
          </dl>

          <div role="radiogroup" aria-label={`${asset} venue`}>
            <table className={`${shared.table} ${styles.venues}`}>
              <caption className={shared.srOnly}>
                {asset} perpetual venues, best net yield first
              </caption>
              <thead>
                <tr>
                  <th scope="col">Venue</th>
                  <th scope="col" className={shared.wideOnly}>
                    Rate
                  </th>
                  <th scope="col" className={shared.wideOnly}>
                    Paid every
                  </th>
                  <th scope="col">Funding a year</th>
                  <th scope="col" className={shared.wideOnly}>
                    Basis
                  </th>
                  <th scope="col" className={shared.wideOnly}>
                    Open interest
                  </th>
                  <th scope="col">Your net yield</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const rid = `${uid}-${asset}-${r.market}`;
                  const interval = {
                    hours: r.intervalHours,
                    verified: r.intervalVerified,
                    assumed: r.intervalAssumed,
                  };
                  return (
                    <tr key={r.market + r.symbol} data-selected={r.isSelected}>
                      <td>
                        <label className={styles.pick} htmlFor={rid}>
                          <input
                            id={rid}
                            type="radio"
                            name={`${uid}-${asset}-venue`}
                            checked={r.isSelected}
                            onChange={() =>
                              onChange({
                                venueByAsset: { ...inputs.venueByAsset, [asset]: r.market },
                              })
                            }
                          />
                          <span>
                            <strong>{r.market}</strong>
                            <span className={styles.contract}>
                              {r.symbol}
                              {r.isSolanaNative ? ", on Solana" : ""}
                              {r.isBest ? ", best confirmed" : ""}
                            </span>
                            <span className={styles.narrow}>
                              {moneyCompact(r.openInterestUsd)} open, every{" "}
                              {intervalLabelShort(interval)}
                            </span>
                          </span>
                        </label>
                      </td>
                      <td className={`${shared.num} ${shared.wideOnly}`}>
                        {percent(r.fundingRatePct, 4)}
                      </td>
                      <td className={shared.wideOnly}>{intervalLabel(interval)}</td>
                      <td
                        className={`${shared.num} ${r.fundingAprPct < 0 ? shared.neg : shared.pos}`}
                      >
                        {percentSigned(r.fundingAprPct, 1)}
                      </td>
                      <td className={`${shared.num} ${shared.wideOnly}`}>
                        {r.basisPct === null ? "None" : percentSigned(r.basisPct, 2)}
                      </td>
                      <td className={`${shared.num} ${shared.wideOnly}`}>
                        {moneyCompact(r.openInterestUsd)}
                      </td>
                      <td className={`${shared.num} ${shared.strong}`}>
                        {percent(r.netApyIfUsedPct, 1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className={styles.actions}>
            {rows.length > COLLAPSED && (
              <button
                type="button"
                className={shared.linkButton}
                onClick={() => setShowAll((s) => !s)}
              >
                {showAll ? "Show fewer venues" : `Show all ${rows.length} venues`}
              </button>
            )}
            {chosen && (
              <button
                type="button"
                className={shared.linkButton}
                onClick={() => {
                  const next = { ...inputs.venueByAsset };
                  delete next[asset];
                  onChange({ venueByAsset: next });
                }}
              >
                Go back to the best venue
              </button>
            )}
            <a href={attribution.href} target="_blank" rel="noreferrer" className={shared.credit}>
              {attribution.text}
            </a>
          </div>

          <p className={shared.note}>
            Only dollar-settled contracts are listed. A coin-margined short is backed by {asset}{" "}
            itself, which brings back the exposure you are hedging. Venues marked "assumed" or "not
            checked" are read as paying every 8 hours. Assumed ones are never picked for you, so "best
            confirmed" can sit below them. Basis is the contract's premium to spot.
          </p>
        </>
      )}
    </section>
  );
}
