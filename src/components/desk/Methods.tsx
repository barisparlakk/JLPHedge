"use client";

import { useId } from "react";
import type { DeskModel } from "../../lib/desk";
import { Num } from "./How";
import { dateTimeLabel, money, percentSigned, plain } from "./fmt";
import styles from "./Methods.module.css";
import shared from "./shared.module.css";

export function Methods({ model }: { model: DeskModel }) {
  const uid = useId();
  const p = model.pool;
  const formulas = Object.entries(model.formulas);

  return (
    <section className={shared.section} aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2}>
        How these numbers are made
      </h2>
      <p className={shared.lede}>
        Every figure marked "how" opens its formula and source. The full set is here, with the
        checks that compare our numbers to independent ones.
      </p>

      <h3 className={shared.h3}>Cross-checks</h3>
      <div className={shared.tableWrap}>
        <table className={`${shared.table} ${shared.stack}`}>
          <caption className={shared.srOnly}>
            Checks of our numbers against independent ones
          </caption>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Ours</th>
              <th scope="col">Other</th>
              <th scope="col">Difference</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td data-primary="true">Pool value, recomputed vs stored onchain</td>
              <td data-label="Ours" className={shared.num}>
                <Num
                  figure={p.recomputedAumUsd}
                  text={money(p.recomputedAumUsd.value)}
                  label="recomputed pool value"
                />
              </td>
              <td data-label="Other" className={shared.num}>
                {money(p.aumUsd.value)}
              </td>
              <td data-label="Difference" className={shared.num}>
                <Num
                  figure={p.aumCheckPct}
                  text={percentSigned(p.aumCheckPct.value, 3)}
                  label="onchain check"
                />
              </td>
            </tr>
            {p.jupiterAumUsd && p.aumVsJupiterPct ? (
              <tr>
                <td data-primary="true">Pool value, recomputed vs Jupiter's API</td>
                <td data-label="Ours" className={shared.num}>
                  {money(p.recomputedAumUsd.value)}
                </td>
                <td data-label="Other" className={shared.num}>
                  {money(p.jupiterAumUsd.value)}
                </td>
                <td data-label="Difference" className={shared.num}>
                  <Num
                    figure={p.aumVsJupiterPct}
                    text={percentSigned(p.aumVsJupiterPct.value, 3)}
                    label="Jupiter check"
                  />
                </td>
              </tr>
            ) : null}
            {p.jupiterNavUsd ? (
              <tr>
                <td data-primary="true">JLP price, our NAV vs Jupiter's</td>
                <td data-label="Ours" className={shared.num}>
                  <Num figure={p.navUsd} text={money(p.navUsd.value, 4)} label="NAV" />
                </td>
                <td data-label="Other" className={shared.num}>
                  {money(p.jupiterNavUsd.value, 4)}
                </td>
                <td data-label="Difference" className={shared.num}>
                  {percentSigned(
                    ((p.navUsd.value - p.jupiterNavUsd.value) / p.jupiterNavUsd.value) * 100,
                    3,
                  )}
                </td>
              </tr>
            ) : null}
            {p.dexPriceUsd && p.dexPremiumPct ? (
              <tr>
                <td data-primary="true">JLP price, NAV vs DEX trade price</td>
                <td data-label="Ours" className={shared.num}>
                  {money(p.navUsd.value, 4)}
                </td>
                <td data-label="Other" className={shared.num}>
                  {money(p.dexPriceUsd.value, 4)}
                </td>
                <td data-label="Difference" className={shared.num}>
                  <Num
                    figure={p.dexPremiumPct}
                    text={percentSigned(p.dexPremiumPct.value, 3)}
                    label="DEX premium"
                  />
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <h3 className={`${shared.h3} ${styles.gap}`}>Vault balances</h3>
      <p className={shared.note}>
        Each custody's token vault compared with what the pool's accounting says it holds. A gap
        does not change pool value, which uses the accounting figure.
      </p>
      <div className={shared.tableWrap}>
        <table className={`${shared.table} ${shared.stack}`}>
          <caption className={shared.srOnly}>
            Vault balance against pool accounting, per custody
          </caption>
          <thead>
            <tr>
              <th scope="col">Custody</th>
              <th scope="col">Vault vs accounting</th>
              <th scope="col">What it means</th>
            </tr>
          </thead>
          <tbody>
            {model.assets.map((a) => (
              <tr key={a.mint}>
                <td data-primary="true">{a.symbol}</td>
                <td data-label="Vault vs accounting" className={shared.num}>
                  {percentSigned(a.vaultCheck.diffPct, 3)}
                </td>
                <td data-label="What it means" data-align="left" className={styles.explain}>
                  {a.vaultCheck.explained}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className={`${shared.h3} ${styles.gap}`}>Formulas</h3>
      <dl className={styles.formulas}>
        {formulas.map(([id, f]) => (
          <div key={id} className={styles.formula}>
            <dt>{f.title}</dt>
            <dd className={styles.expression}>{f.expression}</dd>
            <dd className={styles.explain}>{f.explanation}</dd>
          </div>
        ))}
      </dl>

      <h3 className={`${shared.h3} ${styles.gap}`}>Sources</h3>
      <ul className={styles.sources}>
        {model.sources.map((s) => (
          <li key={s.id}>
            <p className={styles.sourceHead}>
              <strong>{s.provider}</strong> {s.label}
            </p>
            <p className={styles.sourceMeta}>
              {s.endpoint}. Fetched {dateTimeLabel(s.fetchedAt)}.
            </p>
            {s.attribution && (
              <p className={styles.sourceMeta}>
                <a href={s.attribution.href} target="_blank" rel="noreferrer">
                  {s.attribution.text}
                </a>
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className={shared.note}>
        Pool slot {plain(model.meta.slot, 0)}. Model built {dateTimeLabel(model.meta.builtAt)}.
      </p>
    </section>
  );
}
