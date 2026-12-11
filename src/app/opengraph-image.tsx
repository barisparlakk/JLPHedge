import { ImageResponse } from "next/og";

export const alt = "JLPHedge: size the short hedge for your JLP";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const ROWS = [
  { label: "SOL", width: 430 },
  { label: "ETH", width: 92 },
  { label: "BTC", width: 126 },
];

/** Share card: the hedge book without live numbers, so it never goes stale. */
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
          padding: "60px 72px 56px",
          background: "#1233b4",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", fontSize: 34, color: "#ccd6ff" }}>JLPHedge</div>
          <div style={{ display: "flex", fontSize: 64, lineHeight: 1.1 }}>
            What to short against your JLP, and where
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", fontSize: 26, color: "#ccd6ff" }}>
            <div style={{ display: "flex", width: 458, justifyContent: "flex-end" }}>
              JLP leaves you long
            </div>
            <div style={{ display: "flex", width: 140 }} />
            <div style={{ display: "flex" }}>You short</div>
          </div>
          {ROWS.map((r) => (
            <div key={r.label} style={{ display: "flex", alignItems: "center", height: 60 }}>
              <div style={{ display: "flex", width: 458, height: 60, justifyContent: "flex-end" }}>
                <div style={{ width: r.width, height: 60, background: "#ff9433" }} />
              </div>
              <div style={{ display: "flex", width: 140, justifyContent: "center", fontSize: 30 }}>
                {r.label}
              </div>
              <div style={{ width: r.width, height: 60, background: "#ffffff" }} />
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
