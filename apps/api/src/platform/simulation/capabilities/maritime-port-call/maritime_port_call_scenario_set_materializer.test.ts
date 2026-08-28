import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord, PlatformSavedObjectSetResponse } from "#shared/objects";
import { materializeAndSolveMaritimePortCallScenarioSet } from "./maritime_port_call_scenario_set_materializer.js";

describe("maritime ScenarioSet server materializer", () => {
  it("freezes paged Saved ObjectSet records and ignores client object versions", async () => {
    const cursors: Array<string | undefined> = [];
    const records = [record("call-a", "2026-07-23T00:00:00.000Z"), record("call-b", "2026-07-23T00:01:00.000Z"), record("call-c", "2026-07-23T00:02:00.000Z")];
    const result = await materializeAndSolveMaritimePortCallScenarioSet({
      request: request(),
      access: { mode: "use", projectId: "project-one" },
      objects: {
        async getSavedObjectSet(_id, _access, options) {
          cursors.push(options?.objectIdsCursor);
          return options?.objectIdsCursor === "page-two"
            ? response(records.slice(2), false)
            : response(records.slice(0, 2), true);
        }
      }
    });
    assert.deepEqual(cursors, [undefined, "page-two"]);
    assert.equal(result.source.availableMemberCount, 3);
    assert.equal(result.source.selectedPortCallCount, 3);
    assert.equal(result.result.subjectCount, 3);
    assert.equal(result.result.scenarioSetId, "server-materialized-set");
    assert.equal(result.result.truthBoundary.baseline, "versioned_object_snapshot");
    assert.match(result.source.snapshotDigest, /^sha256:[a-f0-9]{64}$/);
  });

  it("fails closed when a selected PortCall is not in the Saved ObjectSet", async () => {
    const input = request();
    input.portCalls[2]!.portCallId = "forged-call";
    await assert.rejects(() => materializeAndSolveMaritimePortCallScenarioSet({
      request: input,
      access: { mode: "use", projectId: "project-one" },
      objects: { async getSavedObjectSet() { return response([record("call-a", "2026-07-23T00:00:00.000Z"), record("call-b", "2026-07-23T00:01:00.000Z")], false); } }
    }), /forged-call is not a member/);
  });

  it("fails closed when membership changes between pages", async () => {
    let page = 0;
    await assert.rejects(() => materializeAndSolveMaritimePortCallScenarioSet({
      request: request(),
      access: { mode: "use", projectId: "project-one" },
      objects: {
        async getSavedObjectSet() {
          page += 1;
          const value = response(page === 1 ? [record("call-a", "2026-07-23T00:00:00.000Z")] : [record("call-b", "2026-07-23T00:01:00.000Z"), record("call-c", "2026-07-23T00:02:00.000Z")], page === 1);
          value.objectSet.membershipVersion = page === 1 ? "membership-v1" : "membership-v2";
          return value;
        }
      }
    }), /membership changed during materialization/);
  });
});

function response(records: PlatformObjectRecord[], hasMore: boolean): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: "2026-07-23T01:00:00.000Z",
    objectSet: {
      objectSetId: "saved-object-set:port-calls",
      sourceObjectSetId: "object-set:port-calls",
      name: "Port calls",
      projectId: "project-one",
      query: { objectTypeId: "PortCall", projectId: "project-one" },
      objectTypeId: "PortCall",
      total: 3,
      objectIds: records.map((record) => record.objectId),
      objectIdsHasMore: hasMore,
      ...(hasMore ? { nextObjectIdsCursor: "page-two" } : {}),
      membershipVersion: "membership-v1",
      savedAt: "2026-07-23T00:00:00.000Z",
      updatedAt: "2026-07-23T00:00:00.000Z"
    },
    records,
    access: { ok: true, mode: "use", checkedAt: "2026-07-23T01:00:00.000Z" }
  };
}

function record(objectId: string, updatedAt: string): PlatformObjectRecord {
  return { objectTypeId: "PortCall", objectId, updatedAt, properties: { sourceId: "oceans-x", status: "arrived" } };
}

function request(): any {
  return {
    scenarioSetId: "server-materialized-set",
    savedObjectSetId: "saved-object-set:port-calls",
    horizonMinutes: 360,
    deterministicSeed: "server-seed",
    portCalls: [assignment("call-a", 0), assignment("call-b", 45), assignment("call-c", 80)],
    queuePrecedence: [
      { relationshipId: "a-b", beforePortCallId: "call-a", afterPortCallId: "call-b" },
      { relationshipId: "b-c", beforePortCallId: "call-b", afterPortCallId: "call-c" }
    ],
    berths: [{ berthId: "berth-a", capacity: 1 }],
    disruptions: [{ disruptionId: "outage", kind: "resource_capacity_loss", startsAtMinute: 30, durationMinutes: 70, berthIds: ["berth-a"] }],
    objectiveIds: ["expected_wait_minutes", "recovery_time_minutes"]
  };
}

function assignment(portCallId: string, plannedArrivalMinute: number) {
  return { portCallId, berthId: "berth-a", plannedArrivalMinute, serviceDurationMinutes: 30, priority: 0 };
}
