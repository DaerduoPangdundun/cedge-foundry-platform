import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectService } from "../core/runtime/platform_runtime_services.js";
import type { SimulationSnapshotMaterializeInput } from "../platform/simulation/simulation_adapters.js";
import { createPlatformSimulationService } from "../platform/simulation/platform_simulation.js";
import { createTownResourceNetworkTickRunner } from "../platform/simulation/rule-runners/town_resource_network_tick_runner.js";
import {
  authService,
  type JsonObject,
  projectService,
  simulationServiceSpy,
  withSimulationApi
} from "./simulation_worker_closed_loop_test_helpers.js";

describe("simulation town bootstrap routes", () => {
  it("passes ObjectSet source metadata through town bootstrap snapshot materialization", async () => {
    const materializeCalls: SimulationSnapshotMaterializeInput[] = [];
    const simulation = createPlatformSimulationService({
      adapters: {
        snapshotMaterializer: {
          mode: "object_set",
          async materialize(input) {
            materializeCalls.push(input);
            return {
              ...(input.snapshot ?? {}),
              sourceSavedObjectSetId: input.snapshot?.sourceSavedObjectSetId ?? input.scenario.savedObjectSetId,
              objectCount: 42,
              linkCount: 7,
              frozenAt: "2026-06-29T00:00:00.000Z",
              lineage: {
                source: "saved_object_set",
                bootstrapSource: input.snapshot?.lineage?.source,
                scenarioId: input.scenario.scenarioId,
                runId: input.runId
              }
            };
          }
        },
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await withSimulationApi(async ({ request }) => {
      const bootstrap = await request("/api/simulations/town-bootstrap?projectId=project-one&resourceType=simulation-sandbox", {
        method: "POST",
        body: {
          ontologyVersion: "ontology-town-v1",
          runId: "town-object-run",
          savedObjectSetId: "saved-town-residents",
          scenarioId: "town-object-scenario",
          snapshotId: "town-object-snapshot"
        }
      });

      assert.equal(bootstrap.status, 200);
      assert.equal(materializeCalls.length, 1);
      assert.equal(materializeCalls[0]?.scenario.savedObjectSetId, "saved-town-residents");
      assert.equal(materializeCalls[0]?.scenario.ontologyVersion, "ontology-town-v1");
      assert.equal(materializeCalls[0]?.snapshot?.sourceSavedObjectSetId, "saved-town-residents");
      assert.equal(materializeCalls[0]?.snapshot?.snapshotId, "town-object-snapshot");
      assert.equal(materializeCalls[0]?.objectSetAccess?.mode, "use");
      assert.equal(materializeCalls[0]?.objectSetAccess?.projectId, "project-one");
      assert.equal(materializeCalls[0]?.objectSetAccess?.resourceType, "simulation-sandbox");
      assert.equal(materializeCalls[0]?.objectSetAccess?.principal?.id, "member_user");

      const scenario = ((bootstrap.body.scenario as JsonObject).scenario as JsonObject);
      assert.equal(scenario.savedObjectSetId, "saved-town-residents");
      assert.equal(scenario.ontologyVersion, "ontology-town-v1");
      const run = ((bootstrap.body.run as JsonObject).run as JsonObject);
      const snapshot = run.snapshot as JsonObject;
      assert.equal(snapshot.sourceSavedObjectSetId, "saved-town-residents");
      assert.equal(snapshot.objectCount, 42);
      assert.equal(snapshot.ontologyVersion, "ontology-town-v1");
      assert.equal(((snapshot.lineage as JsonObject).source), "saved_object_set");
      assert.equal(((run.parameters as JsonObject).sourceSavedObjectSetId), "saved-town-residents");
    }, {
      simulation,
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });

  it("rejects strict town bootstrap when the ontology draft is only partially ready", async () => {
    const simulationSpy = simulationServiceSpy();

    await withSimulationApi(async ({ request }) => {
      const bootstrap = await request("/api/simulations/town-bootstrap?projectId=project-one", {
        method: "POST",
        body: {
          requireReady: true,
          savedObjectSetId: "saved-town-missing-object-service"
        }
      });

      assert.equal(bootstrap.status, 409);
      assert.equal(
        bootstrap.body.error,
        "simulation town bootstrap draft is not ready"
      );
      assert.deepEqual(simulationSpy.calls, []);
    }, {
      simulation: simulationSpy.service,
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });

  it("rejects bootstrap-only fields on town draft preview requests", async () => {
    const simulationSpy = simulationServiceSpy();

    await withSimulationApi(async ({ request }) => {
      const preview = await request("/api/simulations/town-draft/preview?projectId=project-one", {
        method: "POST",
        body: {
          requireReady: true
        }
      });

      assert.equal(preview.status, 400);
      assert.equal(preview.body.error, "invalid request body");
      assert.deepEqual(simulationSpy.calls, []);
    }, {
      simulation: simulationSpy.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("previews a town ontology draft from saved ObjectSet records without creating ledger rows", async () => {
    const objectSetReads: JsonObject[] = [];
    const objects: Pick<PlatformObjectService, "getSavedObjectSet"> = {
      async getSavedObjectSet(objectSetId, access) {
        objectSetReads.push({
          objectSetId,
          mode: access?.mode,
          principalId: access?.principal?.id,
          projectId: access?.projectId
        });
        return {
          ok: true,
          kind: "saved_object_set",
          generatedAt: "2026-06-29T00:00:00.000Z",
          objectSet: {
            objectSetId,
            sourceObjectSetId: "object-set-town-preview",
            name: "Town preview",
            projectId: "project-one",
            query: { projectId: "project-one" },
            total: 4,
            objectIds: ["resident-preview", "region-harbor", "region-hills", "route-harbor-hills-food"],
            objectIdsTotal: 4,
            membershipVersion: "membership-town-preview-v1",
            savedAt: "2026-06-29T00:00:00.000Z",
            updatedAt: "2026-06-29T00:00:00.000Z"
          },
          records: [{
            objectTypeId: "ontology:town.worker",
            objectId: "resident-preview",
            displayName: "Preview Worker",
            properties: {
              currentRegionId: "harbor",
              health: 0.8,
              kind: "worker"
            }
          }, {
            objectTypeId: "ontology:town.region",
            objectId: "region-harbor",
            displayName: "Harbor District",
            properties: {
              initialInventory: { food: 9, water: 12 },
              regionId: "harbor"
            }
          }, {
            objectTypeId: "ontology:town.region",
            objectId: "region-hills",
            displayName: "Hill District",
            properties: {
              demands: [{
                amount: 4,
                id: "hills-food",
                priority: 7,
                resourceId: "food"
              }],
              regionId: "hills"
            }
          }, {
            objectTypeId: "ontology:town.route",
            objectId: "route-harbor-hills-food",
            properties: {
              capacity: 5,
              fromRegionId: "harbor",
              resourceId: "food",
              routeId: "harbor-hills-food",
              toRegionId: "hills"
            }
          }]
        };
      }
    };
    const simulationSpy = simulationServiceSpy();

    await withSimulationApi(async ({ request }) => {
      const preview = await request("/api/simulations/town-draft/preview?projectId=project-one", {
        method: "POST",
        body: {
          ontologyVersion: "ontology-town-v1",
          savedObjectSetId: "saved-town-preview"
        }
      });

      assert.equal(preview.status, 200);
      assert.equal(preview.body.kind, "simulation_town_draft_preview");
      assert.deepEqual(simulationSpy.calls, []);
      assert.deepEqual(objectSetReads, [{
        objectSetId: "saved-town-preview",
        mode: "use",
        principalId: "member_user",
        projectId: "project-one"
      }]);
      const draft = preview.body.draft as JsonObject;
      assert.equal((draft.lineage as JsonObject).residentSource, "saved_object_set");
      assert.equal((draft.lineage as JsonObject).resourceNetworkSource, "saved_object_set");
      assert.deepEqual(draft.summary, {
        demandCount: 1,
        regionCount: 2,
        residentCount: 1,
        routeCount: 1,
        sourceObjectCount: 4
      });
      assert.deepEqual(draft.mapping, {
        demandCandidateCount: 0,
        demandDroppedCount: 0,
        demandMappedCount: 0,
        regionCandidateCount: 2,
        regionDroppedCount: 0,
        regionMappedCount: 2,
        residentCandidateCount: 1,
        residentDroppedCount: 0,
        residentMappedCount: 1,
        routeCandidateCount: 1,
        routeDroppedCount: 0,
        routeMappedCount: 1,
        sourceObjectCount: 4
      });
      assert.deepEqual(draft.readiness, {
        status: "ready",
        canBootstrap: true,
        issues: []
      });
      const residents = draft.residents as JsonObject[];
      assert.equal(residents[0]?.id, "resident-preview");
      const network = draft.resourceNetwork as JsonObject;
      assert.deepEqual((network.regions as JsonObject[]).map((region) => region.id), ["harbor", "hills"]);
      assert.equal((network.routes as JsonObject[])[0]?.id, "harbor-hills-food");
    }, {
      simulation: simulationSpy.service,
      objects,
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });

  it("derives town residents from saved ObjectSet records during bootstrap", async () => {
    const objectSetReads: JsonObject[] = [];
    const objects: Pick<PlatformObjectService, "getSavedObjectSet"> = {
      async getSavedObjectSet(objectSetId, access) {
        objectSetReads.push({
          objectSetId,
          mode: access?.mode,
          principalId: access?.principal?.id,
          projectId: access?.projectId
        });
        return {
          ok: true,
          kind: "saved_object_set",
          generatedAt: "2026-06-29T00:00:00.000Z",
          objectSet: {
            objectSetId,
            sourceObjectSetId: "object-set-town-residents",
            name: "Town residents",
            projectId: "project-one",
            query: { objectTypeId: "ontology:town.resident", projectId: "project-one" },
            objectTypeId: "ontology:town.resident",
            total: 6,
            objectIds: ["resident-ivy", "resident-omar", "region-harbor", "region-hills", "route-harbor-hills-food", "demand-harbor-water"],
            objectIdsTotal: 6,
            membershipVersion: "membership-town-residents-v1",
            savedAt: "2026-06-29T00:00:00.000Z",
            updatedAt: "2026-06-29T00:00:00.000Z"
          },
          records: [{
            objectTypeId: "ontology:town.worker",
            objectId: "resident-ivy",
            displayName: "Ivy Worker",
            properties: {
              behaviorSeed: 101,
              cohortId: "cohort-factory-workers",
              currentRegionId: "market-core",
              health: 82,
              homeRegionId: "north-homes",
              householdId: "household-ivy",
              kind: "worker",
              mobility: 0.76,
              routinePhase: "work",
              serviceNeed: 0.52,
              stress: 0.49,
              tags: ["night-shift"],
              workRegionId: "market-core"
            }
          }, {
            objectTypeId: "ontology:town.elder",
            objectId: "resident-omar",
            displayName: "Omar Elder",
            properties: {
              careNeed: 0.8,
              cohort: "cohort-care-priority",
              districtId: "south-homes",
              health: 0.64,
              householdBudgetPressure: 0.58,
              identityReadiness: "partial",
              kind: "elder",
              mobility: 0.35,
              routinePhase: "service",
              stressScore: 73
            }
          }, {
            objectTypeId: "ontology:town.region",
            objectId: "region-harbor",
            displayName: "Harbor District",
            properties: {
              initialInventory: { food: 9, water: 12 },
              regionId: "harbor"
            }
          }, {
            objectTypeId: "ontology:town.region",
            objectId: "region-hills",
            displayName: "Hill District",
            properties: {
              demands: [{
                amount: 4,
                id: "hills-food",
                priority: 7,
                resourceId: "food"
              }],
              inventory: { labor: 6 },
              regionId: "hills"
            }
          }, {
            objectTypeId: "ontology:town.route",
            objectId: "route-harbor-hills-food",
            properties: {
              capacity: 5,
              fromRegionId: "harbor",
              resourceId: "food",
              routeId: "harbor-hills-food",
              toRegionId: "hills"
            }
          }, {
            objectTypeId: "ontology:town.demand",
            objectId: "demand-harbor-water",
            properties: {
              amount: 3,
              priority: 5,
              regionId: "harbor",
              resourceId: "water"
            }
          }]
        };
      }
    };
    const simulation = createPlatformSimulationService({
      adapters: {
        tickRunner: createTownResourceNetworkTickRunner()
      }
    });

    await withSimulationApi(async ({ request }) => {
      const bootstrap = await request("/api/simulations/town-bootstrap?projectId=project-one", {
        method: "POST",
        body: {
          savedObjectSetId: "saved-town-residents"
        }
      });

      assert.equal(bootstrap.status, 200);
      assert.deepEqual(objectSetReads, [{
        objectSetId: "saved-town-residents",
        mode: "use",
        principalId: "member_user",
        projectId: "project-one"
      }]);
      const run = ((bootstrap.body.run as JsonObject).run as JsonObject);
      const ontologyDraft = (run.parameters as JsonObject).townOntologyDraft as JsonObject;
      assert.equal(ontologyDraft.source, "saved_object_set");
      assert.equal(ontologyDraft.sourceSavedObjectSetId, "saved-town-residents");
      assert.equal(ontologyDraft.residentSource, "saved_object_set");
      assert.equal(ontologyDraft.resourceNetworkSource, "saved_object_set");
      assert.equal(ontologyDraft.demandCount, 2);
      assert.equal(ontologyDraft.regionCount, 2);
      assert.equal(ontologyDraft.residentCount, 2);
      assert.equal(ontologyDraft.routeCount, 1);
      assert.equal(ontologyDraft.sourceObjectCount, 6);
      assert.deepEqual(ontologyDraft.mapping, {
        demandCandidateCount: 1,
        demandDroppedCount: 0,
        demandMappedCount: 1,
        regionCandidateCount: 2,
        regionDroppedCount: 0,
        regionMappedCount: 2,
        residentCandidateCount: 2,
        residentDroppedCount: 0,
        residentMappedCount: 2,
        routeCandidateCount: 1,
        routeDroppedCount: 0,
        routeMappedCount: 1,
        sourceObjectCount: 6
      });
      assert.deepEqual(ontologyDraft.readiness, {
        status: "ready",
        canBootstrap: true,
        issues: []
      });
      const residents = (((run.parameters as JsonObject).townResidentBehavior as JsonObject).residents as JsonObject[]);
      assert.equal(residents.length, 2);
      assert.equal(residents[0]?.id, "resident-ivy");
      assert.equal(residents[0]?.label, "Ivy Worker");
      assert.equal(residents[0]?.health, 0.82);
      assert.equal(residents[0]?.cohortId, "cohort-factory-workers");
      assert.equal(residents[1]?.id, "resident-omar");
      assert.equal(residents[1]?.cohortId, "cohort-care-priority");
      assert.equal(residents[1]?.stress, 0.73);

      const residentState = await request(`/api/simulation-runs/${run.runId}/state?projectId=project-one&objectTypeId=town_resident`);
      assert.equal(residentState.status, 200);
      const rows = residentState.body.items as JsonObject[];
      assert.equal(rows.length, 2);
      assert.equal((rows.find((row) => row.objectId === "resident-ivy")?.state as JsonObject).label, "Ivy Worker");
      assert.equal((rows.find((row) => row.objectId === "resident-omar")?.state as JsonObject).behaviorIntent, "review_identity");
    }, {
      simulation,
      objects,
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });
});
