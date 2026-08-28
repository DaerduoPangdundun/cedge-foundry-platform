export type PlatformNumericValueType =
  | "number"
  | "double"
  | "float"
  | "integer"
  | "long"
  | "short";

const SHORT_MIN = -32_768;
const SHORT_MAX = 32_767;
const INTEGER_MIN = -2_147_483_648;
const INTEGER_MAX = 2_147_483_647;
const FLOAT_MAX = 3.4028234663852886e38;

export function isPlatformNumericValueType(value: string): value is PlatformNumericValueType {
  return ["number", "double", "float", "integer", "long", "short"].includes(value);
}

export function matchesPlatformNumericValueType(
  value: unknown,
  type: PlatformNumericValueType
): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (type === "number" || type === "double") return true;
  if (type === "float") return Math.abs(value) <= FLOAT_MAX && Number.isFinite(Math.fround(value));
  if (type === "long") return Number.isSafeInteger(value);
  if (!Number.isInteger(value)) return false;
  return type === "short"
    ? value >= SHORT_MIN && value <= SHORT_MAX
    : value >= INTEGER_MIN && value <= INTEGER_MAX;
}

export function parsePlatformNumericValue(
  raw: string,
  type: PlatformNumericValueType
): { ok: true; value: number } | { ok: false } {
  if (!raw.trim()) return { ok: false };
  const value = Number(raw);
  return matchesPlatformNumericValueType(value, type)
    ? { ok: true, value }
    : { ok: false };
}
