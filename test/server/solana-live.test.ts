import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { clearHttpCache } from "../../src/lib/server/http";
import {
  clearSolanaSnapshotCache,
  getJlpBalance,
  getJlpSnapshotRaw,
  type MainnetSnapshot,
} from "../../src/lib/server/solana";

const fixtureSnapshot = JSON.parse(
  readFileSync(
    path.resolve(process.cwd(), "fixtures/mainnet/snapshot.json"),
    "utf8",
  ),
) as MainnetSnapshot;

describe("solana live snapshot & balance parser (stubbed fetch)", () => {
  const prevFixtureMode = process.env.FIXTURE_MODE;

  beforeEach(() => {
    process.env.FIXTURE_MODE = "0";
    clearHttpCache();
    clearSolanaSnapshotCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (prevFixtureMode === undefined) {
      delete process.env.FIXTURE_MODE;
    } else {
      process.env.FIXTURE_MODE = prevFixtureMode;
    }
  });

  it("reconstructs exact snapshot.json shape from Solana RPC responses", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const req = JSON.parse(String(init?.body)) as {
        id: number;
        method: string;
        params: unknown[];
      };

      if (req.method === "getAccountInfo") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: {
              context: { slot: fixtureSnapshot.slot },
              value: {
                data: [fixtureSnapshot.pool.dataBase64, "base64"],
                owner: fixtureSnapshot.pool.owner,
                lamports: 0,
                executable: false,
                rentEpoch: 0,
              },
            },
          }),
          { status: 200 },
        );
      }

      if (req.method === "getMultipleAccounts") {
        const encoding = (req.params[1] as { encoding?: string })?.encoding;
        if (encoding === "base64") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: req.id,
              result: {
                context: { slot: fixtureSnapshot.slot },
                value: fixtureSnapshot.custodies.map((c) => ({
                  data: [c.dataBase64, "base64"],
                  owner: c.owner,
                  lamports: 0,
                  executable: false,
                  rentEpoch: 0,
                })),
              },
            }),
            { status: 200 },
          );
        }

        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: {
              context: { slot: fixtureSnapshot.slot },
              value: fixtureSnapshot.vaults.map((v) => ({
                data: {
                  program: "spl-token",
                  parsed: {
                    type: "account",
                    info: {
                      mint: v.mint,
                      owner: v.owner,
                      tokenAmount: {
                        amount: v.amount,
                        decimals: v.decimals,
                        uiAmount: Number(v.amount) / 10 ** v.decimals,
                        uiAmountString: String(Number(v.amount) / 10 ** v.decimals),
                      },
                    },
                  },
                },
                owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
              })),
            },
          }),
          { status: 200 },
        );
      }

      if (req.method === "getTokenSupply") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: {
              context: { slot: fixtureSnapshot.slot },
              value: {
                amount: fixtureSnapshot.jlpSupply.amount,
                decimals: fixtureSnapshot.jlpSupply.decimals,
              },
            },
          }),
          { status: 200 },
        );
      }

      throw new Error(`Unexpected RPC method: ${req.method}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const parsed = await getJlpSnapshotRaw();
    expect(parsed.slot).toBe(fixtureSnapshot.slot);
    expect(parsed.pool).toEqual(fixtureSnapshot.pool);
    expect(parsed.custodies).toEqual(fixtureSnapshot.custodies);
    expect(parsed.vaults).toEqual(fixtureSnapshot.vaults);
    expect(parsed.jlpSupply).toEqual(fixtureSnapshot.jlpSupply);
  });

  it("sums JLP token accounts in live getJlpBalance", async () => {
    const owner = "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 100 },
            value: [
              {
                pubkey: "ata1",
                account: {
                  owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
                  data: {
                    program: "spl-token",
                    parsed: {
                      type: "account",
                      info: {
                        mint: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4",
                        owner,
                        tokenAmount: {
                          amount: "1500000",
                          decimals: 6,
                          uiAmount: 1.5,
                          uiAmountString: "1.5",
                        },
                      },
                    },
                  },
                },
              },
              {
                pubkey: "ata2",
                account: {
                  owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
                  data: {
                    program: "spl-token",
                    parsed: {
                      type: "account",
                      info: {
                        mint: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4",
                        owner,
                        tokenAmount: {
                          amount: "2500000",
                          decimals: 6,
                          uiAmount: 2.5,
                          uiAmountString: "2.5",
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const balance = await getJlpBalance(owner);
    expect(balance).toEqual({
      owner,
      amountRaw: "4000000",
      decimals: 6,
      uiAmount: 4,
    });
  });
});
