import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import type { ReactNode } from "react";
import { SolanaProviders } from "../lib/solana-client";
import "./tokens.css";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});

/** The mark is the hedge book in small: what you hold left of the spine, the short right of it. */
const ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#1233b4"/><path fill="#ff9433" d="M4 7h10v5H4zM8 13.5h6v5H8zM10 20h4v5h-4z"/><path fill="#fff" d="M18 7h10v5H18zM18 13.5h6v5h-6zM18 20h4v5h-4z"/></svg>',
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
    <html lang="en" className={archivo.variable}>
      <body>
        <SolanaProviders>{children}</SolanaProviders>
      </body>
    </html>
  );
}
