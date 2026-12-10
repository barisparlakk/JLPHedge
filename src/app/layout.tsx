import type { Metadata } from "next";
import { Barlow_Condensed, Instrument_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { SolanaProviders } from "../lib/solana-client";
import "./tokens.css";
import "./globals.css";

const grotesk = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-grotesk",
  display: "swap",
});

/** Numerals only. Barlow Condensed ships a tnum feature, so figures stay in line when they stack. */
const display = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

/** Two bars mirrored around an axis: exposure above, hedge below. */
const ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="#e7ecea"/><rect x="4" y="7" width="24" height="9" fill="#a86a12"/><rect x="4" y="17" width="19" height="9" fill="#2740c8"/></svg>',
  );

export const metadata: Metadata = {
  title: "JLPHedge",
  icons: { icon: ICON },
  description:
    "Hedge your JLP: size the SOL, ETH and BTC shorts from Jupiter's live pool, compare funding across venues, and see what's left after costs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className={`${grotesk.variable} ${display.variable}`}>
      <body>
        <SolanaProviders>{children}</SolanaProviders>
      </body>
    </html>
  );
}
