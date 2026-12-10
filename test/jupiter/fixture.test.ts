import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeCustody, decodePool } from "../../src/lib/jupiter/layout";
import { KNOWN_CUSTODY_LABELS } from "../../src/lib/jupiter/constants";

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

const fixturePath = path.resolve(
  process.cwd(),
  "fixtures/mainnet/snapshot.json",
);
const exists = existsSync(fixturePath);

function decodeBase64(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, "base64"));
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

      expect(custody.__bytesRead).toBeLessThanOrEqual(custody.__bytesTotal);
      expect(custody.mint).toBe(snapCustody.mint);
      expect(custody.decimals).toBe(snapCustody.decimals);
      expect(custody.isStable).toBe(snapCustody.isStable);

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

      // Jupiter Perps added native SOL staking after the reference IDL's last field (offset 1060):
      // the trailing u64 at offset 1060 holds staked SOL lamports held outside the WSOL SPL vault.
      const stakedOutsideVault =
        custodyBytes.byteLength >= custody.__bytesRead + 8
          ? new DataView(
              custodyBytes.buffer,
              custodyBytes.byteOffset,
              custodyBytes.byteLength,
            ).getBigUint64(custody.__bytesRead, true)
          : 0n;

      console.log(
        `[fixture] ${label}: owned=${owned} vault=${vaultAmount} diff=${signedDiff} (${diffPct.toFixed(4)}%) stakedTail=${stakedOutsideVault} bytes=${custody.__bytesRead}/${custody.__bytesTotal}`,
      );

      // Deprecated custodies (e.g. USDT with targetRatioBps === 0 and all permissions off)
      // may retain residual unclaimed balance in the vault while owned is wound down to dust.
      if (custody.targetRatioBps === 0n) {
        expect(custody.permissions.allowSwap).toBe(false);
        expect(custody.permissions.allowAddLiquidity).toBe(false);
        continue;
      }

      const effectiveVault = vaultAmount + stakedOutsideVault;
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
});
