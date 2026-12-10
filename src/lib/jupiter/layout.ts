import { BorshReader } from "./borsh";

// Anchor 8-byte account discriminators: sha256("account:<Name>")[0..8]
export const POOL_DISCRIMINATOR = new Uint8Array([
  241, 154, 109, 4, 17, 177, 109, 188,
]);

export const CUSTODY_DISCRIMINATOR = new Uint8Array([
  1, 184, 48, 81, 93, 131, 63, 145,
]);

export interface Limit {
  maxAumUsd: bigint;
  tokenWeightageBufferBps: bigint;
  buffer: bigint;
}

export interface Fees {
  swapMultiplier: bigint;
  stableSwapMultiplier: bigint;
  addRemoveLiquidityBps: bigint;
  swapBps: bigint;
  taxBps: bigint;
  stableSwapBps: bigint;
  stableSwapTaxBps: bigint;
  liquidationRewardBps: bigint;
  protocolShareBps: bigint;
}

export interface PoolApr {
  lastUpdated: bigint;
  feeAprBps: bigint;
  realizedFeeUsd: bigint;
}

export interface Secp256k1Pubkey {
  prefix: number;
  key: Uint8Array;
}

export interface Pool {
  name: string;
  custodies: string[];
  aumUsd: bigint;
  limit: Limit;
  fees: Fees;
  poolApr: PoolApr;
  maxRequestExecutionSec: bigint;
  bump: number;
  lpTokenBump: number;
  inceptionTime: bigint;
  parameterUpdateOracle: Secp256k1Pubkey;
  aumUsdUpdatedAt: bigint;
  __bytesRead: number;
  __bytesTotal: number;
}

export type OracleType = "None" | "Test" | "Pyth";

export interface OracleParams {
  oracleAccount: string;
  oracleType: OracleType;
  buffer: bigint;
  maxPriceAgeSec: number;
}

export interface PricingParams {
  tradeImpactFeeScalar: bigint;
  buffer: bigint;
  swapSpread: bigint;
  maxLeverage: bigint;
  maxGlobalLongSizes: bigint;
  maxGlobalShortSizes: bigint;
}

export interface Permissions {
  allowSwap: boolean;
  allowAddLiquidity: boolean;
  allowRemoveLiquidity: boolean;
  allowIncreasePosition: boolean;
  allowDecreasePosition: boolean;
  allowCollateralWithdrawal: boolean;
  allowLiquidatePosition: boolean;
}

export interface Assets {
  feesReserves: bigint;
  owned: bigint;
  locked: bigint;
  guaranteedUsd: bigint;
  globalShortSizes: bigint;
  globalShortAveragePrices: bigint;
}

export interface FundingRateState {
  cumulativeInterestRate: bigint;
  lastUpdate: bigint;
  hourlyFundingDbps: bigint;
}

export interface JumpRateState {
  minRateBps: bigint;
  maxRateBps: bigint;
  targetRateBps: bigint;
  targetUtilizationRate: bigint;
}

export interface PriceImpactBuffer {
  openInterest: bigint[];
  lastUpdated: bigint;
  feeFactor: bigint;
  exponent: number;
  deltaImbalanceThresholdDecimal: bigint;
  maxFeeBps: bigint;
}

export interface BorrowLendParams {
  borrowsLimitInBps: bigint;
  maintainanceMarginBps: bigint;
  protocolFeeBps: bigint;
  liquidationMargin: bigint;
  liquidationFeeBps: bigint;
}

