"use client";

import { useId, useState } from "react";
import styles from "./LineChart.module.css";
import shared from "./shared.module.css";
import { niceTicks, useWidth } from "./useWidth";

export interface Line {
  key: string;
  label: string;
  /** A CSS colour, usually a token. */
  color: string;
  values: number[];
  /** The line the reader should look at first. */
  main?: boolean;
  dashed?: boolean;
}

const LABEL_GAP = 18;

/** Pushes end labels apart so they never overlap, and keeps them inside the plot. */
function spread(ys: number[], lo: number, hi: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < order.length; k++) {
    order[k]!.y = Math.max(order[k]!.y, order[k - 1]!.y + LABEL_GAP);
  }
  const over = (order[order.length - 1]?.y ?? 0) - hi;
  if (over > 0) for (const o of order) o.y -= over;
  const under = lo - (order[0]?.y ?? lo);
  if (under > 0) for (const o of order) o.y += under;
  const out: number[] = [];
  for (const o of order) out[o.i] = o.y;
  return out;
}

/** Lines over time with named ends, a hover readout and a table for screen readers. */
export function LineChart({
  title,
  lines,
  pointLabels,
  tickLabels,
  format,
  formatTick,
  zero = false,
}: {
  title: string;
  lines: Line[];
  /** One per point, shown on hover and in the table. */
  pointLabels: string[];
  /** One per point, shown under the axis. */
  tickLabels: string[];
  format: (v: number) => string;
  formatTick: (v: number) => string;
  /** Always keep zero in view and mark it. */
  zero?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const [ref, width] = useWidth<HTMLDivElement>(900);
  const [hover, setHover] = useState<number | null>(null);

  const n = pointLabels.length;
  const W = Math.max(280, width);
  const narrow = W < 560;
  const H = narrow ? 230 : 320;
  const longest = Math.max(
    ...lines.map((l) => l.label.length + (narrow ? 0 : format(l.values[n - 1] ?? 0).length + 1)),
  );
  const M = { top: 12, right: Math.round(longest * 7.2) + 22, bottom: 28, left: 50 };
  const pw = W - M.left - M.right;
  const ph = H - M.top - M.bottom;

  const all = lines.flatMap((l) => l.values);
  const lo = Math.min(...all, ...(zero ? [0] : []));
  const hi = Math.max(...all, ...(zero ? [0] : []));
  const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.01 || 1;
  const yMin = lo - pad;
  const yMax = hi + pad;

  const x = (i: number) => M.left + (i / Math.max(1, n - 1)) * pw;
  const y = (v: number) => M.top + (1 - (v - yMin) / (yMax - yMin)) * ph;
  const path = (values: number[]) =>
    values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");

  const xCount = narrow ? 3 : 6;
  const xTicks = Array.from({ length: xCount }, (_, k) => Math.round((k / (xCount - 1)) * (n - 1)));
  const ends = spread(
    lines.map((l) => y(l.values[n - 1] ?? 0)),
    M.top + 6,
    H - M.bottom - 4,
  );
  const sampleStep = Math.max(1, Math.round(n / 12));

  return (
    <figure className={styles.figure}>
      <div ref={ref} className={styles.plot}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-labelledby={`${uid}-t`}>
          <title id={`${uid}-t`}>{title}</title>
          {niceTicks(yMin, yMax, 4).map((t) => (
            <g key={t}>
              <line
                x1={M.left}
                x2={W - M.right}
                y1={y(t)}
                y2={y(t)}
                className={zero && t === 0 ? styles.zero : styles.grid}
              />
              <text x={M.left - 10} y={y(t) + 4} textAnchor="end" className={styles.tick}>
                {formatTick(t)}
              </text>
            </g>
          ))}
          {xTicks.map((i, k) => (
            <text
              key={k}
              x={x(i)}
              y={H - 6}
              textAnchor={k === 0 ? "start" : k === xCount - 1 ? "end" : "middle"}
              className={styles.tick}
            >
              {tickLabels[i]}
            </text>
          ))}
          {[...lines]
            .sort((a, b) => Number(a.main ?? false) - Number(b.main ?? false))
            .map((l) => (
              <path
                key={l.key}
                d={path(l.values)}
                fill="none"
                stroke={l.color}
                strokeWidth={l.main ? 3 : 2}
                strokeLinejoin="round"
                strokeDasharray={l.dashed ? "5 5" : undefined}
              />
            ))}
          {lines.map((l, k) => {
            const value = l.values[n - 1] ?? 0;
            return (
              <g key={l.key}>
                <line
                  x1={W - M.right + 2}
                  x2={W - M.right + 10}
                  y1={y(value)}
                  y2={ends[k]}
                  stroke={l.color}
                  strokeWidth={2}
                />
                <text
                  x={W - M.right + 14}
                  y={ends[k]! + 4}
                  className={l.main ? styles.endMain : styles.end}
                >
                  {l.label}
                  {narrow ? "" : ` ${format(value)}`}
                </text>
              </g>
            );
          })}
          {hover !== null && (
            <g pointerEvents="none">
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={M.top}
                y2={H - M.bottom}
                className={styles.cross}
              />
              {lines.map((l) => (
                <circle
                  key={l.key}
                  cx={x(hover)}
                  cy={y(l.values[hover] ?? 0)}
                  r={4.5}
                  fill={l.color}
                  className={styles.dot}
                />
              ))}
            </g>
          )}
          <rect
            x={M.left}
            y={M.top}
            width={pw}
            height={ph}
            fill="transparent"
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const i = Math.round(((e.clientX - r.left) / r.width) * (n - 1));
              setHover(Math.min(n - 1, Math.max(0, i)));
            }}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
        {hover !== null && (
          <div
            className={styles.tip}
            style={
              x(hover) > W * 0.5 ? { right: W - x(hover) + 14 } : { left: x(hover) + 14 }
            }
            aria-hidden="true"
          >
            <p>{pointLabels[hover]}</p>
            {lines.map((l) => (
              <p key={l.key}>
                <i style={{ background: l.color }} />
                <span>{l.label}</span>
                <strong>{format(l.values[hover] ?? 0)}</strong>
              </p>
            ))}
          </div>
        )}
      </div>
      <div className={shared.srOnly}>
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              {lines.map((l) => (
                <th key={l.key} scope="col">
                  {l.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pointLabels.map((p, i) =>
              i % sampleStep === 0 || i === n - 1 ? (
                <tr key={i}>
                  <th scope="row">{p}</th>
                  {lines.map((l) => (
                    <td key={l.key}>{format(l.values[i] ?? 0)}</td>
                  ))}
                </tr>
              ) : null,
            )}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
