import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  borrowAprFromCustody,
  custodyAumUsd,
  getDebt,
  jlpNavUsd6,
  netDeltaTokens,
  poolAumUsd,
  utilization,
} from "../src/lib/jupiter/aum";
import {
  KNOWN_CUSTODY_LABELS,
  USD_DECIMALS,
} from "../src/lib/jupiter/constants";
import {
  decodeCustody,
  decodePool,
  type Custody,
} from "../src/lib/jupiter/layout";

interface SnapshotCustody {
  pubkey: string;
  dataBase64: string;
  mint: string;
  decimals: number;
  isStable: boolean;
}

interface SnapshotVault {
  pubkey: string;
  mint: string;
  amount: string | number;
  decimals: number;
}

interface MainnetSnapshot {
  slot: number;
  pool: {
    dataBase64: string;
  };
  custodies: SnapshotCustody[];
  vaults: SnapshotVault[];
  jlpSupply: {
    amount: string | number;
    decimals: number;
  };
}

function formatFixed(value: bigint, decimals: number, displayDecimals = 4): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  const frac = abs % scale;
  const fracStr = frac
    .toString()
    .padStart(decimals, "0")
    .slice(0, Math.min(decimals, displayDecimals));
  const sign = negative ? "-" : "";
  return displayDecimals > 0 ? `${sign}${whole}.${fracStr}` : `${sign}${whole}`;
}

function parsePricesArg(arg: string): Record<string, bigint> {
  const trimmed = arg.trim();
  const jsonText =
    trimmed.startsWith("{") || !existsSync(trimmed)
      ? trimmed
      : readFileSync(trimmed, "utf-8");
  const parsed = JSON.parse(jsonText) as Record<string, number>;
  const out: Record<string, bigint> = {};
  for (const [mint, usd] of Object.entries(parsed)) {
    if (typeof usd !== "number" || !Number.isFinite(usd)) {
      throw new Error(`Invalid price for mint ${mint}: ${String(usd)}`);
    }
    out[mint] = BigInt(Math.round(usd * 10 ** USD_DECIMALS));
  }
  return out;
}

