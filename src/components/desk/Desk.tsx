"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildDeskModel, DEFAULT_INPUTS, type DeskInputs, type DeskModel } from "../../lib/desk";
import { Balance } from "./Balance";
import { Bands } from "./Bands";
import { ModelContext } from "./context";
import styles from "./Desk.module.css";
import { Exit } from "./Exit";
import { Header } from "./Header";
import { History } from "./History";
import { Methods } from "./Methods";
import { Orders } from "./Orders";
import { PositionPanel, type PositionSource } from "./PositionPanel";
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
    <div className={styles.skelWrap} aria-busy="true" aria-label="Loading the desk">
      <div className={styles.skelKpis}>
        <div className={styles.skel} style={{ height: "6.5rem" }} />
        <div className={styles.skel} style={{ height: "6.5rem" }} />
        <div className={styles.skel} style={{ height: "6.5rem" }} />
        <div className={styles.skel} style={{ height: "6.5rem" }} />
        <div className={styles.skel} style={{ height: "6.5rem" }} />
      </div>
      <div className={styles.workspace}>
        <div className={styles.leftCol}>
          <div className={styles.skel} style={{ height: "22rem" }} />
          <div className={styles.skel} style={{ height: "16rem" }} />
        </div>
        <div className={styles.rightCol}>
          <div className={styles.skel} style={{ height: "34rem" }} />
        </div>
      </div>
    </div>
  );
}

/** The right-hand Hedge Ticket & Policy Builder card. */
function Controls({
  model,
  inputs,
  onChange,
  source,
  onSourceChange,
}: {
  model: DeskModel;
  inputs: DeskInputs;
  onChange: (p: Partial<DeskInputs>) => void;
  source: PositionSource;
  onSourceChange: (s: PositionSource) => void;
}) {
  const signer = useSigner(model, inputs);
  return (
    <PositionPanel
      model={model}
      inputs={inputs}
      onChange={onChange}
      source={source}
      onSourceChange={onSourceChange}
      ordersSlot={<Orders model={model} inputs={inputs} embedded />}
      signAction={<SignButton s={signer} />}
      signDetail={<SignDetail s={signer} />}
    />
  );
}

export function Desk() {
  const data = useDeskData();
  const [inputs, setInputs] = useState<DeskInputs>(DEFAULT_INPUTS);
  const [source, setSource] = useState<PositionSource>("amount");
  const rightColRef = useRef<HTMLElement>(null);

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
  const hasModel = model !== null;

  useEffect(() => {
    const aside = rightColRef.current;
    if (!aside) return;
    const header = document.querySelector("header");
    const sync = () => {
      const panelH = Math.ceil(aside.getBoundingClientRect().height);
      if (panelH > 0) aside.style.setProperty("--panel-h", `${panelH}px`);
      if (header) {
        const headerH = Math.ceil(header.getBoundingClientRect().height);
        if (headerH > 0) aside.style.setProperty("--header-h", `${headerH}px`);
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(aside);
    if (header) ro.observe(header);
    return () => ro.disconnect();
  }, [hasModel]);
  const retry = useCallback(
    (keys?: Parameters<typeof data.reload>[0]) => data.reload(keys),
    [data],
  );

  const handleConnectClick = useCallback(() => {
    setSource("wallet");
    const panel = document.getElementById("position-panel");
    if (panel) {
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
      panel.focus({ preventScroll: true });
    }
  }, []);

  return (
    <Provide model={model}>
      <div className={styles.shell}>
        <a href="#desk" className={styles.skip}>
          Skip to the desk
        </a>
        <Header
          model={model}
          fetchedAt={data.fetchedAt}
          refreshing={data.refreshing}
          onRefresh={() => retry()}
          onConnectClick={handleConnectClick}
        />

        <main id="desk" className={styles.main} tabIndex={-1}>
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

              <div className={styles.kpiRow}>
                <YieldHero model={model} />
              </div>

              <div className={styles.workspace}>
                <div className={styles.leftCol}>
                  <div className={styles.balanceSlot}>
                    <Balance model={model} hedgeRatio={inputs.hedgeRatio} />
                  </div>
                  <div className={styles.analyticsSlot}>
                    <Ticket model={model} inputs={inputs} />
                  </div>
                  <div className={styles.analyticsSlot}>
                    <Venues
                      model={model}
                      inputs={inputs}
                      onChange={patch}
                      failed={data.failed.derivatives}
                      onRetry={() => retry(["derivatives"])}
                    />
                  </div>
                  <div className={styles.analyticsSlot}>
                    <History
                      model={model}
                      inputs={inputs}
                      onChange={patch}
                      failed={data.failed.history}
                      onRetry={() => retry(["history"])}
                    />
                  </div>
                  <div className={styles.analyticsSlot}>
                    <Bands
                      model={model}
                      inputs={inputs}
                      onChange={patch}
                      failed={data.failed.history}
                      onRetry={() => retry(["history"])}
                    />
                  </div>
                  <div className={styles.analyticsSlot}>
                    <Shocks model={model} />
                  </div>
                  <div className={styles.analyticsSlot}>
                    <Exit
                      model={model}
                      failed={data.failed.jlp}
                      onRetry={() => retry(["jlp"])}
                    />
                  </div>
                  <div className={styles.analyticsSlot}>
                    <Methods model={model} />
                  </div>
                </div>

                <aside
                  ref={rightColRef}
                  className={styles.rightCol}
                  aria-label="Hedge policy builder"
                >
                  <Controls
                    model={model}
                    inputs={inputs}
                    onChange={patch}
                    source={source}
                    onSourceChange={setSource}
                  />
                </aside>
              </div>
            </>
          )}
        </main>

        <footer className={styles.footer}>
          <div className={styles.footerInner}>
            <p>
              JLPHedge sizes hedges and verifies Jupiter JLP custody deltas onchain. It does not
              place trades or hold funds. Signing a policy is free and moves no funds.
            </p>
          </div>
        </footer>
      </div>
    </Provide>
  );
}
