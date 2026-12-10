const SAMPLE_WALLET = "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq";

const API_LINKS = [
  { href: "/api/health", label: "GET /api/health" },
  { href: "/api/pool", label: "GET /api/pool" },
  { href: "/api/market/derivatives", label: "GET /api/market/derivatives" },
  {
    href: "/api/market/history?days=365",
    label: "GET /api/market/history?days=365",
  },
  { href: "/api/market/jlp", label: "GET /api/market/jlp" },
  {
    href: `/api/wallet/${SAMPLE_WALLET}/jlp`,
    label: "GET /api/wallet/[address]/jlp",
  },
] as const;

export default function HomePage() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
      <h1>JLPHedge</h1>
      <p>
        Server-side data API and hedge-sizing shell for the Jupiter Perps JLP
        token. All upstream Solana RPC, CoinGecko, Jupiter, and DeFiLlama
        requests are served through this origin.
      </p>
      <ul>
        {API_LINKS.map((link) => (
          <li key={link.href}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
        <li>POST /api/rpc/mainnet</li>
        <li>POST /api/rpc/devnet</li>
      </ul>
    </main>
  );
}