function main(): void {
  const snapshotArg = process.argv[2] ?? "fixtures/mainnet/snapshot.json";
  const pricesArg = process.argv[3];
  const snapshotPath = path.resolve(process.cwd(), snapshotArg);

  const snapshot = JSON.parse(
    readFileSync(snapshotPath, "utf-8"),
  ) as MainnetSnapshot;

  const poolBytes = new Uint8Array(
    Buffer.from(snapshot.pool.dataBase64, "base64"),
  );
  const pool = decodePool(poolBytes);

  console.log(`=== Jupiter Perps Pool Snapshot (slot ${snapshot.slot}) ===`);
  console.log(`Pool name       : ${pool.name}`);
  console.log(
    `Pool aumUsd     : $${formatFixed(pool.aumUsd, USD_DECIMALS, 2)} (raw ${pool.aumUsd})`,
  );
  console.log(`aumUsdUpdatedAt : ${pool.aumUsdUpdatedAt}`);
  console.log(`Layout bytes    : ${pool.__bytesRead}/${pool.__bytesTotal}`);
  console.log(`Custodies count : ${pool.custodies.length}`);
  console.log("");

  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const decodedCustodies: Array<{ pubkey: string; custody: Custody }> = [];

  for (const snapCustody of snapshot.custodies) {
    const bytes = new Uint8Array(
      Buffer.from(snapCustody.dataBase64, "base64"),
    );
    const custody = decodeCustody(bytes);
    decodedCustodies.push({ pubkey: snapCustody.pubkey, custody });

    const label = KNOWN_CUSTODY_LABELS[snapCustody.pubkey] ?? snapCustody.pubkey;
    const vault =
      snapshot.vaults.find((v) => v.pubkey === custody.tokenAccount) ??
      snapshot.vaults.find((v) => v.mint === custody.mint);
    const vaultAmount = vault ? BigInt(vault.amount) : null;
    const diff = vaultAmount !== null ? custody.assets.owned - vaultAmount : null;
    const diffPct =
      vaultAmount !== null && vaultAmount > 0n && diff !== null
        ? (Number(diff) / Number(vaultAmount)) * 100
        : 0;

    const pureDebt = getDebt(custody);
    const util = utilization(custody);
    const apr = borrowAprFromCustody(custody, nowSec);
    const delta = netDeltaTokens(custody);

    console.log(
      `--- ${label} (${snapCustody.pubkey}) [mint=${custody.mint}, decimals=${custody.decimals}, stable=${custody.isStable}, bytes=${custody.__bytesRead}/${custody.__bytesTotal}] ---`,
    );
    console.log(
      `  owned                    : ${formatFixed(custody.assets.owned, custody.decimals)} (raw ${custody.assets.owned})`,
    );
    console.log(
      `  locked                   : ${formatFixed(custody.assets.locked, custody.decimals)} (raw ${custody.assets.locked})`,
    );
    console.log(
      `  guaranteedUsd            : $${formatFixed(custody.assets.guaranteedUsd, USD_DECIMALS, 2)}`,
    );
    console.log(
      `  globalShortSizes         : $${formatFixed(custody.assets.globalShortSizes, USD_DECIMALS, 2)}`,
    );
    console.log(
      `  globalShortAveragePrices : $${formatFixed(custody.assets.globalShortAveragePrices, USD_DECIMALS, 4)}`,
    );
    console.log(
      `  feesReserves             : ${formatFixed(custody.assets.feesReserves, custody.decimals)} (raw ${custody.assets.feesReserves})`,
    );
    console.log(
      `  debt (raw / pure tokens) : ${custody.debt} / ${formatFixed(pureDebt, custody.decimals)}`,
    );
    if (vaultAmount !== null && diff !== null) {
      console.log(
        `  vault / owned-vault diff : ${formatFixed(vaultAmount, custody.decimals)} / ${formatFixed(diff, custody.decimals)} (${diffPct.toFixed(4)}%)`,
      );
    } else {
      console.log(`  vault                    : not found in snapshot`);
    }
    console.log(`  utilization              : ${(util * 100).toFixed(2)}%`);
    console.log(`  borrow APR               : ${apr.toFixed(2)}%`);
    console.log(
      `  net delta tokens         : ${formatFixed(delta.tokens, delta.decimals)} (raw ${delta.tokens})`,
    );
  }

  if (pricesArg) {
    const prices = parsePricesArg(pricesArg);
    const custodies = decodedCustodies.map((c) => c.custody);
    const recomputed = poolAumUsd(custodies, prices);
    const absDiff = recomputed - pool.aumUsd;
    const pctDiff =
      pool.aumUsd > 0n ? (Number(absDiff) / Number(pool.aumUsd)) * 100 : 0;

    const supplyRaw = BigInt(snapshot.jlpSupply.amount);
    const navUsd6 = jlpNavUsd6(recomputed, supplyRaw, snapshot.jlpSupply.decimals);

    console.log("");
    console.log("=== Recomputed AUM & JLP NAV ===");
    console.log(
      `Recomputed AUM : $${formatFixed(recomputed, USD_DECIMALS, 2)} (raw ${recomputed})`,
    );
    console.log(
      `On-chain AUM   : $${formatFixed(pool.aumUsd, USD_DECIMALS, 2)} (raw ${pool.aumUsd})`,
    );
    console.log(
      `Difference     : $${formatFixed(absDiff, USD_DECIMALS, 2)} (${pctDiff >= 0 ? "+" : ""}${pctDiff.toFixed(4)}%)`,
    );
    console.log(
      `JLP NAV        : $${formatFixed(navUsd6, USD_DECIMALS, 6)} (supply=${formatFixed(supplyRaw, snapshot.jlpSupply.decimals, 2)})`,
    );
    console.log("Per-asset weights:");
    for (const { pubkey, custody } of decodedCustodies) {
      const label = KNOWN_CUSTODY_LABELS[pubkey] ?? pubkey;
      const price = prices[custody.mint];
      if (price === undefined) continue;
      const assetAum = custodyAumUsd(custody, price);
      const weight =
        recomputed > 0n ? (Number(assetAum) / Number(recomputed)) * 100 : 0;
      console.log(
        `  ${label.padEnd(6)} : $${formatFixed(assetAum, USD_DECIMALS, 2).padStart(16)} (${weight.toFixed(2)}%)`,
      );
    }
  }
}

main();