export interface Custody {
  pool: string;
  mint: string;
  tokenAccount: string;
  decimals: number;
  isStable: boolean;
  oracle: OracleParams;
  pricing: PricingParams;
  permissions: Permissions;
  targetRatioBps: bigint;
  assets: Assets;
  fundingRateState: FundingRateState;
  bump: number;
  tokenAccountBump: number;
  increasePositionBps: bigint;
  decreasePositionBps: bigint;
  maxPositionSizeUsd: bigint;
  dovesOracle: string;
  jumpRateState: JumpRateState;
  dovesAgOracle: string;
  priceImpactBuffer: PriceImpactBuffer;
  borrowLendParameters: BorrowLendParams;
  borrowsFundingRateState: FundingRateState;
  debt: bigint;
  borrowLendInterestsAccured: bigint;
  borrowLimitInTokenAmount: bigint;
  minInterestFeeBps: bigint;
  minInterestFeeGracePeriodSeconds: bigint;
  /** Staked native SOL lamports held outside the SPL vault (mainnet tail u64 at offset 1060; 0n if buffer < 1068 bytes). */
  stakedAmount: bigint;
  __bytesRead: number;
  __bytesTotal: number;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function assertDiscriminator(
  actual: Uint8Array,
  expected: Uint8Array,
  accountName: string,
): void {
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) {
      throw new Error(
        `Invalid ${accountName} discriminator: expected ${toHex(expected)}, got ${toHex(actual)}`,
      );
    }
  }
}

function readLimit(r: BorshReader): Limit {
  return {
    maxAumUsd: r.u128("pool.limit.maxAumUsd"),
    tokenWeightageBufferBps: r.u128("pool.limit.tokenWeightageBufferBps"),
    buffer: r.u64("pool.limit.buffer"),
  };
}

function readFees(r: BorshReader): Fees {
  return {
    swapMultiplier: r.u64("pool.fees.swapMultiplier"),
    stableSwapMultiplier: r.u64("pool.fees.stableSwapMultiplier"),
    addRemoveLiquidityBps: r.u64("pool.fees.addRemoveLiquidityBps"),
    swapBps: r.u64("pool.fees.swapBps"),
    taxBps: r.u64("pool.fees.taxBps"),
    stableSwapBps: r.u64("pool.fees.stableSwapBps"),
    stableSwapTaxBps: r.u64("pool.fees.stableSwapTaxBps"),
    liquidationRewardBps: r.u64("pool.fees.liquidationRewardBps"),
    protocolShareBps: r.u64("pool.fees.protocolShareBps"),
  };
}

function readPoolApr(r: BorshReader): PoolApr {
  return {
    lastUpdated: r.i64("pool.poolApr.lastUpdated"),
    feeAprBps: r.u64("pool.poolApr.feeAprBps"),
    realizedFeeUsd: r.u64("pool.poolApr.realizedFeeUsd"),
  };
}

function readSecp256k1Pubkey(r: BorshReader): Secp256k1Pubkey {
  return {
    prefix: r.u8("pool.parameterUpdateOracle.prefix"),
    key: r.fixedBytes(32, "pool.parameterUpdateOracle.key"),
  };
}

function readOracleType(r: BorshReader): OracleType {
  const tag = r.u8("custody.oracle.oracleType");
  switch (tag) {
    case 0:
      return "None";
    case 1:
      return "Test";
    case 2:
      return "Pyth";
    default:
      throw new Error(`Invalid OracleType enum tag: ${tag}`);
  }
}

function readOracleParams(r: BorshReader): OracleParams {
  return {
    oracleAccount: r.pubkey("custody.oracle.oracleAccount"),
    oracleType: readOracleType(r),
    buffer: r.u64("custody.oracle.buffer"),
    maxPriceAgeSec: r.u32("custody.oracle.maxPriceAgeSec"),
  };
}

function readPricingParams(r: BorshReader): PricingParams {
  return {
    tradeImpactFeeScalar: r.u64("custody.pricing.tradeImpactFeeScalar"),
    buffer: r.u64("custody.pricing.buffer"),
    swapSpread: r.u64("custody.pricing.swapSpread"),
    maxLeverage: r.u64("custody.pricing.maxLeverage"),
    maxGlobalLongSizes: r.u64("custody.pricing.maxGlobalLongSizes"),
    maxGlobalShortSizes: r.u64("custody.pricing.maxGlobalShortSizes"),
  };
}

