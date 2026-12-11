"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  buildDeskModel,
  DEFAULT_INPUTS,
  type AssetSymbol,
  type DeskInputs,
  type DeskModel,
} from "../../lib/desk";
import { Bands } from "./Bands";
import { Book, reasonSentence, tradeSentence } from "./Book";
import { ModelContext } from "./context";
import styles from "./Desk.module.css";
import { Exit } from "./Exit";
import { Header } from "./Header";
import { History } from "./History";
import { Methods } from "./Methods";
import { Outcome } from "./Outcome";
import { Rail, type PositionSource } from "./Rail";
import shared from "./shared.module.css";
import { Shocks } from "./Shocks";
import { SignButton, SignDetail, useSigner } from "./Sign";
import { Tabs } from "./Tabs";
import { useDeskData } from "./useDeskData";
import { Venues } from "./Venues";
import { Yield } from "./Yield";

type Built = { model: DeskModel } | { error: string };

const TABS = [
  { id: "venues", label: "Where to short" },
  { id: "yield", label: "Net yield" },
  { id: "history", label: "Past returns" },
  { id: "bands", label: "Rebalancing" },
  { id: "shocks", label: "If prices move" },
  { id: "exit", label: "Getting out" },
  { id: "checks", label: "Checks" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function isTab(id: string): id is TabId {
  return TABS.some((t) => t.id === id);
}

function Provide({ model, children }: { model: DeskModel | null; children: ReactNode }) {
  return model ? (
    <ModelContext.Provider value={model}>{children}</ModelContext.Provider>
  ) : (
    <>{children}</>
  );
}

function Controls(props: {
  model: DeskModel;
  inputs: DeskInputs;
  onChange: (p: Partial<DeskInputs>) => void;
  source: PositionSource;
  onSourceChange: (s: PositionSource) => void;
  onConnect: () => void;
}) {
  const { onConnect, ...form } = props;
  const signer = useSigner(props.model, props.inputs);
  return (
    <Rail {...form}>
      <SignButton s={signer} onConnect={onConnect} />
      <SignDetail s={signer} />
    </Rail>
  );
}

export function Desk() {
  const data = useDeskData();
  const [inputs, setInputs] = useState<DeskInputs>(DEFAULT_INPUTS);
  const [source, setSource] = useState<PositionSource>("amount");
  const [tab, setTab] = useState<TabId>("venues");
  const [venueAsset, setVenueAsset] = useState<AssetSymbol>("SOL");
  const [railHeight, setRailHeight] = useState(0);
  const railRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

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

  /* A tab can be linked to, e.g. /#exit. */
  useEffect(() => {
    const read = () => {
      const id = window.location.hash.slice(1);
      if (isTab(id)) setTab(id);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const openTab = useCallback((id: TabId) => {
    setTab(id);
    window.history.replaceState(null, "", `#${id}`);
  }, []);

  /* The order form sticks. When it is taller than the window, it sticks by its bottom edge. */
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const ro = new ResizeObserver(() => setRailHeight(Math.ceil(rail.offsetHeight)));
    ro.observe(rail);
    return () => ro.disconnect();
  }, [hasModel]);

  const { reload } = data;

  const showWallet = useCallback(() => {
    setSource("wallet");
    const panel = document.getElementById("position-panel");
    panel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    panel?.focus({ preventScroll: true });
  }, []);

  const showVenues = useCallback(
    (asset: AssetSymbol) => {
      setVenueAsset(asset);
      openTab("venues");
      tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [openTab],
  );

  const panel = (m: DeskModel): ReactNode => {
    switch (tab) {
      case "venues":
        return (
          <Venues
            model={m}
            inputs={inputs}
            onChange={patch}
            asset={venueAsset}
            onAsset={setVenueAsset}
            failed={data.failed.derivatives}
            onRetry={() => reload(["derivatives"])}
          />
        );
      case "yield":
        return <Yield model={m} inputs={inputs} />;
      case "history":
        return (
          <History
            model={m}
            inputs={inputs}
            onChange={patch}
            failed={data.failed.history}
            onRetry={() => reload(["history"])}
          />
        );
      case "bands":
        return (
          <Bands
            model={m}
            inputs={inputs}
            onChange={patch}
            failed={data.failed.history}
            onRetry={() => reload(["history"])}
          />
        );
      case "shocks":
        return <Shocks model={m} />;
      case "exit":
        return (
          <Exit model={m} failed={data.failed.jlp} onRetry={() => reload(["jlp"])} />
        );
      case "checks":
        return <Methods model={m} />;
    }
  };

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
          onRefresh={() => reload()}
          onConnectClick={showWallet}
        />

        <main id="desk" className={styles.main} tabIndex={-1}>
          <div className={styles.hero} data-surface="cobalt">
            {built === null && (
              <div className={styles.waiting} aria-busy="true">
                <h1 className={styles.trade}>Reading Jupiter's pool</h1>
                <p className={styles.reason}>
                  Decoding what JLP holds on Solana and the funding each venue pays.
                </p>
                <div className={styles.loading} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}

            {built && "error" in built && (
              <div className={styles.waiting}>
                <h1 className={styles.trade}>The pool did not load</h1>
                <div className={shared.error} role="alert">
                  <span>
                    {built.error}. Nothing can be sized without the pool, so check your connection
                    and try again.
                  </span>
                  <button type="button" className={shared.button} onClick={() => reload()}>
                    Try again
                  </button>
                </div>
              </div>
            )}

            {model && (
              <>
                {model.meta.warnings.length > 0 && (
                  <div className={shared.warnings} role="status">
                    <div>
                      <strong>Some data is missing, so parts of the desk are limited.</strong>
                      <ul>
                        {model.meta.warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    </div>
                    <button type="button" className={shared.buttonQuiet} onClick={() => reload()}>
                      Try again
                    </button>
                  </div>
                )}
                <div>
                  <h1 className={styles.trade}>{tradeSentence(model)}</h1>
                  <p className={styles.reason}>{reasonSentence(model, inputs.hedgeRatio)}</p>
                </div>
                <Book model={model} onVenue={showVenues} />
                <Outcome model={model} />
              </>
            )}
          </div>

          {model && (
            <aside className={styles.side} data-surface="cobalt" aria-label="Order form">
              <div
                ref={railRef}
                className={styles.stick}
                style={{ "--rail-h": `${railHeight}px` } as CSSProperties}
              >
                <Controls
                  model={model}
                  inputs={inputs}
                  onChange={patch}
                  source={source}
                  onSourceChange={setSource}
                  onConnect={showWallet}
                />
              </div>
            </aside>
          )}

          {model && (
            <div ref={tabsRef} className={styles.detail}>
              <Tabs label="Hedge details" tabs={[...TABS]} value={tab} onChange={openTab}>
                {panel(model)}
              </Tabs>
              <footer className={styles.footer}>
                JLPHedge sizes hedges. It places no trades and holds no funds. Not financial advice.
              </footer>
            </div>
          )}
        </main>
      </div>
    </Provide>
  );
}
