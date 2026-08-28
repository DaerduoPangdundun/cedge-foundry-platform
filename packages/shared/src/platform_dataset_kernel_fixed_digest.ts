const FNV_1A_128_OFFSET = 0x6c62272e07bb014262b821756295c58dn;
const FNV_1A_128_PRIME = 0x0000000001000000000000000000013bn;
const UINT128_MASK = (1n << 128n) - 1n;
const DIGEST_TEXT_CHUNK_CODE_UNITS = 8 * 1024;
const DIGEST_TEXT_BUFFER_BYTES = 32 * 1024;
const DIGEST_MAX_DEPTH = 128;
const DIGEST_MAX_TOKENS = 10_000_000;
const DIGEST_TEXT_ENCODER = new TextEncoder();

type DigestFrame =
  | { value: unknown; depth: number }
  | { token: string }
  | { exit: object };

export function platformDatasetKernelFixedValueDigest(prefix: string, value: unknown): string {
  return `${prefix}:fnv1a128:${fixedValueHash(value).toString(16).padStart(32, "0")}`;
}

export interface PlatformDatasetKernelFixedCollectionDigestAccumulator {
  readonly count: number;
  add(value: unknown): void;
  remove(value: unknown): void;
  digest(): string;
  state(): PlatformDatasetKernelFixedCollectionDigestState;
}

export interface PlatformDatasetKernelFixedCollectionDigestState {
  count: number;
  xor: string;
  sum: string;
  sumSquares: string;
}

export function platformDatasetKernelFixedCollectionDigestStateText(
  code: string,
  state: PlatformDatasetKernelFixedCollectionDigestState
): string {
  assertFixedCollectionStateCode(code);
  if (!Number.isSafeInteger(state.count) || state.count < 0) {
    throw new Error("Dataset Kernel collection digest count must be a non-negative safe integer");
  }
  fixedCollectionStateValue(state.xor, "xor");
  fixedCollectionStateValue(state.sum, "sum");
  fixedCollectionStateValue(state.sumSquares, "sumSquares");
  return [code, "m1", state.count.toString(16), state.xor, state.sum, state.sumSquares].join(":");
}

export function platformDatasetKernelFixedCollectionDigestStateFromText(
  code: string,
  encoded: string
): PlatformDatasetKernelFixedCollectionDigestState | null {
  assertFixedCollectionStateCode(code);
  const [actualCode, algorithm, countHex, xor, sum, sumSquares, extra] = encoded.split(":");
  if (actualCode !== code || algorithm !== "m1" || extra !== undefined) return null;
  if (!countHex || !/^[0-9a-f]+$/.test(countHex) || !xor || !sum || !sumSquares) return null;
  const count = Number.parseInt(countHex, 16);
  if (!Number.isSafeInteger(count) || count < 0) return null;
  try {
    fixedCollectionStateValue(xor, "xor");
    fixedCollectionStateValue(sum, "sum");
    fixedCollectionStateValue(sumSquares, "sumSquares");
    return { count, xor, sum, sumSquares };
  } catch {
    return null;
  }
}

export function createPlatformDatasetKernelFixedCollectionDigestAccumulator(
  prefix: string,
  initial?: PlatformDatasetKernelFixedCollectionDigestState
): PlatformDatasetKernelFixedCollectionDigestAccumulator {
  const scratch = new Uint8Array(DIGEST_TEXT_BUFFER_BYTES);
  let count = initial?.count ?? 0;
  let xor = initial ? fixedCollectionStateValue(initial.xor, "xor") : 0n;
  let sum = initial ? fixedCollectionStateValue(initial.sum, "sum") : 0n;
  let sumSquares = initial ? fixedCollectionStateValue(initial.sumSquares, "sumSquares") : 0n;
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error("Dataset Kernel collection digest count must be a non-negative safe integer");
  }
  return {
    get count(): number {
      return count;
    },
    add(value: unknown): void {
      const itemHash = fixedValueHash(value, scratch);
      count += 1;
      xor ^= itemHash;
      sum = (sum + itemHash) & UINT128_MASK;
      sumSquares = (sumSquares + ((itemHash * itemHash) & UINT128_MASK)) & UINT128_MASK;
    },
    remove(value: unknown): void {
      if (count <= 0) throw new Error("Dataset Kernel collection digest cannot remove from an empty accumulator");
      const itemHash = fixedValueHash(value, scratch);
      count -= 1;
      xor ^= itemHash;
      sum = (sum - itemHash) & UINT128_MASK;
      sumSquares = (sumSquares - ((itemHash * itemHash) & UINT128_MASK)) & UINT128_MASK;
    },
    digest(): string {
      const digest = fixedValueHash(
        [prefix, count, xor.toString(16), sum.toString(16), sumSquares.toString(16)],
        scratch
      );
      return `${prefix}:fnv1a128:${digest.toString(16).padStart(32, "0")}`;
    },
    state(): PlatformDatasetKernelFixedCollectionDigestState {
      return {
        count,
        xor: xor.toString(16).padStart(32, "0"),
        sum: sum.toString(16).padStart(32, "0"),
        sumSquares: sumSquares.toString(16).padStart(32, "0")
      };
    }
  };
}

