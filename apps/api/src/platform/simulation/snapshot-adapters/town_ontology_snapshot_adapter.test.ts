import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_object_services.js";
import {
  materializeTownOntologySimulationDraft,
  townResidentsFromObjectRecords
} from "./town_ontology_snapshot_adapter.js";

describe("town ontology simulation snapshot adapter", () => {
  it("maps saved ObjectSet records into town resident behavior draft inputs", async () => {
    const reads: Array<Record<string, unknown>> = [];
    const objects: Pick<PlatformObjectService, "getSavedObjectSet"> = {
      async getSavedObjectSet(objectSetId, access, options) {
        reads.push({
          objectSetId,
          mode: access?.mode,
          objectIdsLimit: options?.objectIdsLimit,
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
            query: { objectTypeId: "ontology:town.resident" },
            objectTypeId: "ontology:town.resident",
            total: 2,
            objectIds: ["resident-ivy", "resident-omar"],
            objectIdsTotal: 2,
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
              activities: [{
                capacity: 3,
                id: "harbor-market",
                inputs: { labor: 1 },
                outputs: { food: 2 }
              }],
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

    const draft = await materializeTownOntologySimulationDraft({
      objectSetAccess: { mode: "use", projectId: "project-one" },
      objects,
      ontologyVersion: "ontology-town-v1",
      savedObjectSetId: "saved-town-residents"
    });

    assert.deepEqual(reads, [{
      objectSetId: "saved-town-residents",
      mode: "use",
      objectIdsLimit: 500,
      projectId: "project-one"
    }]);
    assert.equal(draft.lineage.source, "saved_object_set");
    assert.equal(draft.lineage.sourceSavedObjectSetId, "saved-town-residents");
    assert.equal(draft.lineage.ontologyVersion, "ontology-town-v1");
    assert.equal(draft.lineage.residentSource, "saved_object_set");
    assert.equal(draft.lineage.resourceNetworkSource, "saved_object_set");
    assert.equal(draft.resourceNetworkScenario.regions.length, 2);
    assert.equal(draft.resourceNetworkScenario.routes.length, 1);
    assert.equal(draft.resourceNetworkScenario.regions[0]?.id, "harbor");
    assert.equal(draft.resourceNetworkScenario.regions[1]?.demands[0]?.id, "hills-food");
    assert.equal(draft.summary.demandCount, 2);
    assert.equal(draft.summary.regionCount, 2);
    assert.equal(draft.summary.residentCount, 2);
    assert.equal(draft.summary.routeCount, 1);
    assert.equal(draft.summary.sourceObjectCount, 6);
    assert.deepEqual(draft.mapping, {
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
    assert.deepEqual(draft.readiness, {
      status: "ready",
      canBootstrap: true,
      issues: []
    });
    assert.equal(draft.residents[0]?.id, "resident-ivy");
    assert.equal(draft.residents[0]?.health, 0.82);
    assert.equal(draft.residents[0]?.traits?.tags?.includes("worker"), true);
    assert.equal(draft.residents[1]?.id, "resident-omar");
    assert.equal(draft.residents[1]?.stress, 0.73);
    assert.equal(draft.residents[1]?.identityReadiness, "partial");
  });

  it("audits partially mapped ObjectSet records before falling back or bootstrapping", async () => {
    const objects: Pick<PlatformObjectService, "getSavedObjectSet"> = {
      async getSavedObjectSet(objectSetId) {
        return {
          ok: true,
          kind: "saved_object_set",
          generatedAt: "2026-06-29T00:00:00.000Z",
          objectSet: {
            objectSetId,
            sourceObjectSetId: "object-set-town-partial",
            name: "Town partial",
            query: { objectTypeId: "ontology:town" },
            objectTypeId: "ontology:town",
            total: 3,
            objectIds: ["region-harbor", "route-missing-target", "demand-missing-region"],
            objectIdsTotal: 3,
            membershipVersion: "membership-town-partial-v1",
            savedAt: "2026-06-29T00:00:00.000Z",
            updatedAt: "2026-06-29T00:00:00.000Z"
          },
          records: [{
            objectTypeId: "ontology:town.region",
            objectId: "region-harbor",
            properties: {
              regionId: "harbor"
            }
          }, {
            objectTypeId: "ontology:town.route",
            objectId: "route-missing-target",
            properties: {
              capacity: 5,
              fromRegionId: "harbor",
              resourceId: "water",
              toRegionId: "missing-region"
            }
          }, {
            objectTypeId: "ontology:town.demand",
            objectId: "demand-missing-region",
            properties: {
              amount: 2,
              regionId: "missing-region",
              resourceId: "water"
            }
          }]
        };
      }
    };

    const draft = await materializeTownOntologySimulationDraft({
      objectSetAccess: { mode: "use", projectId: "project-one" },
      objects,
      savedObjectSetId: "saved-town-partial"
    });

    assert.equal(draft.lineage.source, "saved_object_set");
    assert.equal(draft.lineage.residentSource, "default_town_sandbox");
    assert.equal(draft.lineage.resourceNetworkSource, "saved_object_set");
    assert.equal(draft.summary.regionCount, 1);
    assert.equal(draft.summary.routeCount, 0);
    assert.deepEqual(draft.mapping, {
      demandCandidateCount: 1,
      demandDroppedCount: 1,
      demandMappedCount: 0,
      regionCandidateCount: 1,
      regionDroppedCount: 0,
      regionMappedCount: 1,
      residentCandidateCount: 0,
      residentDroppedCount: 0,
      residentMappedCount: 0,
      routeCandidateCount: 1,
      routeDroppedCount: 1,
      routeMappedCount: 0,
      sourceObjectCount: 3
    });
    assert.equal(draft.readiness.status, "partial");
    assert.equal(draft.readiness.canBootstrap, true);
    assert.deepEqual(draft.readiness.issues.map((issue) => issue.code), [
      "town_draft.default_residents",
      "town_draft.dropped_objects",
      "town_draft.no_routes",
      "town_draft.no_demands"
    ]);
  });

  it("falls back to the default town draft when ObjectSet materialization is unavailable", async () => {
    const draft = await materializeTownOntologySimulationDraft({
      ontologyVersion: "ontology-town-v1",
      savedObjectSetId: "saved-town-residents"
    });

    assert.equal(draft.lineage.source, "default_town_sandbox");
    assert.equal(draft.lineage.fallbackReason, "missing_object_service");
    assert.equal(draft.lineage.sourceSavedObjectSetId, "saved-town-residents");
    assert.equal(draft.summary.demandCount, 8);
    assert.equal(draft.summary.regionCount, 6);
    assert.equal(draft.summary.residentCount, 4);
    assert.equal(draft.summary.routeCount, 5);
    assert.equal(draft.summary.sourceObjectCount, 0);
    assert.equal(draft.mapping.sourceObjectCount, 0);
    assert.equal(draft.mapping.routeDroppedCount, 0);
    assert.equal(draft.readiness.status, "partial");
    assert.equal(draft.readiness.canBootstrap, true);
    assert.equal(draft.readiness.issues.some((issue) => issue.code === "town_draft.default_source"), true);
    assert.equal(draft.resourceNetworkScenario.regions[0]?.id, "north-homes");
    assert.equal(draft.residents[0]?.id, "resident-ada");
  });

  it("normalizes records without requiring the bootstrap route", () => {
    const residents = townResidentsFromObjectRecords([{
      objectTypeId: "ontology:town.artist",
      objectId: "resident-ratio",
      properties: {
        healthScore: 91,
        pressure: 125,
        traits: "alpha, beta"
      }
    }]);

    assert.equal(residents.length, 1);
    assert.equal(residents[0]?.kind, "artist");
    assert.equal(residents[0]?.health, 0.91);
    assert.equal(residents[0]?.stress, 1);
    assert.deepEqual(residents[0]?.traits?.tags, ["alpha", "beta", "artist"]);
  });
});
