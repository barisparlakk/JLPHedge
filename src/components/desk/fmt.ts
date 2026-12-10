import { pct, usd } from "../../lib/hedge/format";

/** Typographic minus so negative numbers align and read as numbers, not hyphens. */
const MINUS = "−";

function fixMinus(text: string): string {
  return text.replace(/^-/, MINUS).replace(/\(-/, `(${MINUS}`);
}

export function money(value: number, decimals = 0): string {
  return fixMinus(usd(value, { decimals }));
}

export function moneySigned(value: number, decimals = 0): string {
  return fixMinus(usd(value, { decimals, signed: true }));
}

export function moneyCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return fixMinus(`${usd(value / 1e9, { decimals: 2 })}B`);
  if (abs >= 1e6) return fixMinus(`${usd(value / 1e6, { decimals: 1 })}M`);
  if (abs >= 1e4) return fixMinus(`${usd(value / 1e3, { decimals: 0 })}K`);
  return money(value, 0);
}

export function percent(value: number, decimals = 2): string {
  return fixMinus(pct(value, { decimals }));
}

export function percentSigned(value: number, decimals = 2): string {
  return fixMinus(pct(value, { decimals, signed: true }));
}

/** Large percentages read better with one decimal. */
export function percentAuto(value: number): string {
  return percent(value, Math.abs(value) >= 100 ? 1 : 2);
}

export function plain(value: number, decimals = 0): string {
  return fixMinus(
    new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Object.is(value, -0) ? 0 : value),
  );
}

/** Token amounts with sensible precision: 2,342.1 SOL, 1.704 ETH, 0.0714 BTC. */
export function tokens(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 0 : abs >= 100 ? 1 : abs >= 1 ? 3 : abs >= 0.01 ? 4 : 6;
  return plain(value, digits);
}

export function slot(n: number): string {
  return plain(n, 0);
}

const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function dateLabel(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : DATE.format(d);
}

const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

export function dateTimeLabel(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : DATE_TIME.format(d);
}

export function shortDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
        d,
      );
}

export function monthYear(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(
        d,
      );
}

export function intervalLabel(h: { hours: number; verified: boolean; assumed: boolean }): string {
  const base = `${plain(h.hours, 0)}h`;
  if (h.assumed) return `${base}, assumed`;
  if (!h.verified) return `${base}, standard, not checked`;
  return base;
}

export function intervalLabelShort(h: {
  hours: number;
  verified: boolean;
  assumed: boolean;
}): string {
  const base = `${plain(h.hours, 0)}h`;
  if (h.assumed) return `${base}, assumed`;
  if (!h.verified) return `${base}, unconfirmed`;
  return base;
}

export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export function agoLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

/** Parses "12,345.6" style input; returns null when it is not a finite non-negative number. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