function readPermissions(r: BorshReader): Permissions {
  return {
    allowSwap: r.bool("custody.permissions.allowSwap"),
    allowAddLiquidity: r.bool("custody.permissions.allowAddLiquidity"),
    allowRemoveLiquidity: r.bool("custody.permissions.allowRemoveLiquidity"),
    allowIncreasePosition: r.bool("custody.permissions.allowIncreasePosition"),
    allowDecreasePosition: r.bool("custody.permissions.allowDecreasePosition"),
    allowCollateralWithdrawal: r.bool(
      "custody.permissions.allowCollateralWithdrawal",
    ),
    allowLiquidatePosition: r.bool(
      "custody.permissions.allowLiquidatePosition",
    ),
  };
}

function readAssets(r: BorshReader): Assets {
  return {
    feesReserves: r.u64("custody.assets.feesReserves"),
    owned: r.u64("custody.assets.owned"),
    locked: r.u64("custody.assets.locked"),
    guaranteedUsd: r.u64("custody.assets.guaranteedUsd"),
    globalShortSizes: r.u64("custody.assets.globalShortSizes"),
    globalShortAveragePrices: r.u64("custody.assets.globalShortAveragePrices"),
  };
}

function readFundingRateState(
  r: BorshReader,
  prefix: string,
): FundingRateState {
  return {
    cumulativeInterestRate: r.u128(`${prefix}.cumulativeInterestRate`),
    lastUpdate: r.i64(`${prefix}.lastUpdate`),
    hourlyFundingDbps: r.u64(`${prefix}.hourlyFundingDbps`),
  };
}

function readJumpRateState(r: BorshReader): JumpRateState {
  return {
    minRateBps: r.u64("custody.jumpRateState.minRateBps"),
    maxRateBps: r.u64("custody.jumpRateState.maxRateBps"),
    targetRateBps: r.u64("custody.jumpRateState.targetRateBps"),
    targetUtilizationRate: r.u64("custody.jumpRateState.targetUtilizationRate"),
  };
}

function readPriceImpactBuffer(r: BorshReader): PriceImpactBuffer {
  return {
    openInterest: r.fixedArray(60, (reader, i) =>
      reader.i64(`custody.priceImpactBuffer.openInterest[${i}]`),
    ),
    lastUpdated: r.i64("custody.priceImpactBuffer.lastUpdated"),
    feeFactor: r.u64("custody.priceImpactBuffer.feeFactor"),
    exponent: r.f32("custody.priceImpactBuffer.exponent"),
    deltaImbalanceThresholdDecimal: r.u64(
      "custody.priceImpactBuffer.deltaImbalanceThresholdDecimal",
    ),
    maxFeeBps: r.u64("custody.priceImpactBuffer.maxFeeBps"),
  };
}

function readBorrowLendParams(r: BorshReader): BorrowLendParams {
  return {
    borrowsLimitInBps: r.u64("custody.borrowLendParameters.borrowsLimitInBps"),
    maintainanceMarginBps: r.u64(
      "custody.borrowLendParameters.maintainanceMarginBps",
    ),
    protocolFeeBps: r.u64("custody.borrowLendParameters.protocolFeeBps"),
    liquidationMargin: r.u64("custody.borrowLendParameters.liquidationMargin"),
    liquidationFeeBps: r.u64("custody.borrowLendParameters.liquidationFeeBps"),
  };
}

