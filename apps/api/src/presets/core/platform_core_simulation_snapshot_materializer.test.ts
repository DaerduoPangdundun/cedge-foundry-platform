import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import type { SimulationScenario } from "#shared/simulation";
import { createPlatformCoreSimulationSnapshotMaterializer } from "./platform_core_simulation_snapshot_materializer.js";

const T0 = "2026-06-29T00:00:00.000Z";
const T1 = "2026-06-29T00:00:01.000Z";

describe("platform core simulation snapshot materializer", () => {
  it("materializes saved ObjectSet snapshots when the scenario is ontology-backed", async () => {
    const calls: string[] = [];
    const materializer = createPlatformCoreSimulationSnapshotMaterializer({
      objects: {
        async getSavedObjectSet(objectSetId) {
          calls.push(objectSetId);
          return savedObjectSetResponse();
        }
      }
    });

    const snapshot = await materializer.materialize({
      scenario: scenarioFixture({ savedObjectSetId: "saved-town-residents" }),
      runId: "run-town",
      scope: { projectId: "project-town" },
      actor: "planner-one",
      objectSetAccess: {
        organizationId: "platform",
        spaceId: "platform-default",
        projectId: "project-town",
        principal: {
          id: "planner-one",
          displayName: "Planner One",
          permissions: [],
          source: "verified_session"
        }
      }
    });

    assert.equal(materializer.mode, "object_set");
    assert.deepEqual(calls, ["saved-town-residents"]);
    assert.equal(snapshot.sourceSavedObjectSetId, "saved-town-residents");
    assert.equal(snapshot.objectCount, 3);
    assert.equal(snapshot.lineage?.source, "saved_object_set");
    assert.equal(snapshot.lineage?.generatedBy, "planner-one");
  });

  it("keeps manual bootstrap snapshots working when no saved ObjectSet is present", async () => {
    const calls: string[] = [];
    const materializer = createPlatformCoreSimulationSnapshotMaterializer({
      objects: {
        async getSavedObjectSet(objectSetId) {
          calls.push(objectSetId);
          return savedObjectSetResponse();
        }
      }
    });

    const snapshot = await materializer.materialize({
      scenario: scenarioFixture({ savedObjectSetId: undefined }),
      runId: "run-manual",
      snapshot: {
        objectCount: 8,
        linkCount: 4,
        frozenAt: T0
      },
      actor: "bootstrap"
    });

    assert.deepEqual(calls, []);
    assert.equal(snapshot.objectCount, 8);
    assert.equal(snapshot.linkCount, 4);
    assert.equal(snapshot.frozenAt, T0);
    assert.equal(snapshot.lineage?.source, "manual");
  });

  it("falls back to detached references for empty foundation runs", async () => {
    const materializer = createPlatformCoreSimulationSnapshotMaterializer({
      objects: {
        async getSavedObjectSet() {
          throw new Error("object service should not be called");
        }
      }
    });

    const snapshot = await materializer.materialize({
      scenario: scenarioFixture({ savedObjectSetId: undefined, ontologyVersion: "ontology-v2" }),
      runId: "run-empty"
    });

    assert.equal(snapshot.ontologyVersion, "ontology-v2");
    assert.equal(snapshot.sourceSavedObjectSetId, undefined);
    assert.ok(snapshot.frozenAt);
  });
});

function scenarioFixture(patch: Partial<SimulationScenario> = {}): SimulationScenario {
  return {
    scenarioId: "scenario-town",
    name: "Town scenario",
    profile: "town",
    status: "draft",
    ontologyVersion: "ontology-v1",
    allowedActionTypeIds: [],
    parameters: {},
    isolation: {
      mode: "detached",
      externalWrites: "proposal_only",
      snapshotPolicy: "none"
    },
    projectId: "project-town",
    resourceId: "resource-town",
    resourceType: "simulation-sandbox",
    createdAt: T0,
    updatedAt: T0,
    ...patch
  };
}

function savedObjectSetResponse(): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: T1,
    objectSet: {
      objectSetId: "saved-town-residents",
      sourceObjectSetId: "object-set-town",
      name: "Town residents",
      projectId: "project-town",
      resourceId: "resource-town",
      resourceType: "simulation-sandbox",
      query: {
        objectTypeId: "resident",
        projectId: "project-town",
        resourceId: "resource-town",
        resourceType: "simulation-sandbox"
      },
      objectTypeId: "resident",
      total: 3,
      objectIds: ["resident-one", "resident-two", "resident-three"],
      objectIdsTotal: 3,
      objectIdsTotalMode: "exact",
      objectIdsHasMore: false,
      membershipVersion: "membership-v1",
      lineageVersion: "lineage-v1",
      savedAt: T0,
      updatedAt: T1
    },
    records: []
  };
}
