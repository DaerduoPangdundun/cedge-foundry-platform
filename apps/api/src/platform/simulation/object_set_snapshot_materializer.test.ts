import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import type {
  PlatformObjectSetAccessRequest,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type { SimulationScenario } from "#shared/simulation";
import { createPlatformSimulationService, SimulationServiceError } from "./platform_simulation.js";
import {
  createObjectSetSimulationSnapshotMaterializer,
  materializeObjectSetSimulationSnapshot
} from "./object_set_snapshot_materializer.js";

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";

describe("object set simulation snapshot materializer", () => {
  it("reads saved ObjectSet metadata through getSavedObjectSet with scoped access", async () => {
    const calls: Array<{ objectSetId: string; access?: PlatformObjectSetAccessRequest }> = [];
    const materializer = createObjectSetSimulationSnapshotMaterializer({
      objects: {
        async getSavedObjectSet(objectSetId, access) {
          calls.push({ objectSetId, access });
          return savedObjectSetResponse();
        }
      },
      now: () => T1
    });

    const snapshot = await materializer.materialize({
      scenario: scenarioFixture(),
      runId: "run-object-set",
      scope: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "simulation-sandbox"
      },
      objectSetAccess: verifiedAccess("project-one"),
      actor: "user-one"
    });

    assert.equal(materializer.mode, "object_set");
    assert.deepEqual(calls, [{
      objectSetId: "saved-set-one",
      access: {
        organizationId: "org-simulation-test",
        spaceId: "space-simulation-test",
        mode: "use",
        principal: {
          id: "user-one",
          roles: ["operator"],
          source: "verified_session"
        },
        projectId: "project-one",
        scope: "project",
        resourceId: "resource-one",
        resourceType: "simulation-sandbox"
      }
    }]);
    assert.equal(snapshot.sourceSavedObjectSetId, "saved-set-one");
    assert.equal(snapshot.objectCount, 2);
    assert.equal(snapshot.snapshotId, "object-set-snapshot:run-object-set:membership-v1");
    assert.equal(snapshot.lineage?.source, "saved_object_set");
    assert.equal(snapshot.lineage?.membershipVersion, "membership-v1");
    assert.equal(snapshot.lineage?.generatedBy, "user-one");
    assert.deepEqual(snapshot.lineage?.scope, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "simulation-sandbox"
    });
  });

  it("rejects missing savedObjectSetId before calling object services", async () => {
    const calls: string[] = [];

    await assert.rejects(
      () => materializeObjectSetSimulationSnapshot({
        scenario: scenarioFixture({ savedObjectSetId: undefined }),
        runId: "run-missing",
        scope: {}
      }, {
        objects: {
          async getSavedObjectSet(objectSetId) {
            calls.push(objectSetId);
            return savedObjectSetResponse();
          }
        }
      }),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 400);
        assert.equal(error.message, "object_set snapshot materializer requires savedObjectSetId");
        return true;
      }
    );
    assert.deepEqual(calls, []);
  });

  it("does not create a run when saved ObjectSet access fails", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        snapshotMaterializer: createObjectSetSimulationSnapshotMaterializer({
          objects: {
            async getSavedObjectSet() {
              return savedObjectSetResponse({
                access: {
                  ok: false,
                  mode: "use",
                  checkedAt: T1,
                  reason: "Saved ObjectSet is outside project scope project-one."
                }
              });
            }
          }
        })
      }
    });
    const scope = { projectId: "project-one", objectSetAccess: verifiedAccess("project-one") };

    await simulation.createScenario({
      scenarioId: "scenario-denied",
      name: "Denied ObjectSet",
      savedObjectSetId: "saved-set-one"
    }, scope);

    await assert.rejects(
      () => simulation.createRun("scenario-denied", {
        runId: "run-denied",
        createdBy: "user-one"
      }, scope),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 403);
        assert.equal(error.message, "Saved ObjectSet is outside project scope project-one.");
        return true;
      }
    );
    assert.equal((await simulation.listRuns("scenario-denied", 20, scope)).runs.length, 0);
  });

  it("maps missing saved ObjectSet to a stable not found error", async () => {
    await assert.rejects(
      () => materializeObjectSetSimulationSnapshot({
        scenario: scenarioFixture(),
        runId: "run-not-found",
        scope: {}
      }, {
        access: verifiedAccess(undefined),
        objects: {
          async getSavedObjectSet() {
            return null;
          }
        }
      }),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 404);
        assert.equal(error.message, "saved object set not found");
        return true;
      }
    );
  });

  it("stores object_set snapshot references on runs and keeps returned snapshots defensive", async () => {
    const simulation = createPlatformSimulationService({
      adapters: {
        snapshotMaterializer: createObjectSetSimulationSnapshotMaterializer({
          objects: {
            async getSavedObjectSet() {
              return savedObjectSetResponse();
            }
          },
          now: () => T1
        })
      }
    });
    const scope = {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "simulation-sandbox"
    };
    const executionScope = { ...scope, objectSetAccess: verifiedAccess("project-one") };

    await simulation.createScenario({
      scenarioId: "scenario-object-set",
      name: "ObjectSet snapshot",
      savedObjectSetId: "saved-set-one",
      ontologyVersion: "ontology-v1"
    }, executionScope);
    const run = await simulation.createRun("scenario-object-set", {
      runId: "run-object-set"
    }, executionScope);

    assert.equal(run.run.snapshot.sourceSavedObjectSetId, "saved-set-one");
    assert.equal(run.run.snapshot.lineage?.membershipVersion, "membership-v1");
    assert.deepEqual(run.run.snapshot.lineage?.scope, scope);

    run.run.snapshot.lineage!.membershipVersion = "mutated";
    const stored = await simulation.getRun("run-object-set", scope);
    assert.equal(stored?.run.snapshot.lineage?.membershipVersion, "membership-v1");
  });

  it("keeps PlatformSimulationService decoupled from the object service type", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const serviceSource = readFileSync(join(here, "platform_simulation.ts"), "utf8");
    assert.equal(serviceSource.includes("PlatformObjectService"), false);
    assert.equal(serviceSource.includes("platform_object_service"), false);
  });
});

