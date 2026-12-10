import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeCustody, decodePool } from "../../src/lib/jupiter/layout";
import {
  ASSET_META,
  KNOWN_CUSTODY_LABELS,
} from "../../src/lib/jupiter/constants";
import {
  poolAumUsd,
  theoreticallyOwned,
  totalLocked,
} from "../../src/lib/jupiter/aum";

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

interface JupiterJlpInfoCustody {
  pubkey: string;
  symbol: string;
  mint: string;
  aumUsd: string;
  owned: string;
  locked: string;
  guaranteedUsd: string;
  globalShortSizes: string;
  globalShortAveragePrice: string;
  totalStakedAmountLamports: string;
}

interface JupiterJlpInfo {
  aumUsd: string;
  jlpTotalSupply: string;
  jlpAprBps: string;
  jlpAprPct: string;
  jlpApyPct: string;
  custodies: JupiterJlpInfoCustody[];
}

const fixturePath = path.resolve(
  process.cwd(),
  "fixtures/mainnet/snapshot.json",
);
const jlpInfoPath = path.resolve(
  process.cwd(),
  "fixtures/mainnet/jupiter-jlp-info.json",
);
const exists = existsSync(fixturePath);
const jlpInfoExists = existsSync(jlpInfoPath);

function decodeBase64(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, "base64"));
}

function relativeDiffPct(actual: bigint, expected: bigint): number {
  if (expected === 0n) {
    return actual === 0n ? 0 : Infinity;
  }
  const diff = actual >= expected ? actual - expected : expected - actual;
  return (Number(diff) / Number(expected)) * 100;
}

