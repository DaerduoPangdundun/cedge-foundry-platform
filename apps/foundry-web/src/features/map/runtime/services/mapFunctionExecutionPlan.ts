import type { PlatformObjectRecord } from "#shared/objects";

export const MAP_FUNCTION_OBJECT_LIMIT = 10_000;
export const MAP_FUNCTION_BATCH_SIZE = 2_000;
export const MAP_FUNCTION_BATCH_CONCURRENCY = 3;

export type MapFunctionExecutionBatch = {
  records: readonly PlatformObjectRecord[];
  identities: readonly string[];
};

export function planMapFunctionExecution(
  records: readonly PlatformObjectRecord[],
  identities: readonly string[]
): MapFunctionExecutionBatch[] {
  if (records.length !== identities.length) {
    throw new Error("Map Function records and identities must have equal length");
  }
  return Array.from(
    { length: Math.ceil(records.length / MAP_FUNCTION_BATCH_SIZE) },
    (_, index) => {
      const offset = index * MAP_FUNCTION_BATCH_SIZE;
      return {
        records: records.slice(offset, offset + MAP_FUNCTION_BATCH_SIZE),
        identities: identities.slice(offset, offset + MAP_FUNCTION_BATCH_SIZE)
      };
    }
  );
}

/**
 * Builds an in-flight request revision without serializing every current
 * Ontology record. Governed records use updatedAt as their immutable revision;
 * legacy records without it retain a full JSON fallback.
 */
export function mapFunctionRecordsRevision(
  records: readonly PlatformObjectRecord[],
  identities: readonly string[]
): string {
  return records.map((record, index) => {
    const updatedAt = typeof record.updatedAt === "string"
      ? record.updatedAt.trim()
      : "";
    const revision = updatedAt || JSON.stringify(record);
    return lengthPrefixed([identities[index] ?? "", revision]);
  }).join("");
}

export function lengthPrefixed(parts: readonly string[]): string {
  return parts.map((part) => `${part.length}:${part}`).join("");
}
