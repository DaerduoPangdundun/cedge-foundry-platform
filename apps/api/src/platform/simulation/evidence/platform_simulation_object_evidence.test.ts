import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord } from "#shared/objects";
import { freezeSimulationObjectEvidence } from "./platform_simulation_object_evidence.js";

describe("platform Simulation object evidence", () => {
  it("freezes the latest configured observation with digest and explicit freshness", async () => {
    const records = [weather("older", "2026-07-21T23:00:00.000Z", 3.1), weather("latest", "2026-07-21T23:50:00.000Z", 4.2)];
    const frozen = await freezeSimulationObjectEvidence({
      bindings: [binding()],
      objects: { async query() { return response(records); } },
      access: { projectId: "project-one", mode: "read", scope: "project" },
      referenceAt: "2026-07-22T00:00:00.000Z"
    });

    assert.equal(frozen.entries.length, 1);
    assert.equal(frozen.entries[0]?.objectId, "latest");
    assert.equal(frozen.entries[0]?.freshness, "fresh");
    assert.equal(frozen.entries[0]?.properties.windSpeedKnots, 4.2);
    assert.match(frozen.digest, /^sha256:[a-f0-9]{64}$/);
    assert.match(frozen.entries[0]?.sourceRecordDigest ?? "", /^sha256:[a-f0-9]{64}$/);
  });

  it("retains stale official context without silently promoting it to a fresh solver fact", async () => {
    const frozen = await freezeSimulationObjectEvidence({
      bindings: [binding()],
      objects: { async query() { return response([weather("stale", "2026-07-21T08:49:00+08:00", 0.6)]); } },
      access: { projectId: "project-one", mode: "read", scope: "project" },
      referenceAt: "2026-07-21T23:59:00+08:00"
    });

    assert.equal(frozen.summary.stale, 1);
    assert.equal(frozen.entries[0]?.dataClass, "observed_context");
    assert.ok((frozen.entries[0]?.ageMinutes ?? 0) > 900);
  });

  it("fails closed for an empty governed evidence query", async () => {
    await assert.rejects(() => freezeSimulationObjectEvidence({
      bindings: [binding()],
      objects: { async query() { return response([]); } },
      access: { projectId: "project-one", mode: "read", scope: "project" },
      referenceAt: "2026-07-22T00:00:00.000Z"
    }), /returned no governed objects/);
  });
});

function binding() {
  return {
    bindingId: "official-wind-speed",
    purpose: "observed_context",
    interpretation: "Ambient station observation for context only; not berth crosswind.",
    query: {
      objectTypeId: "WeatherObservation",
      filters: { sourceId: "source-wind", areaName: "Sentosa" }
    },
    selection: { kind: "latest_by_timestamp", timestampProperty: "validFrom" },
    projection: { propertyIds: ["areaName", "windSpeedKnots", "latitude", "longitude"] },
    freshness: { maxAgeMinutes: 30 }
  };
}

function weather(objectId: string, validFrom: string, windSpeedKnots: number): PlatformObjectRecord {
  return {
    objectTypeId: "WeatherObservation",
    objectId,
    displayName: "Sentosa",
    updatedAt: "2026-07-22T00:00:00.000Z",
    properties: {
      sourceId: "source-wind",
      areaName: "Sentosa",
      dataClass: "public",
      validFrom,
      latitude: 1.2504,
      longitude: 103.8275,
      windSpeedKnots
    }
  };
}

function response(records: PlatformObjectRecord[]) {
  return {
    ok: true as const,
    kind: "object_query" as const,
    generatedAt: "2026-07-22T00:00:00.000Z",
    objectTypeId: "WeatherObservation",
    total: records.length,
    items: records, page: { limit: 100, nextCursor: null }
  };
}