describe.skipIf(!exists)("mainnet snapshot fixture", () => {
  it("decodes Pool and Custodies and matches snapshot invariants", () => {
    const raw = readFileSync(fixturePath, "utf-8");
    const snapshot = JSON.parse(raw) as MainnetSnapshot;

    const pool = decodePool(decodeBase64(snapshot.pool.dataBase64));
    expect(pool.__bytesRead).toBeLessThanOrEqual(pool.__bytesTotal);
    expect(pool.aumUsd).toBeGreaterThan(0n);

    const snapshotCustodyPubkeys = snapshot.custodies.map((c) => c.pubkey);
    expect(pool.custodies).toEqual(snapshotCustodyPubkeys);

    for (const snapCustody of snapshot.custodies) {
      const custodyBytes = decodeBase64(snapCustody.dataBase64);
      const custody = decodeCustody(custodyBytes);

      expect(custody.__bytesRead).toBe(1068);
      expect(custody.__bytesRead).toBeLessThanOrEqual(custody.__bytesTotal);
      expect(custody.mint).toBe(snapCustody.mint);
      expect(custody.decimals).toBe(snapCustody.decimals);
      expect(custody.isStable).toBe(snapCustody.isStable);
      expect(ASSET_META[custody.mint]).toBeDefined();

      const vault =
        snapshot.vaults.find((v) => v.pubkey === custody.tokenAccount) ??
        snapshot.vaults.find((v) => v.mint === custody.mint);
      expect(vault).toBeDefined();
      expect(custody.tokenAccount).toBe(vault!.pubkey);

      const vaultAmount = BigInt(vault!.amount);
      const owned = custody.assets.owned;
      const diff =
        owned >= vaultAmount ? owned - vaultAmount : vaultAmount - owned;
      const signedDiff = owned - vaultAmount;
      const diffPct =
        vaultAmount > 0n ? (Number(diff) / Number(vaultAmount)) * 100 : 0;

      const label =
        KNOWN_CUSTODY_LABELS[snapCustody.pubkey] ?? snapCustody.pubkey;

      console.log(
        `[fixture] ${label}: owned=${owned} vault=${vaultAmount} diff=${signedDiff} (${diffPct.toFixed(4)}%) stakedAmount=${custody.stakedAmount} bytes=${custody.__bytesRead}/${custody.__bytesTotal}`,
      );

      // Deprecated custodies (e.g. USDT with targetRatioBps === 0 and all permissions off)
      // may retain residual unclaimed balance in the vault while owned is wound down to dust.
      if (custody.targetRatioBps === 0n) {
        expect(custody.permissions.allowSwap).toBe(false);
        expect(custody.permissions.allowAddLiquidity).toBe(false);
        continue;
      }

      const effectiveVault = vaultAmount + custody.stakedAmount;
      const effectiveDiff =
        owned >= effectiveVault
          ? owned - effectiveVault
          : effectiveVault - owned;

      if (effectiveVault === 0n) {
        expect(owned).toBe(0n);
      } else {
        // Assert |owned - effectiveVault| / effectiveVault <= 5%
        expect(effectiveDiff * 100n).toBeLessThanOrEqual(effectiveVault * 5n);
      }
    }
  });

  it.skipIf(!jlpInfoExists)(
    "matches SOL stakedAmount to jupiter-jlp-info and vault + stakedAmount within 0.001% of owned",
    () => {
      const snapshot = JSON.parse(
        readFileSync(fixturePath, "utf-8"),
      ) as MainnetSnapshot;
      const jlpInfo = JSON.parse(
        readFileSync(jlpInfoPath, "utf-8"),
      ) as JupiterJlpInfo;

      const solPubkey = "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz";
      const snapSol = snapshot.custodies.find((c) => c.pubkey === solPubkey);
      expect(snapSol).toBeDefined();

      const custody = decodeCustody(decodeBase64(snapSol!.dataBase64));
      const infoSol = jlpInfo.custodies.find((c) => c.pubkey === solPubkey);
      expect(infoSol).toBeDefined();

      expect(custody.stakedAmount).toBe(3541347598389465n);
      expect(custody.stakedAmount).toBe(
        BigInt(infoSol!.totalStakedAmountLamports),
      );

      const vault = snapshot.vaults.find(
        (v) => v.pubkey === custody.tokenAccount,
      );
      expect(vault).toBeDefined();

      const vaultPlusStaked = BigInt(vault!.amount) + custody.stakedAmount;
      const pctDiff = relativeDiffPct(vaultPlusStaked, custody.assets.owned);
      expect(pctDiff).toBeLessThanOrEqual(0.001);
    },
  );

  it.skipIf(!jlpInfoExists)(
    "cross-checks decoded custodies and recomputed Pool AUM against jupiter-jlp-info",
    () => {
      const snapshot = JSON.parse(
        readFileSync(fixturePath, "utf-8"),
      ) as MainnetSnapshot;
      const jlpInfo = JSON.parse(
        readFileSync(jlpInfoPath, "utf-8"),
      ) as JupiterJlpInfo;

      const pool = decodePool(decodeBase64(snapshot.pool.dataBase64));
      const decodedCustodies = snapshot.custodies.map((snapCustody) => ({
        pubkey: snapCustody.pubkey,
        custody: decodeCustody(decodeBase64(snapCustody.dataBase64)),
      }));

      for (const { pubkey, custody } of decodedCustodies) {
        const info = jlpInfo.custodies.find((c) => c.pubkey === pubkey);
        expect(info).toBeDefined();

        const infoOwned = BigInt(info!.owned);
        const infoLocked = BigInt(info!.locked);
        const infoGuaranteed = BigInt(info!.guaranteedUsd);
        const infoShorts = BigInt(info!.globalShortSizes);

        const label = KNOWN_CUSTODY_LABELS[pubkey] ?? pubkey;
        if (label === "USDT") {
          expect(custody.assets.owned).toBeLessThanOrEqual(1n);
          expect(infoOwned).toBeLessThanOrEqual(1n);
          continue;
        }

        // Jupiter's jlp-info API reports theoreticallyOwned (assets.owned + pure debt) as `owned`
        // and totalLocked (assets.locked + pure debt) as `locked`.
        const ownedPlusDebt = theoreticallyOwned(custody);
        const lockedPlusDebt = totalLocked(custody);

        expect(relativeDiffPct(ownedPlusDebt, infoOwned)).toBeLessThanOrEqual(
          0.01,
        );
        expect(relativeDiffPct(lockedPlusDebt, infoLocked)).toBeLessThanOrEqual(
          0.5,
        );
        expect(
          relativeDiffPct(custody.assets.guaranteedUsd, infoGuaranteed),
        ).toBeLessThanOrEqual(0.5);
        expect(
          relativeDiffPct(custody.assets.globalShortSizes, infoShorts),
        ).toBeLessThanOrEqual(0.5);
      }

      // Recompute Pool AUM with reference prices {SOL 60.71, ETH 1483.3, BTC 48501, stables 1}
      const pricesUsd6: Record<string, bigint> = {
        So11111111111111111111111111111111111111112: 60_710_000n,
        "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": 1_483_300_000n,
        "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": 48_501_000_000n,
        EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 1_000_000n,
        Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 1_000_000n,
        JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD: 1_000_000n,
      };
      const recomputedAum = poolAumUsd(
        decodedCustodies.map((c) => c.custody),
        pricesUsd6,
      );
      expect(relativeDiffPct(recomputedAum, pool.aumUsd)).toBeLessThanOrEqual(
        0.5,
      );
    },
  );
});