function scenarioFixture(patch: Partial<SimulationScenario> = {}): SimulationScenario {
  return {
    scenarioId: "scenario-one",
    name: "Scenario",
    profile: "custom",
    status: "draft",
    savedObjectSetId: "saved-set-one",
    ontologyVersion: "ontology-v1",
    allowedActionTypeIds: [],
    parameters: {},
    isolation: {
      mode: "detached",
      externalWrites: "proposal_only",
      snapshotPolicy: "none"
    },
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "simulation-sandbox",
    createdAt: T0,
    updatedAt: T0,
    ...patch
  };
}

function verifiedAccess(projectId: string | undefined): PlatformObjectSetAccessRequest {
  return {
    organizationId: "org-simulation-test",
    spaceId: "space-simulation-test",
    ...(projectId ? { projectId } : {}),
    principal: {
      id: "user-one",
      roles: ["operator"],
      source: "verified_session"
    }
  };
}

function savedObjectSetResponse(
  patch: Partial<PlatformSavedObjectSetResponse> = {}
): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: T1,
    objectSet: {
      objectSetId: "saved-set-one",
      sourceObjectSetId: "object-set-one",
      name: "Saved set",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "simulation-sandbox",
      query: {
        objectTypeId: "pipeline_node",
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "simulation-sandbox"
      },
      objectTypeId: "pipeline_node",
      total: 2,
      objectIds: ["node-one", "node-two"],
      objectIdsTotal: 2,
      objectIdsTotalMode: "exact",
      objectIdsHasMore: false,
      membershipVersion: "membership-v1",
      lineageVersion: "lineage-v1",
      savedAt: T0,
      updatedAt: T1
    },
    records: [],
    ...patch
  };
}
