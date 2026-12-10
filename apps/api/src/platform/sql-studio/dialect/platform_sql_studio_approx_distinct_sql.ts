import type { SqlStudioValue } from "#shared/sql-studio";

type InvalidAggregate = () => Error;

const DEFAULT_RELATIVE_SD = 0.05;
const MIN_PRECISION = 4;
const MAX_PRECISION = 24;
const HASH_SEED = 42n;
const MASK_64 = (1n << 64n) - 1n;
const PRIME_1 = 11400714785074694791n;
const PRIME_2 = 14029467366897019727n;
const PRIME_3 = 1609587929392839161n;
const PRIME_4 = 9650029242287828579n;
const PRIME_5 = 2870177450012600261n;
const LINEAR_COUNTING_THRESHOLDS = [
  10,
  20,
  40,
  80,
  220,
  400,
  900,
  1800,
  3100,
  6500,
  15500,
  20000,
  50000,
  120000,
  350000
] as const;

export interface SqlApproxCountDistinctInput {
  values: SqlStudioValue[];
  relativeSd?: number;
}

export function sqlApproxCountDistinctEvaluate(
  input: SqlApproxCountDistinctInput,
  invalid: InvalidAggregate
): number {
  const precision = sqlApproxCountDistinctPrecision(
    input.relativeSd ?? DEFAULT_RELATIVE_SD,
    invalid
  );
  const registerCount = 2 ** precision;
  const registers = new Map<number, number>();

  for (const value of input.values) {
    if (value === null) continue;
    const hash = xxHash64(typedValueBytes(value));
    const index = Number(hash >> BigInt(64 - precision));
    const shifted = ((hash << BigInt(precision)) & MASK_64)
      | (1n << BigInt(precision - 1));
    const rank = leadingZeroCount64(shifted) + 1;
    if (rank > (registers.get(index) ?? 0)) registers.set(index, rank);
  }

  if (!registers.size) return 0;
  const zeroRegisters = registerCount - registers.size;
  let inverseIndicator = zeroRegisters;
  for (const rank of registers.values()) inverseIndicator += 2 ** -rank;

  const rawEstimate = alpha(registerCount) * registerCount ** 2 / inverseIndicator;
  const linearEstimate = zeroRegisters > 0
    ? registerCount * Math.log(registerCount / zeroRegisters)
    : Number.POSITIVE_INFINITY;
  const threshold = precision < 19
    ? LINEAR_COUNTING_THRESHOLDS[precision - MIN_PRECISION]!
    : Number.NEGATIVE_INFINITY;
  const estimate = zeroRegisters > 0
    && (linearEstimate <= threshold || rawEstimate <= 2.5 * registerCount)
    ? linearEstimate
    : rawEstimate;
  return Math.round(estimate);
}

export function sqlApproxCountDistinctPrecision(
  relativeSd: number,
  invalid: InvalidAggregate
): number {
  if (!Number.isFinite(relativeSd) || relativeSd <= 0) throw invalid();
  const precision = Math.ceil(
    2 * Math.log(1.106 / relativeSd) / Math.log(2)
  );
  if (precision < MIN_PRECISION || precision > MAX_PRECISION) throw invalid();
  return precision;
}

function alpha(registerCount: number): number {
  if (registerCount === 16) return 0.673;
  if (registerCount === 32) return 0.697;
  if (registerCount === 64) return 0.709;
  return 0.7213 / (1 + 1.079 / registerCount);
}

function typedValueBytes(value: Exclude<SqlStudioValue, null>): Uint8Array {
  const normalized = typeof value === "number" && Object.is(value, -0) ? 0 : value;
  return new TextEncoder().encode(`${typeof normalized}:${String(normalized)}`);
}

function leadingZeroCount64(value: bigint): number {
  if (value === 0n) return 64;
  return 64 - value.toString(2).length;
}

function xxHash64(bytes: Uint8Array): bigint {
  let offset = 0;
  let hash: bigint;
  if (bytes.length >= 32) {
    let v1 = add64(HASH_SEED, PRIME_1, PRIME_2);
    let v2 = add64(HASH_SEED, PRIME_2);
    let v3 = HASH_SEED;
    let v4 = add64(HASH_SEED, -PRIME_1);
    const limit = bytes.length - 32;
    while (offset <= limit) {
      v1 = round(v1, read64(bytes, offset));
      v2 = round(v2, read64(bytes, offset + 8));
      v3 = round(v3, read64(bytes, offset + 16));
      v4 = round(v4, read64(bytes, offset + 24));
      offset += 32;
    }
    hash = add64(
      rotateLeft(v1, 1),
      rotateLeft(v2, 7),
      rotateLeft(v3, 12),
      rotateLeft(v4, 18)
    );
    hash = mergeRound(hash, v1);
    hash = mergeRound(hash, v2);
    hash = mergeRound(hash, v3);
    hash = mergeRound(hash, v4);
  } else {
    hash = add64(HASH_SEED, PRIME_5);
  }

  hash = add64(hash, BigInt(bytes.length));
  while (offset + 8 <= bytes.length) {
    const lane = round(0n, read64(bytes, offset));
    hash = multiply64(rotateLeft(hash ^ lane, 27), PRIME_1);
    hash = add64(hash, PRIME_4);
    offset += 8;
  }
  if (offset + 4 <= bytes.length) {
    hash ^= multiply64(BigInt(read32(bytes, offset)), PRIME_1);
    hash = add64(multiply64(rotateLeft(hash, 23), PRIME_2), PRIME_3);
    offset += 4;
  }
  while (offset < bytes.length) {
    hash ^= multiply64(BigInt(bytes[offset]!), PRIME_5);
    hash = multiply64(rotateLeft(hash, 11), PRIME_1);
    offset += 1;
  }
  hash ^= hash >> 33n;
  hash = multiply64(hash, PRIME_2);
  hash ^= hash >> 29n;
  hash = multiply64(hash, PRIME_3);
  return (hash ^ (hash >> 32n)) & MASK_64;
}

function round(accumulator: bigint, lane: bigint): bigint {
  return multiply64(rotateLeft(add64(accumulator, multiply64(lane, PRIME_2)), 31), PRIME_1);
}

function mergeRound(hash: bigint, value: bigint): bigint {
  return add64(multiply64(hash ^ round(0n, value), PRIME_1), PRIME_4);
}

function rotateLeft(value: bigint, bits: number): bigint {
  const shift = BigInt(bits);
  return ((value << shift) | (value >> (64n - shift))) & MASK_64;
}

function add64(...values: bigint[]): bigint {
  return values.reduce((sum, value) => sum + value, 0n) & MASK_64;
}

function multiply64(left: bigint, right: bigint): bigint {
  return (left * right) & MASK_64;
}

function read64(bytes: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let index = 0; index < 8; index += 1) {
    value |= BigInt(bytes[offset + index]!) << BigInt(index * 8);
  }
  return value;
}

function read32(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset]!
    | (bytes[offset + 1]! << 8)
    | (bytes[offset + 2]! << 16)
    | (bytes[offset + 3]! << 24)
  ) >>> 0;
}
