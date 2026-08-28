import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  MAP_FUNCTION_BATCH_SIZE,
  mapFunctionRecordsRevision,
  planMapFunctionExecution
} from "./mapFunctionExecutionPlan";

describe("Map Function execution plan", () => {
  it("keeps the live 1,125-object workload in one governed Function run", () => {
    const records = objectRecords(1_125);
    const batches = planMapFunctionExecution(
      records,
      records.map((record) => record.objectId)
    );

    expect(batches).toHaveLength(1);
    expect(batches[0]?.records).toHaveLength(1_125);
  });

  it("splits above the batch limit without losing order or identities", () => {
    const records = objectRecords(MAP_FUNCTION_BATCH_SIZE + 1);
    const identities = records.map((record) => record.objectId);
    const batches = planMapFunctionExecution(records, identities);

    expect(batches.map((batch) => batch.records.length))
      .toEqual([MAP_FUNCTION_BATCH_SIZE, 1]);
    expect(batches.flatMap((batch) => batch.identities)).toEqual(identities);
  });

  it("uses governed record revisions and changes when updatedAt changes", () => {
    const first = objectRecords(2);
    const second = [
      first[0]!,
      { ...first[1]!, updatedAt: "2026-07-29T01:00:00.000Z" }
    ];
    const identities = first.map((record) => record.objectId);

    expect(mapFunctionRecordsRevision(first, identities))
      .not.toBe(mapFunctionRecordsRevision(second, identities));
  });
});

function objectRecords(count: number): PlatformObjectRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    objectTypeId: "Vessel",
    objectId: `vessel-${index}`,
    updatedAt: "2026-07-29T00:00:00.000Z",
    properties: { speed: index }
  }));
}
