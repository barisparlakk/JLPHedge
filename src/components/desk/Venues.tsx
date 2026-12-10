"use client";

import { useId, useMemo, useState } from "react";
import type { AssetSymbol, DeskInputs, DeskModel, VenueRow } from "../../lib/desk";
import { COINGECKO_HREF } from "./context";
import { How } from "./How";
import { intervalLabel, intervalLabelShort, moneyCompact, percent, percentSigned } from "./fmt";
import shared from "./shared.module.css";
import { Tabs } from "./Tabs";
import styles from "./Venues.module.css";

const ASSETS: AssetSymbol[] = ["SOL", "ETH", "BTC"];
const COLLAPSED = 4;

export function Venues({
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
  const [asset, setAsset] = useState<AssetSymbol>("SOL");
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
    <section id="venues" className={shared.card} aria-labelledby={`${uid}-h`}>
      <div className={shared.cardHead}>
        <h2 id={`${uid}-h`} className={shared.h2}>
          Where to short
        </h2>
        <span className={styles.attrTop}>
          <a href={attribution.href} target="_blank" rel="noreferrer">
            {attribution.text}
          </a>
        </span>
      </div>
      <p className={shared.lede}>
        Perpetual funding paid to shorts on each venue. Select a row to route that asset's short leg
        in your hedge ticket.
      </p>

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
        <Tabs
          label="Asset"
          value={asset}
          onChange={(a) => {
            setAsset(a);
            setShowAll(false);
          }}
          tabs={ASSETS.map((a) => ({ id: a, label: a }))}
        >
          <div className={styles.consensusBar}>
            <div className={styles.consensusMeta}>
              <p className={styles.consensus}>
                Consensus {asset} funding:{" "}
                <strong className={consensus.value >= 0 ? shared.pos : shared.neg}>
                  {percentSigned(consensus.value)} a year
                </strong>{" "}
                <How figure={consensus} label={`${asset} consensus funding`} />
                {!hedged && <span className={shared.hint}> {asset} is not hedged right now.</span>}
              </p>
              {pastYearFunding && (
                <p className={styles.pastYearFunding}>
                  Past year on Hyperliquid:{" "}
                  <strong className={pastYearFunding.value >= 0 ? shared.pos : shared.neg}>
                    {percentSigned(pastYearFunding.value, 1)}
                  </strong>{" "}
                  <How
                    figure={pastYearFunding}
                    label={`${asset} past-year Hyperliquid funding`}
                  />
                </p>
              )}
              {marketOi && (
                <p className={styles.marketOi}>
                  Open interest, all venues:{" "}
                  <strong className={shared.num}>
                    {moneyCompact(marketOi.openInterestUsd.value)}
                  </strong>{" "}
                  (
                  <span
                    className={`${shared.num} ${
                      marketOi.oiChange24hPct.value >= 0 ? shared.pos : shared.neg
                    }`}
                  >
                    {percentSigned(marketOi.oiChange24hPct.value, 1)}
                  </span>{" "}
                  in 24h){" "}
                  <How
                    figure={marketOi.openInterestUsd}
                    label={`${asset} market-wide open interest`}
                  />
                </p>
              )}
            </div>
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
                Reset to best venue
              </button>
            )}
          </div>

          <div className={shared.tableWrap} role="radiogroup" aria-label={`${asset} venue`}>
            <table className={`${shared.table} ${styles.venueTable}`}>
              <caption className={shared.srOnly}>
                {asset} perpetual venues, best net yield first
              </caption>
              <thead>
                <tr>
                  <th scope="col">Market</th>
                  <th scope="col" className={styles.deskOnly}>
                    Rate
                  </th>
                  <th scope="col">Interval</th>
                  <th scope="col">Funding APR</th>
                  <th scope="col" className={styles.deskOnly}>
                    Basis
                  </th>
                  <th scope="col">Open interest</th>
                  <th scope="col">Net yield if used</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const rid = `${uid}-${asset}-${r.market}`;
                  const fundingPositive = r.fundingAprPct >= 0;
                  return (
                    <tr key={r.market + r.symbol} data-selected={r.isSelected}>
                      <td className={styles.cellMarket}>
                        <label className={styles.pick} htmlFor={rid}>
                          <input
                            id={rid}
                            type="radio"
                            name={`${uid}-${asset}`}
                            checked={r.isSelected}
                            onChange={() =>
                              onChange({
                                venueByAsset: { ...inputs.venueByAsset, [asset]: r.market },
                              })
                            }
                          />
                          <span className={styles.dot} aria-hidden="true" />
                          <span className={styles.name}>
                            {r.market}
                            {r.isSolanaNative && (
                              <span className={`${shared.tag} ${shared.tagSolana}`}>Solana</span>
                            )}
                            {r.isBest && (
                              <span className={`${shared.tag} ${shared.tagBest}`}>Best</span>
                            )}
                            <span className={styles.contract}>{r.symbol}</span>
                          </span>
                        </label>
                      </td>
                      <td className={`${shared.num} ${styles.deskOnly}`}>
                        {percent(r.fundingRatePct, 4)}
                      </td>
                      <td className={`${styles.intervalCell} ${styles.cellInterval}`}>
                        <span className={styles.intervalFull}>
                          {intervalLabel({
                            hours: r.intervalHours,
                            verified: r.intervalVerified,
                            assumed: r.intervalAssumed,
                          })}
                        </span>
                        <span className={styles.intervalShort} aria-hidden="true">
                          {intervalLabelShort({
                            hours: r.intervalHours,
                            verified: r.intervalVerified,
                            assumed: r.intervalAssumed,
                          })}
                        </span>
                      </td>
                      <td
                        className={`${shared.num} ${styles.cellFunding} ${
                          fundingPositive ? shared.pos : shared.neg
                        }`}
                      >
                        {percentSigned(r.fundingAprPct, 1)}
                      </td>
                      <td className={`${shared.num} ${styles.deskOnly}`}>
                        {r.basisPct === null ? "None" : percentSigned(r.basisPct, 2)}
                      </td>
                      <td className={`${shared.num} ${styles.cellOi}`}>
                        {moneyCompact(r.openInterestUsd)}
                      </td>
                      <td className={`${shared.num} ${styles.netCell} ${styles.cellNet}`}>
                        {percent(r.netApyIfUsedPct, 1)}
                        <span className={styles.netMobileLabel} aria-hidden="true">
                          {" "}
                          net
                        </span>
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
          </div>
          <p className={shared.note}>
            "Best" marks the highest net yield among venues whose funding interval is known; the
            others are assumed at 8h. Net yield if used is the whole-position yield on capital with
            this venue standing in for {asset} and the other legs unchanged. Basis is the
            perpetual's premium to spot. Only dollar-settled contracts are listed, the deepest one
            per venue: a coin-margined short is backed by {asset} itself, which would add back the
            exposure you are hedging. Intervals marked "standard, not checked" are the usual 8
            hours without venue confirmation.
          </p>
        </Tabs>
      )}
    </section>
  );
}
