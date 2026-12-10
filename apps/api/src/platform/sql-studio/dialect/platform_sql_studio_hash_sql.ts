import { createHash } from "node:crypto";
import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

type InvalidHashExpression = () => SqlStudioServiceError;

export type SqlHashFunctionName =
  | "crc32"
  | "md5"
  | "sha"
  | "sha1"
  | "sha2";

const HASH_FUNCTIONS = new Set<SqlHashFunctionName>([
  "crc32",
  "md5",
  "sha",
  "sha1",
  "sha2"
]);

const SHA2_ALGORITHMS = new Map<number, string>([
  [0, "sha256"],
  [224, "sha224"],
  [256, "sha256"],
  [384, "sha384"],
  [512, "sha512"]
]);

export function sqlHashFunctionName(value: string): SqlHashFunctionName | null {
  const normalized = value.toLowerCase() as SqlHashFunctionName;
  return HASH_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlEvaluateHashFunction(
  name: SqlHashFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidHashExpression
): SqlStudioValue {
  if (values.some((value) => value === null)) return null;
  const source = stringValue(values[0], invalid);
  if (name === "crc32") return crc32(source);
  if (name === "md5") return digest("md5", source);
  if (name === "sha" || name === "sha1") return digest("sha1", source);

  const bitLength = integerValue(values[1], invalid);
  const algorithm = SHA2_ALGORITHMS.get(bitLength);
  return algorithm ? digest(algorithm, source) : null;
}

export function sqlHashFunctionType(name: SqlHashFunctionName): SqlStudioColumnType {
  return name === "crc32" ? "long" : "string";
}

export function sqlValidateHashFunctionArguments(
  name: SqlHashFunctionName,
  argumentTypes: SqlStudioColumnType[],
  invalid: InvalidHashExpression
): void {
  const expectedCount = name === "sha2" ? 2 : 1;
  if (argumentTypes.length !== expectedCount) throw invalid();
  if (argumentTypes[0] !== "string") throw invalid();
  if (name === "sha2" && !isNumericType(argumentTypes[1]!)) throw invalid();
}

function digest(algorithm: string, source: string): string {
  return createHash(algorithm).update(source, "utf8").digest("hex");
}

function crc32(source: string): number {
  let checksum = 0xffffffff;
  for (const byte of Buffer.from(source, "utf8")) {
    checksum ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      checksum = checksum >>> 1 ^ (checksum & 1 ? 0xedb88320 : 0);
    }
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

function stringValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidHashExpression
): string {
  if (typeof value !== "string") throw invalid();
  return value;
}

function integerValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidHashExpression
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw invalid();
  return value;
}

function isNumericType(type: SqlStudioColumnType): boolean {
  return type === "long" || type === "double";
}
