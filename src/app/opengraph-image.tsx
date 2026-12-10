import { ImageResponse } from "next/og";

export const alt = "JLPHedge: size the short hedge for your JLP";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const LONG = [
  { label: "SOL", flex: 72, color: "#f59e0b" },
  { label: "ETH", flex: 12, color: "#fbbf24" },
  { label: "BTC", flex: 16, color: "#d97706" },
];
const SHORT = [
  { label: "SOL", flex: 72, color: "#38bdf8" },
  { label: "ETH", flex: 12, color: "#7dd3fc" },
  { label: "BTC", flex: 16, color: "#0ea5e9" },
];

function Bar({ parts, verb }: { parts: typeof LONG; verb: string }) {
  return (
    <div style={{ display: "flex", width: "100%", height: 92, gap: 6 }}>
      {parts.map((p) => (
        <div
          key={p.label}
          style={{
            display: "flex",
            flexGrow: p.flex,
            flexBasis: 0,
            alignItems: "center",
            paddingLeft: 20,
            borderRadius: 8,
            background: p.color,
            color: "#0b0f17",
            fontSize: 30,
          }}
        >
          {p.label === "SOL" ? `${verb} SOL` : p.label}
        </div>
      ))}
    </div>
  );
}

/** Share card: the balance chart without live numbers, so it never goes stale. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "#0b0f17",
          color: "#f1f5f9",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", fontSize: 40, color: "#c7f284" }}>JLPHedge</div>
          <div style={{ display: "flex", fontSize: 62, lineHeight: 1.1 }}>
            Size the short hedge for your JLP
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Bar parts={LONG} verb="Long" />
          <div style={{ display: "flex", height: 6, borderRadius: 3, background: "#c7f284" }} />
          <Bar parts={SHORT} verb="Short" />
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#a3b1c6" }}>
          Exposure read from Jupiter Perps onchain. Funding compared across venues.
        </div>
      </div>
    ),
    size,
  );
}