export function decodePool(data: Uint8Array): Pool {
  const r = new BorshReader(data);
  const disc = r.fixedBytes(8, "pool.discriminator");
  assertDiscriminator(disc, POOL_DISCRIMINATOR, "Pool");

  const name = r.string("pool.name");
  const custodies = r.vec(
    (reader, i) => reader.pubkey(`pool.custodies[${i}]`),
    "pool.custodies",
  );
  const aumUsd = r.u128("pool.aumUsd");
  const limit = readLimit(r);
  const fees = readFees(r);
  const poolApr = readPoolApr(r);
  const maxRequestExecutionSec = r.i64("pool.maxRequestExecutionSec");
  const bump = r.u8("pool.bump");
  const lpTokenBump = r.u8("pool.lpTokenBump");
  const inceptionTime = r.i64("pool.inceptionTime");
  const parameterUpdateOracle = readSecp256k1Pubkey(r);
  const aumUsdUpdatedAt = r.i64("pool.aumUsdUpdatedAt");

  return {
    name,
    custodies,
    aumUsd,
    limit,
    fees,
    poolApr,
    maxRequestExecutionSec,
    bump,
    lpTokenBump,
    inceptionTime,
    parameterUpdateOracle,
    aumUsdUpdatedAt,
    __bytesRead: r.offset,
    __bytesTotal: r.byteLength,
  };
}

export function decodeCustody(data: Uint8Array): Custody {
  const r = new BorshReader(data);
  const disc = r.fixedBytes(8, "custody.discriminator");
  assertDiscriminator(disc, CUSTODY_DISCRIMINATOR, "Custody");

  const pool = r.pubkey("custody.pool");
  const mint = r.pubkey("custody.mint");
  const tokenAccount = r.pubkey("custody.tokenAccount");
  const decimals = r.u8("custody.decimals");
  const isStable = r.bool("custody.isStable");
  const oracle = readOracleParams(r);
  const pricing = readPricingParams(r);
  const permissions = readPermissions(r);
  const targetRatioBps = r.u64("custody.targetRatioBps");
  const assets = readAssets(r);
  const fundingRateState = readFundingRateState(r, "custody.fundingRateState");
  const bump = r.u8("custody.bump");
  const tokenAccountBump = r.u8("custody.tokenAccountBump");
  const increasePositionBps = r.u64("custody.increasePositionBps");
  const decreasePositionBps = r.u64("custody.decreasePositionBps");
  const maxPositionSizeUsd = r.u64("custody.maxPositionSizeUsd");
  const dovesOracle = r.pubkey("custody.dovesOracle");
  const jumpRateState = readJumpRateState(r);
  const dovesAgOracle = r.pubkey("custody.dovesAgOracle");
  const priceImpactBuffer = readPriceImpactBuffer(r);
  const borrowLendParameters = readBorrowLendParams(r);
  const borrowsFundingRateState = readFundingRateState(
    r,
    "custody.borrowsFundingRateState",
  );
  const debt = r.u128("custody.debt");
  const borrowLendInterestsAccured = r.u128(
    "custody.borrowLendInterestsAccured",
  );
  const borrowLimitInTokenAmount = r.u64("custody.borrowLimitInTokenAmount");
  const minInterestFeeBps = r.u64("custody.minInterestFeeBps");
  const minInterestFeeGracePeriodSeconds = r.u64(
    "custody.minInterestFeeGracePeriodSeconds",
  );
  // Mainnet Custody accounts carry an extra u64 at byte offset 1060 for natively staked SOL
  // held outside the WSOL SPL vault. Older/shorter buffers (< 1068 bytes) default to 0n.
  const stakedAmount =
    r.byteLength >= r.offset + 8 ? r.u64("custody.stakedAmount") : 0n;

  return {
    pool,
    mint,
    tokenAccount,
    decimals,
    isStable,
    oracle,
    pricing,
    permissions,
    targetRatioBps,
    assets,
    fundingRateState,
    bump,
    tokenAccountBump,
    increasePositionBps,
    decreasePositionBps,
    maxPositionSizeUsd,
    dovesOracle,
    jumpRateState,
    dovesAgOracle,
    priceImpactBuffer,
    borrowLendParameters,
    borrowsFundingRateState,
    debt,
    borrowLendInterestsAccured,
    borrowLimitInTokenAmount,
    minInterestFeeBps,
    minInterestFeeGracePeriodSeconds,
    stakedAmount,
    __bytesRead: r.offset,
    __bytesTotal: r.byteLength,
  };
}
