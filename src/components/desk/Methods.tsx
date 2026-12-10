"use client";

import { useId } from "react";
import type { DeskModel } from "../../lib/desk";
import { Num } from "./How";
import { dateTimeLabel, money, percentSigned, plain } from "./fmt";
import styles from "./Methods.module.css";
import shared from "./shared.module.css";

function diffClass(pct: number): string | undefined {
  return Math.abs(pct) < 0.5 ? styles.diffGood : styles.diffWarn;
}

export function Methods({ model }: { model: DeskModel }) {
  const uid = useId();
  const p = model.pool;
  const formulas = Object.entries(model.formulas);
  const navDiffPct = p.jupiterNavUsd
    ? ((p.navUsd.value - p.jupiterNavUsd.value) / p.jupiterNavUsd.value) * 100
    : null;

  return (
    <section id="methods" className={shared.card} aria-labelledby={`${uid}-h`}>
      <div className={shared.cardHead}>
        <h2 id={`${uid}-h`} className={shared.h2}>
          How these numbers are made
        </h2>
        <span className={styles.slotBadge}>Slot {plain(model.meta.slot, 0)}</span>
      </div>
      <p className={shared.lede}>
        Every figure marked "how" opens its formula and source. Independent onchain and API
        cross-checks stay visible below.
      </p>

      <h3 className={shared.h3}>Cross-checks</h3>
      <div className={shared.tableWrap}>
        <table className={`${shared.table} ${styles.checksTable}`}>
          <caption className={shared.srOnly}>
            Checks of our numbers against independent ones
          </caption>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Ours</th>
              <th scope="col">Independent</th>
              <th scope="col">Difference</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={styles.checkName}>Pool value, recomputed vs stored onchain</td>
              <td data-label="Ours" className={`${shared.num} ${styles.checkOurs}`}>
                <Num
                  figure={p.recomputedAumUsd}
                  text={money(p.recomputedAumUsd.value)}
                  label="recomputed pool value"
                />
              </td>
              <td data-label="Indep." className={`${shared.num} ${styles.checkIndep}`}>
                {money(p.aumUsd.value)}
              </td>
              <td className={`${shared.num} ${styles.checkDiff}`}>
                <span className={diffClass(p.aumCheckPct.value)}>
                  <Num
                    figure={p.aumCheckPct}
                    text={percentSigned(p.aumCheckPct.value, 3)}
                    label="onchain check"
                  />
                </span>
              </td>
            </tr>
            {p.jupiterAumUsd && p.aumVsJupiterPct ? (
              <tr>
                <td className={styles.checkName}>Pool value, recomputed vs Jupiter's API</td>
                <td data-label="Ours" className={`${shared.num} ${styles.checkOurs}`}>
                  {money(p.recomputedAumUsd.value)}
                </td>
                <td data-label="Indep." className={`${shared.num} ${styles.checkIndep}`}>
                  {money(p.jupiterAumUsd.value)}
                </td>
                <td className={`${shared.num} ${styles.checkDiff}`}>
                  <span className={diffClass(p.aumVsJupiterPct.value)}>
                    <Num
                      figure={p.aumVsJupiterPct}
                      text={percentSigned(p.aumVsJupiterPct.value, 3)}
                      label="Jupiter check"
                    />
                  </span>
                </td>
              </tr>
            ) : null}
            {p.jupiterNavUsd && navDiffPct !== null ? (
              <tr>
                <td className={styles.checkName}>JLP price, our NAV vs Jupiter's</td>
                <td data-label="Ours" className={`${shared.num} ${styles.checkOurs}`}>
                  <Num figure={p.navUsd} text={money(p.navUsd.value, 4)} label="NAV" />
                </td>
                <td data-label="Indep." className={`${shared.num} ${styles.checkIndep}`}>
                  {money(p.jupiterNavUsd.value, 4)}
                </td>
                <td className={`${shared.num} ${styles.checkDiff}`}>
                  <span className={diffClass(navDiffPct)}>{percentSigned(navDiffPct, 3)}</span>
                </td>
              </tr>
            ) : null}
            {p.dexPriceUsd && p.dexPremiumPct ? (
              <tr>
                <td className={styles.checkName}>JLP price, NAV vs DEX trade price</td>
                <td data-label="Ours" className={`${shared.num} ${styles.checkOurs}`}>
                  {money(p.navUsd.value, 4)}
                </td>
                <td data-label="Indep." className={`${shared.num} ${styles.checkIndep}`}>
                  {money(p.dexPriceUsd.value, 4)}
                </td>
                <td className={`${shared.num} ${styles.checkDiff}`}>
                  <span className={diffClass(p.dexPremiumPct.value)}>
                    <Num
                      figure={p.dexPremiumPct}
                      text={percentSigned(p.dexPremiumPct.value, 3)}
                      label="DEX premium"
                    />
                  </span>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <details className={styles.accordion}>
        <summary className={styles.accordionSummary}>
          <span>Show vault balances, formulas and sources</span>
          <span className={styles.accordionMeta}>
            {model.assets.length} custodies, {formulas.length} formulas, {model.sources.length}{" "}
            sources
          </span>
        </summary>

        <div className={styles.accordionBody}>
          <div>
            <h3 className={shared.h3}>Vault balances</h3>
            <p className={styles.subNote}>
              Each custody's token vault compared with what the pool's accounting says it holds. A
              gap does not change pool value, which uses the accounting figure.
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
          </div>

          <div>
            <h3 className={shared.h3}>Formulas</h3>
            <dl className={styles.formulas}>
              {formulas.map(([id, f]) => (
                <div key={id} className={styles.formula}>
                  <dt>{f.title}</dt>
                  <dd className={styles.expression}>{f.expression}</dd>
                  <dd className={styles.explain}>{f.explanation}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div>
            <h3 className={shared.h3}>Sources</h3>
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
          </div>
        </div>
      </details>

      <p className={shared.note}>
        Pool slot {plain(model.meta.slot, 0)}. Model built {dateTimeLabel(model.meta.builtAt)}.
      </p>
    </section>
  );
}
