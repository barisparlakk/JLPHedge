# Fixtures

Real responses captured on 10 Dec 2026 (~07:53–08:10 UTC, mainnet slot 479722574) through a server-side probe. They are used by
unit tests and by `FIXTURE_MODE=1` for offline development. Nothing here is synthetic. (The only made-up value in snapshot mode is the
example wallet balance in `src/lib/server/solana.ts`, which the page labels as an example.)

| File | Source |
|---|---|
| `mainnet/snapshot.json` | Solana mainnet RPC: Jupiter Perps Pool `5BUwFW4…`, its custody accounts, custody SPL vaults, JLP mint supply |
| `mainnet/jupiter-jlp-info.json` | `https://perps-api.jup.ag/v1/jlp-info` (independent cross-check) |
| `coingecko/*.json` | CoinGecko API (Analyst): `/derivatives` (all pages), `/derivatives/underlyings`, `/coins/{id}/market_chart/range` (JLP, SOL, ETH, BTC from 2024-01-01), `/simple/price`, onchain JLP token price, JLP pools, JLP top holders, JLP/SOL Orca pool OHLCV (hour, day) |
| `external/defillama-*.json` | DeFiLlama Jupiter Perps daily fees, revenue and supply-side (LP) revenue |
| `external/hyperliquid-funding-daily.json` | Hyperliquid `POST https://api.hyperliquid.xyz/info` (`{"type":"fundingHistory","coin","startTime","endTime"}`), captured 11 Dec 2026: hourly funding rates for SOL, ETH and BTC summed per complete 24-hour UTC day (2025-04-09 to 2026-12-09; positive = longs pay shorts) |
| `external/okx-funding-btc.json` | OKX public funding rate, used to verify CoinGecko's `funding_rate` unit (percent per interval) |

Data provided by CoinGecko (https://www.coingecko.com/en/api).
