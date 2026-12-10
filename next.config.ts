import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: {
    "/api/market/funding-history": [
      "./fixtures/external/hyperliquid-funding-daily.json",
    ],
  },
};

export default nextConfig;
