import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformObjectQueryResponse,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import { readLogicObjectQueryRecords } from "./platform_logic_object_query_reader.js";

const access = {
  mode: "read" as const,
  organizationId: "org-one",
  spaceId: "space-one",
  projectId: "project-one",
  scope: "project" as const,
  principal: { id: "user-one", source: "verified_session" as const }
};

describe("Logic object query reader", () => {
  it("uses the non-materializing indexed query path for a complete bounded page", async () => {
    const calls: string[] = [];
    const records = [{
      objectTypeId: "WeatherObservation",
      objectId: "wind-one",
      properties: { speed: 12 }
    }];
    const objects = {
      query: async () => {
        calls.push("query");
        return queryResponse(records);
      },
      objectSet: async () => {
        calls.push("objectSet");
        throw new Error("ObjectSet materialization was not expected");
      }
    } as unknown as PlatformObjectService;

    const result = await readLogicObjectQueryRecords(
      objects,
      {
        objectTypeId: "WeatherObservation",
        projectId: "project-one",
        scope: "project"
      },
      access,
      100
    );

    assert.deepEqual(result, { ok: true, records });
    assert.deepEqual(calls, ["query"]);
  });

  it("fails closed when a bounded indexed query reports more matching records", async () => {
    const records = Array.from({ length: 100 }, (_, index) => ({
      objectTypeId: "WeatherObservation",
      objectId: `wind-${index}`,
      properties: {}
    }));
    const objects = {
      query: async () => ({
        ...queryResponse(records),
        total: 101,
        totalMode: "lower_bound",
        page: { limit: 100, nextCursor: "next-page" }
      })
    } as unknown as PlatformObjectService;

    const result = await readLogicObjectQueryRecords(
      objects,
      {
        objectTypeId: "WeatherObservation",
        projectId: "project-one",
        scope: "project"
      },
      access,
      100
    );

    assert.deepEqual(result, {
      ok: false,
      code: "logic_object_query_scan_limit_exceeded",
      message: "Object query exceeds its governed scan limit of 100.",
      details: { scanLimit: 100 }
    });
  });

  it("uses read-only object-query cursors for scans larger than one page", async () => {
    const calls: string[] = [];
    const first = Array.from({ length: 100 }, (_, index) => ({
      objectTypeId: "Observation",
      objectId: `observation-${index}`,
      properties: {}
    }));
    const second = [{
      objectTypeId: "Observation",
      objectId: "observation-100",
      properties: {}
    }];
    const objects = {
      query: async (request: { cursor?: string }) => {
        calls.push(request.cursor ?? "first");
        const records = request.cursor ? second : first;
        return {
          ok: true as const,
          kind: "object_query" as const,
          generatedAt: "2026-07-29T00:00:00.000Z",
          total: 101,
          items: records,
          page: { limit: 100, nextCursor: request.cursor ? null : "page-two" }
        };
      }
    } as unknown as PlatformObjectService;

    const result = await readLogicObjectQueryRecords(
      objects,
      {
        objectTypeId: "Observation",
        projectId: "project-one",
        scope: "project"
      },
      access,
      101
    );

    assert.equal(result.ok, true);
    assert.equal(result.ok ? result.records.length : 0, 101);
    assert.deepEqual(calls, ["first", "page-two"]);
  });
});

function queryResponse(
  records: PlatformObjectQueryResponse["items"]
): PlatformObjectQueryResponse {
  return {
    ok: true,
    kind: "object_query",
    generatedAt: "2026-07-29T00:00:00.000Z",
    objectTypeId: "WeatherObservation",
    total: records.length,
    totalMode: "exact",
    page: { limit: Math.max(1, records.length), nextCursor: null },
    items: records
  };
}
