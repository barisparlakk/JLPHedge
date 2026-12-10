"use client";

import { createContext, useContext } from "react";
import type { DeskModel, Figure } from "../../lib/desk";

export const ModelContext = createContext<DeskModel | null>(null);

export function useModel(): DeskModel {
  const model = useContext(ModelContext);
  if (!model) throw new Error("useModel must be used inside a desk model provider");
  return model;
}

export const COINGECKO_HREF =
  "https://www.coingecko.com/en/api?utm_source=jlphedge&utm_medium=referral";

/** A figure-shaped handle for a formula that belongs to a whole table rather than one number. */
export function formulaFigure(model: DeskModel, formulaId: string, sourceIds?: string[]): Figure {
  return {
    value: 0,
    unit: "ratio",
    formulaId,
    sourceIds: sourceIds ?? model.pool.navUsd.sourceIds,
    computedByUs: true,
  };
}
