/**
 * Boundary conversion helpers (bigint fixed-point <-> JS number) and Intl formatters
 * for USD and percentage display values.
 */

/**
 * Converts a fixed-point bigint token/USD amount with `decimals` decimal places to a JS number.
 * Splits integer and fractional parts before float division to preserve precision for large values.
 */
export function rawToNumber(raw: bigint, decimals: number): number {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new RangeError(`decimals must be a non-negative integer, got ${decimals}`);
  }
  if (decimals === 0) {
    return Number(raw);
  }
  const scale = 10n ** BigInt(decimals);
  const whole = raw / scale;
  const frac = raw % scale;
  return Number(whole) + Number(frac) / Number(scale);
}

/**
 * Converts a finite JS number to a fixed-point bigint scaled by 10^decimals using Math.round.
 */
export function numberToRaw(value: number, decimals: number): bigint {
  if (!Number.isFinite(value)) {
    throw new RangeError(`value must be finite, got ${value}`);
  }
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new RangeError(`decimals must be a non-negative integer, got ${decimals}`);
  }
  return BigInt(Math.round(value * 10 ** decimals));
}

export interface UsdFormatOptions {
  /** Decimal places (default 2). */
  decimals?: number;
  /** Use compact notation such as $591.54M (default false). */
  compact?: boolean;
  /** Always show + / - sign for non-zero numbers (default false). */
  signed?: boolean;
}

/**
 * Formats a USD amount using Intl.NumberFormat (en-US, 2 decimal places by default).
 */
export function usd(value: number, opts?: UsdFormatOptions): string {
  const decimals = opts?.decimals ?? 2;
  const normalized = Object.is(value, -0) ? 0 : value;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    notation: opts?.compact ? "compact" : "standard",
    signDisplay: opts?.signed ? "exceptZero" : "auto",
  }).format(normalized);
}

export interface PctFormatOptions {
  /** Decimal places (default 2). */
  decimals?: number;
  /** Always show + / - sign for non-zero numbers (default false). */
  signed?: boolean;
  /**
   * When false (default), `value` is already in percentage points (e.g. 32.1 -> "32.10%").
   * When true, `value` is a decimal fraction (e.g. 0.4827 -> "48.27%").
   */
  isFraction?: boolean;
}

/**
 * Formats a percentage value using Intl.NumberFormat (en-US, 2 decimal places by default).
 */
export function pct(value: number, opts?: PctFormatOptions): string {
  const decimals = opts?.decimals ?? 2;
  const fraction = opts?.isFraction ? value : value / 100;
  const normalized = Object.is(fraction, -0) ? 0 : fraction;
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    signDisplay: opts?.signed ? "exceptZero" : "auto",
  }).format(normalized);
}
