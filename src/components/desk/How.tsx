"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { Figure } from "../../lib/desk";
import { useModel } from "./context";
import { dateTimeLabel } from "./fmt";
import styles from "./How.module.css";
import shared from "./shared.module.css";

const POPOVER_WIDTH = 352;
const MARGIN = 12;

function Popover({
  figure,
  anchor,
  id,
  onClose,
}: {
  figure: Figure;
  anchor: React.RefObject<HTMLButtonElement | null>;
  id: string;
  onClose: () => void;
}) {
  const model = useModel();
  const ref = useRef<HTMLDivElement>(null);
  const formula = figure.formulaId ? model.formulas[figure.formulaId] : undefined;
  const sources = figure.sourceIds
    .map((sid) => model.sources.find((s) => s.id === sid))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));
  const cg = sources.find((s) => s.provider === "CoinGecko" && s.attribution);

  const place = useCallback(() => {
    const pop = ref.current;
    const btn = anchor.current;
    if (!pop || !btn) return;
    const r = btn.getBoundingClientRect();
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - MARGIN * 2);
    const left = Math.min(Math.max(MARGIN, r.left), window.innerWidth - width - MARGIN);
    const h = pop.offsetHeight;
    const below = r.bottom + 6;
    const top =
      below + h > window.innerHeight - MARGIN && r.top - 6 - h > MARGIN
        ? r.top - 6 - h
        : Math.max(MARGIN, Math.min(below, window.innerHeight - h - MARGIN));
    pop.style.width = `${width}px`;
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }, [anchor]);

  useLayoutEffect(() => {
    place();
    ref.current?.focus({ preventScroll: true });
  }, [place]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, onClose, place]);

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="dialog"
      aria-label={formula ? `How: ${formula.title}` : "How this number is made"}
      tabIndex={-1}
      className={styles.popover}
    >
      {formula ? (
        <>
          <h4 className={styles.title}>{formula.title}</h4>
          <p className={styles.expression}>{formula.expression}</p>
          <p className={styles.explain}>{formula.explanation}</p>
        </>
      ) : (
        <h4 className={styles.title}>Where this comes from</h4>
      )}
      {sources.length > 0 && (
        <ul className={styles.sources}>
          {sources.map((s) => (
            <li key={s.id}>
              <span className={styles.provider}>{s.provider}</span> {s.label}
              <span className={styles.meta}>
                {s.endpoint}, fetched {dateTimeLabel(s.fetchedAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.sources}>
        {figure.computedByUs
          ? "Calculated by JLPHedge from the sources above."
          : "Reported by the source, not recalculated."}
      </p>
      <div className={styles.foot}>
        {cg?.attribution && (
          <a href={cg.attribution.href} target="_blank" rel="noreferrer">
            {cg.attribution.text}
          </a>
        )}
        <button type="button" className={styles.close} onClick={onClose}>
          Close
        </button>
      </div>
    </div>,
    document.body,
  );
}

function useHow() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => {
    setOpen(false);
    btn.current?.focus({ preventScroll: true });
  }, []);
  const trigger = {
    ref: btn,
    type: "button" as const,
    "aria-expanded": open,
    "aria-controls": open ? id : undefined,
    "aria-haspopup": "dialog" as const,
    onClick: () => setOpen((o) => !o),
  };
  const popover = (figure: Figure) =>
    open ? <Popover figure={figure} anchor={btn} id={id} onClose={close} /> : null;
  return { trigger, popover };
}

/** A text button that opens the formula and sources behind a table or chart. */
export function How({
  figure,
  label,
  text = "How this is calculated",
}: {
  figure: Figure;
  label: string;
  text?: string;
}) {
  const { trigger, popover } = useHow();
  return (
    <>
      <button {...trigger} className={styles.link}>
        {text}
        <span className={shared.srOnly}>: {label}</span>
      </button>
      {popover(figure)}
    </>
  );
}

/** A figure. When it has a formula, the number itself opens it. */
export function Num({ figure, text, label }: { figure: Figure; text: string; label: string }) {
  const { trigger, popover } = useHow();
  if (!figure.formulaId) return <>{text}</>;
  return (
    <>
      <button {...trigger} className={styles.num}>
        {text}
        <span className={shared.srOnly}>, how {label} is made</span>
      </button>
      {popover(figure)}
    </>
  );
}
