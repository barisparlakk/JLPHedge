"use client";

import { useEffect, useId, useState } from "react";
import shared from "./shared.module.css";

function clampTo(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function show(value: number, decimals: number): string {
  return Number.isFinite(value) ? String(Number(value.toFixed(decimals))) : "";
}

/** A numeric text field with a draft, so typing "1." or an empty box does not fight the value. */
export function NumberField({
  label,
  value,
  onCommit,
  min,
  max,
  decimals = 0,
  suffix,
  hint,
  id: idProp,
}: {
  label: string;
  value: number;
  onCommit: (next: number) => void;
  min: number;
  max: number;
  decimals?: number;
  suffix?: string;
  hint?: string;
  id?: string;
}) {
  const auto = useId();
  const id = idProp ?? auto;
  const [draft, setDraft] = useState(show(value, decimals));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(show(value, decimals));
  }, [value, decimals, focused]);

  return (
    <div className={shared.field}>
      <label className={shared.label} htmlFor={id}>
        {label}
        {suffix ? ` (${suffix})` : ""}
      </label>
      <input
        id={id}
        className={shared.input}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={draft}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          const n = Number(text.replace(/,/g, ""));
          if (text.trim() !== "" && Number.isFinite(n) && n >= min && n <= max) onCommit(n);
        }}
        onBlur={() => {
          setFocused(false);
          const n = Number(draft.replace(/,/g, ""));
          if (draft.trim() === "" || !Number.isFinite(n)) {
            setDraft(show(value, decimals));
            return;
          }
          const clamped = clampTo(n, min, max);
          onCommit(clamped);
          setDraft(show(clamped, decimals));
        }}
      />
      {hint ? (
        <span id={`${id}-hint`} className={shared.hint}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}
