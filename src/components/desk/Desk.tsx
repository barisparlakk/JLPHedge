"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { buildDeskModel, DEFAULT_INPUTS, type DeskInputs, type DeskModel } from "../../lib/desk";
import { Balance } from "./Balance";
import { Bands } from "./Bands";
import { ModelContext } from "./context";
import styles from "./Desk.module.css";
import { Header } from "./Header";
import { History } from "./History";
import { Methods } from "./Methods";
import { Orders } from "./Orders";
import { PositionPanel } from "./PositionPanel";
import shared from "./shared.module.css";
import { Shocks } from "./Shocks";
import { SignButton, SignDetail, Ticket, useSigner } from "./Ticket";
import { useDeskData } from "./useDeskData";
import { Venues } from "./Venues";
import { YieldHero } from "./Yield";

type Built = { model: DeskModel } | { error: string };

function Provide({ model, children }: { model: DeskModel | null; children: ReactNode }) {
  return model ? (
    <ModelContext.Provider value={model}>{children}</ModelContext.Provider>
  ) : (
    <>{children}</>
  );
}

function Skeleton() {
  return (
    <div className={styles.hero} aria-busy="true" aria-label="Loading the desk">
      <div className={styles.cellYield}>
        <div className={styles.skel} style={{ height: "14rem" }} />
      </div>
      <div className={styles.cellBand}>
        <div className={styles.skel} style={{ height: "17rem" }} />
      </div>
      <div className={styles.cellOrders}>
        <div className={styles.skel} style={{ height: "14rem" }} />
      </div>
      <div className={styles.cellControls}>
        <div className={styles.skel} style={{ height: "8rem" }} />
      </div>
    </div>
  );
}

/** The controls need the signer, which needs the model, so they live in a child of the model provider. */
function Controls({
  model,
  inputs,
  onChange,
}: {
  model: DeskModel;
  inputs: DeskInputs;
  onChange: (p: Partial<DeskInputs>) => void;
}) {
  const signer = useSigner(model, inputs);
  return (
    <PositionPanel
      model={model}
      inputs={inputs}
      onChange={onChange}
      signAction={<SignButton s={signer} />}
      signDetail={<SignDetail s={signer} />}
    />
  );
}

export function Desk() {
  const data = useDeskData();
  const [inputs, setInputs] = useState<DeskInputs>(DEFAULT_INPUTS);
  const patch = useCallback(
    (p: Partial<DeskInputs>) => setInputs((prev) => ({ ...prev, ...p })),
    [],
  );

  const built: Built | null = useMemo(() => {
    if (data.status !== "ready") return null;
    try {
      return { model: buildDeskModel(data.payloads, inputs, data.nowIso) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "The pool data could not be read" };
    }
  }, [data.status, data.payloads, inputs, data.nowIso]);

  const model = built && "model" in built ? built.model : null;
  const retry = useCallback(
    (keys?: Parameters<typeof data.reload>[0]) => data.reload(keys),
    [data],
  );

  return (
    <Provide model={model}>
      <div className={styles.page}>
        <a href="#desk" className={styles.skip}>
          Skip to the desk
        </a>
        <Header
          model={model}
          fetchedAt={data.fetchedAt}
          refreshing={data.refreshing}
          onRefresh={() => retry()}
        />

        <main id="desk" className={styles.main2} tabIndex={-1}>
          {built === null && <Skeleton />}

          {built && "error" in built && (
            <div className={styles.fatal}>
              <div className={shared.error} role="alert">
                <span>
                  <strong>The pool did not load.</strong> {built.error}. Nothing can be sized
                  without the pool, so check your connection and try again.
                </span>
                <button type="button" className={shared.button} onClick={() => retry()}>
                  Try again
                </button>
              </div>
            </div>
          )}

          {model && (
            <>
              {model.meta.warnings.length > 0 && (
                <div className={shared.warnings} role="status">
                  <strong>Some data is missing, so parts of the desk are limited.</strong>
                  <ul>
                    {model.meta.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                  <div>
                    <button type="button" className={shared.buttonQuiet} onClick={() => retry()}>
                      Try again
                    </button>
                  </div>
                </div>
              )}

              <div className={styles.hero}>
                <div className={styles.cellYield}>
                  <YieldHero model={model} />
                </div>
                <div className={styles.cellBand}>
                  <Balance model={model} hedgeRatio={inputs.hedgeRatio} />
                </div>
                <div className={styles.cellOrders}>
                  <Orders model={model} inputs={inputs} />
                </div>
                <div className={styles.cellControls}>
                  <Controls model={model} inputs={inputs} onChange={patch} />
                </div>
              </div>

              <div className={styles.rest}>
                <div className={styles.slot}>
                  <Ticket model={model} inputs={inputs} />
                </div>
                <div className={styles.slot}>
                  <Venues
                    model={model}
                    inputs={inputs}
                    onChange={patch}
                    failed={data.failed.derivatives}
                    onRetry={() => retry(["derivatives"])}
                  />
                </div>
                <div className={styles.slot}>
                  <History
                    model={model}
                    inputs={inputs}
                    onChange={patch}
                    failed={data.failed.history}
                    onRetry={() => retry(["history"])}
                  />
                </div>
                <div className={styles.slot}>
                  <Bands
                    model={model}
                    inputs={inputs}
                    onChange={patch}
                    failed={data.failed.history}
                    onRetry={() => retry(["history"])}
                  />
                </div>
                <div className={styles.slot}>
                  <Shocks model={model} />
                </div>
                <div className={styles.slot}>
                  <Methods model={model} />
                </div>
              </div>
            </>
          )}
        </main>

        <footer className={styles.footer}>
          <p>
            JLPHedge sizes hedges and checks the numbers. It does not place trades or hold funds.
            Signing a policy is free and moves no funds.
          </p>
        </footer>
      </div>
    </Provide>
  );
}
