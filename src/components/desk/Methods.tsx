"use client";

import { useId, type ReactNode } from "react";
import type { DeskModel } from "../../lib/desk";
import { dateTimeLabel, money, percentSigned, plain } from "./fmt";
import { Num } from "./How";
import styles from "./Methods.module.css";
import shared from "./shared.module.css";

export function Methods({ model }: { model: DeskModel }) {
  const uid = useId();
  const p = model.pool;
  const formulas = Object.entries(model.formulas);

  const checks: Array<{ name: string; ours: ReactNode; theirs: string; pct: number; diff: ReactNode }> = [
    {
      name: "Pool value, against the value stored onchain",
      ours: (
        <Num
          figure={p.recomputedAumUsd}
          text={money(p.recomputedAumUsd.value)}
          label="recomputed pool value"
        />
      ),
      theirs: money(p.aumUsd.value),
      pct: p.aumCheckPct.value,
      diff: (
        <Num
          figure={p.aumCheckPct}
          text={percentSigned(p.aumCheckPct.value, 3)}
          label="onchain check"
        />
      ),
    },
  ];
  if (p.jupiterAumUsd && p.aumVsJupiterPct) {
    checks.push({
      name: "Pool value, against Jupiter's API",
      ours: money(p.recomputedAumUsd.value),
      theirs: money(p.jupiterAumUsd.value),
      pct: p.aumVsJupiterPct.value,
      diff: (
        <Num
          figure={p.aumVsJupiterPct}
          text={percentSigned(p.aumVsJupiterPct.value, 3)}
          label="Jupiter check"
        />
      ),
    });
  }
  if (p.jupiterNavUsd) {
    const pct = ((p.navUsd.value - p.jupiterNavUsd.value) / p.jupiterNavUsd.value) * 100;
    checks.push({
      name: "JLP value, against Jupiter's",
      ours: <Num figure={p.navUsd} text={money(p.navUsd.value, 4)} label="NAV" />,
      theirs: money(p.jupiterNavUsd.value, 4),
      pct,
      diff: percentSigned(pct, 3),
    });
  }
  if (p.dexPriceUsd && p.dexPremiumPct) {
    checks.push({
      name: "JLP value, against its DEX price",
      ours: money(p.navUsd.value, 4),
      theirs: money(p.dexPriceUsd.value, 4),
      pct: p.dexPremiumPct.value,
      diff: (
        <Num
          figure={p.dexPremiumPct}
          text={percentSigned(p.dexPremiumPct.value, 3)}
          label="DEX premium"
        />
      ),
    });
  }

  return (
    <section aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className={shared.h2}>
        How these numbers are checked
      </h2>
      <p className={shared.lede}>
        We rebuild the pool from its Solana accounts at slot {plain(model.meta.slot, 0)}, then
        compare it with numbers we did not make. Any number with a dashed underline opens its formula
        and sources.
      </p>

      <table className={`${shared.table} ${styles.gap}`}>
        <caption className={shared.srOnly}>Checks of our numbers against independent ones</caption>
        <thead>
          <tr>
            <th scope="col">Check</th>
            <th scope="col">Ours</th>
            <th scope="col">Theirs</th>
            <th scope="col">Difference</th>
          </tr>
        </thead>
        <tbody>
          {checks.map((c) => (
            <tr key={c.name}>
              <td>{c.name}</td>
              <td className={shared.num}>{c.ours}</td>
              <td className={shared.num}>{c.theirs}</td>
              <td
                className={`${shared.num} ${shared.strong} ${Math.abs(c.pct) < 0.5 ? shared.pos : shared.neg}`}
              >
                {c.diff}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <details className={styles.more}>
        <summary>Token vaults against pool accounting, {model.assets.length} custodies</summary>
        <p className={shared.hint}>
          A gap here does not change pool value, which uses the accounting figure.
        </p>
        <table className={shared.table}>
          <thead>
            <tr>
              <th scope="col">Custody</th>
              <th scope="col">Vault gap</th>
              <th scope="col" className={styles.left}>
                What it means
              </th>
            </tr>
          </thead>
          <tbody>
            {model.assets.map((a) => (
              <tr key={a.mint}>
                <th scope="row">{a.symbol}</th>
                <td className={shared.num}>{percentSigned(a.vaultCheck.diffPct, 3)}</td>
                <td className={styles.left}>{a.vaultCheck.explained}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <details className={styles.more}>
        <summary>All {formulas.length} formulas</summary>
        <dl className={styles.formulas}>
          {formulas.map(([id, f]) => (
            <div key={id}>
              <dt>{f.title}</dt>
              <dd>{f.expression}</dd>
              <dd>{f.explanation}</dd>
            </div>
          ))}
        </dl>
      </details>

      <details className={styles.more}>
        <summary>All {model.sources.length} sources</summary>
        <ul className={styles.sources}>
          {model.sources.map((s) => (
            <li key={s.id}>
              <strong>{s.provider}</strong> {s.label}
              <span>
                {s.endpoint}, fetched {dateTimeLabel(s.fetchedAt)}
                {s.attribution && (
                  <>
                    .{" "}
                    <a href={s.attribution.href} target="_blank" rel="noreferrer">
                      {s.attribution.text}
                    </a>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