function fixedCollectionStateValue(value: string, field: string): bigint {
  if (!/^[0-9a-f]{32}$/.test(value)) {
    throw new Error(`Dataset Kernel collection digest ${field} must be a 128-bit lowercase hex value`);
  }
  return BigInt(`0x${value}`);
}

function assertFixedCollectionStateCode(code: string): void {
  if (!/^[a-z][a-z0-9-]{0,15}$/.test(code)) {
    throw new Error("Dataset Kernel collection digest state code is invalid");
  }
}

export function platformDatasetKernelFixedCollectionDigest(
  prefix: string,
  values: Iterable<unknown>
): string {
  const accumulator = createPlatformDatasetKernelFixedCollectionDigestAccumulator(prefix);
  for (const value of values) accumulator.add(value);
  return accumulator.digest();
}

function fixedValueHash(
  root: unknown,
  scratch = new Uint8Array(DIGEST_TEXT_BUFFER_BYTES)
): bigint {
  let hash = FNV_1A_128_OFFSET;
  let tokens = 0;
  const activeObjects = new WeakSet<object>();
  const stack: DigestFrame[] = [{ value: root, depth: 0 }];
  while (stack.length) {
    if (++tokens > DIGEST_MAX_TOKENS) {
      throw new Error(`Dataset Kernel digest input exceeds the ${DIGEST_MAX_TOKENS}-token limit`);
    }
    const frame = stack.pop();
    if (!frame) break;
    if ("exit" in frame) {
      activeObjects.delete(frame.exit);
      continue;
    }
    if ("token" in frame) {
      hash = updateStringHash(hash, frame.token, scratch);
      continue;
    }
    const { value, depth } = frame;
    if (depth > DIGEST_MAX_DEPTH) {
      throw new Error(`Dataset Kernel digest input exceeds the ${DIGEST_MAX_DEPTH}-level nesting limit`);
    }
    if (value === null) {
      hash = updateStringHash(hash, "null;", scratch);
    } else if (Array.isArray(value)) {
      if (activeObjects.has(value)) throw new Error("Dataset Kernel digest input contains a cyclic reference");
      activeObjects.add(value);
      stack.push({ exit: value });
      stack.push({ token: "];" });
      for (let index = value.length - 1; index >= 0; index -= 1) {
        stack.push({ token: "," }, { value: value[index], depth: depth + 1 });
      }
      stack.push({ token: "array:[" });
    } else if (typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (activeObjects.has(record)) throw new Error("Dataset Kernel digest input contains a cyclic reference");
      activeObjects.add(record);
      const keys = Object.keys(record).sort();
      stack.push({ exit: record });
      stack.push({ token: "};" });
      for (let index = keys.length - 1; index >= 0; index -= 1) {
        const key = keys[index]!;
        stack.push(
          { token: "," },
          { value: record[key], depth: depth + 1 },
          { token: ":" },
          { token: key },
          { token: `key:${key.length}:` }
        );
      }
      stack.push({ token: "object:{" });
    } else if (typeof value === "string") {
      hash = updateStringHash(hash, `string:${value.length}:`, scratch);
      hash = updateStringHash(hash, value, scratch);
      hash = updateStringHash(hash, ";", scratch);
    } else if (typeof value === "number") {
      hash = updateStringHash(hash, `number:${Object.is(value, -0) ? "-0" : String(value)};`, scratch);
    } else if (typeof value === "bigint") {
      hash = updateStringHash(hash, `bigint:${value.toString()};`, scratch);
    } else if (typeof value === "boolean") {
      hash = updateStringHash(hash, value ? "boolean:true;" : "boolean:false;", scratch);
    } else if (typeof value === "undefined") {
      hash = updateStringHash(hash, "undefined;", scratch);
    } else {
      hash = updateStringHash(hash, `${typeof value}:${String(value)};`, scratch);
    }
  }
  return hash;
}

function updateStringHash(initial: bigint, value: string, bytes: Uint8Array): bigint {
  let hash = initial;
  let offset = 0;
  while (offset < value.length) {
    let end = Math.min(value.length, offset + DIGEST_TEXT_CHUNK_CODE_UNITS);
    if (end < value.length) {
      const trailingCodeUnit = value.charCodeAt(end - 1);
      if (trailingCodeUnit >= 0xd800 && trailingCodeUnit <= 0xdbff) end -= 1;
    }
    const encoded = DIGEST_TEXT_ENCODER.encodeInto(value.slice(offset, end), bytes);
    if (encoded.read === 0) break;
    for (let index = 0; index < encoded.written; index += 1) {
      hash ^= BigInt(bytes[index]!);
      hash = (hash * FNV_1A_128_PRIME) & UINT128_MASK;
    }
    offset += encoded.read;
  }
  return hash;
}
