import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { SolanaProviders } from "../lib/solana-client";
import "./tokens.css";
import "./globals.css";

const grotesk = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-grotesk",
  display: "swap",
});

/** Dark Solana DeFi mark: amber long exposure above, cyan short hedge below, lime axis. */
const ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#0b0f17"/><rect x="5" y="6" width="22" height="7" rx="2" fill="#f59e0b"/><rect x="5" y="15" width="22" height="2" rx="1" fill="#c7f284"/><rect x="5" y="19" width="17" height="7" rx="2" fill="#38bdf8"/></svg>',
  );

const DESCRIPTION =
  "Hedge your JLP: size the SOL, ETH and BTC shorts from Jupiter's live pool, compare funding across venues, and see what's left after costs.";

export const metadata: Metadata = {
  metadataBase: new URL("https://jlphedge.vercel.app"),
  title: "JLPHedge",
  icons: { icon: ICON },
  description: DESCRIPTION,
  openGraph: { title: "JLPHedge", description: DESCRIPTION, url: "/", type: "website" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className={grotesk.variable}>
      <body>
        <SolanaProviders>{children}</SolanaProviders>
      </body>
    </html>
  );
}
