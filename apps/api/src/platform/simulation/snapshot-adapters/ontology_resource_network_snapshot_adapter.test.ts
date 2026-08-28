import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectProperties,
  PlatformObjectRecord,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import {
  buildOntologyResourceNetworkSnapshotDraft,
  evaluateOntologyResourceNetworkSnapshotReadiness,
  materializeOntologyResourceNetworkSnapshotDraft,
  ontologyResourceNetworkSnapshotReferenceFromDraft,
  type OntologyResourceNetworkSnapshotMapping
} from "./ontology_resource_network_snapshot_adapter.js";

const T0 = "2026-06-26T00:00:00.000Z";

describe("ontology resource network snapshot adapter", () => {
  it("materializes a draft from scoped saved ObjectSet and ontology services", async () => {
    const objectCalls: Array<{
      access?: PlatformObjectSetAccessRequest;
      objectSetId: string;
      options?: { objectIdsLimit?: number };
    }> = [];
    const registryScopes: unknown[] = [];

    const draft = await materializeOntologyResourceNetworkSnapshotDraft({
      mapping: mappingFixture(),
      objectSetAccess: {
        organizationId: "org-simulation-test",
        spaceId: "space-simulation-test",
        projectId: "project-town",
        principal: {
          id: "planner-one",
          roles: ["planner"],
          source: "verified_session"
        }
      },
      savedObjectSetId: "saved-town-one",
      scope: {
        projectId: "project-town",
        resourceId: "town-draft",
        resourceType: "simulation-sandbox"
      }
    }, {
      objectIdsLimit: 250,
      objects: {
        async getSavedObjectSet(objectSetId, access, options) {
          objectCalls.push({ access, objectSetId, options });
          return savedObjectSetResponse([
            record("CityRegion", "downtown", {
              initialInventory: { water: 2 },
              regionId: "downtown"
            })
          ]);
        }
      },
      ontology: {
        registry(scope) {
          registryScopes.push(scope);
          return ontologyFixture();
        }
      }
    });

    assert.deepEqual(objectCalls, [
      {
        access: {
          organizationId: "org-simulation-test",
          spaceId: "space-simulation-test",
          mode: "use",
          principal: {
            id: "planner-one",
            roles: ["planner"],
            source: "verified_session"
          },
          projectId: "project-town",
          scope: "project",
          resourceId: "town-draft",
          resourceType: "simulation-sandbox"
        },
        objectSetId: "saved-town-one",
        options: {
          objectIdsLimit: 250
        }
      }
    ]);
    assert.deepEqual(registryScopes, [
      {
        projectId: "project-town",
        resourceId: "town-draft",
        resourceType: "simulation-sandbox",
        scope: "project"
      }
    ]);
    assert.deepEqual(draft.summary, {
      demandCount: 0,
      ignoredRecordCount: 0,
      regionCount: 1,
      routeCount: 0,
      sourceObjectCount: 1
    });
  });

  it("builds a resource-network regional scenario draft from saved ObjectSet records", () => {
    const draft = buildOntologyResourceNetworkSnapshotDraft({
      mapping: mappingFixture(),
      ontology: ontologyFixture(),
      savedObjectSet: savedObjectSetResponse([
        record("CityRegion", "depot", {
          initialInventory: { food: 4 },
          label: "Food Depot",
          regionId: "depot"
        }),
        record("CityRegion", "downtown", {
          activities: [
            {
              capacity: 0,
              id: "shelter",
              outputs: { food: 0 }
            }
          ],
          initialInventory: { food: 0 },
          label: "Downtown",
          regionId: "downtown"
        }),
        record("CityRoute", "food-corridor", {
          capacity: 4,
          fromRegionId: "depot",
          resourceId: "food",
          routeId: "food-corridor",
          toRegionId: "downtown"
        }),
        record("CityDemand", "downtown-food", {
          amount: 4,
          demandId: "downtown-food",
          priority: 10,
          regionId: "downtown",
          resourceId: "food"
        }),
        record("ObservationNote", "note-one", { body: "not part of the simulation mapping" })
      ])
    });

    assert.equal(draft.kind, "ontology_resource_network_snapshot_draft");
    assert.equal(draft.ontologyVersion, "test-ontology");
    assert.equal(draft.sourceSavedObjectSetId, "saved-town-one");
    assert.deepEqual(draft.diagnostics, []);
    assert.deepEqual(draft.summary, {
      demandCount: 1,
      ignoredRecordCount: 1,
      regionCount: 2,
      routeCount: 1,
      sourceObjectCount: 5
    });
    assert.deepEqual(draft.lineage, {
      membershipVersion: "membership-v1",
      objectIdsTotal: 5,
      objectTypeId: "mixed-town-object",
      savedAt: T0,
      sourceObjectSetId: "object-set-town-one",
      updatedAt: T0
    });
    assert.deepEqual(draft.scenario, {
      kind: "resource_network_regional_scenario",
      regions: [
        {
          activities: [],
          demands: [],
          id: "depot",
          initialInventory: { food: 4 },
          label: "Food Depot"
        },
        {
          activities: [
            {
              capacity: 0,
              id: "shelter",
              outputs: { food: 0 }
            }
          ],
          demands: [
            {
              amount: 4,
              id: "downtown-food",
              priority: 10,
              resourceId: "food"
            }
          ],
          id: "downtown",
          initialInventory: { food: 0 },
          label: "Downtown"
        }
      ],
      routes: [
        {
          capacity: 4,
          fromRegionId: "depot",
          id: "food-corridor",
          resourceId: "food",
          toRegionId: "downtown"
        }
      ]
    });
  });

  it("summarizes the draft into simulation snapshot lineage without embedding source records", () => {
    const draft = buildOntologyResourceNetworkSnapshotDraft({
      mapping: mappingFixture(),
      ontology: ontologyFixture(),
      savedObjectSet: savedObjectSetResponse([
        record("CityRegion", "downtown", {
          initialInventory: { water: 0 },
          label: "Downtown",
          regionId: "downtown"
        }),
        record("CityDemand", "ghost-water", {
          amount: 3,
          demandId: "ghost-water",
          regionId: "missing-region",
          resourceId: "water"
        })
      ])
    });

    const snapshot = ontologyResourceNetworkSnapshotReferenceFromDraft({
      actor: "planner-one",
      draft,
      frozenAt: T0,
      runId: "run-town-one",
      scenarioId: "scenario-town-one",
      scope: {
        projectId: "project-town",
        resourceId: "town-draft",
        resourceType: "simulation-sandbox"
      }
    });

    assert.deepEqual(snapshot, {
      frozenAt: T0,
      objectCount: 2,
      ontologyVersion: "test-ontology",
      snapshotId: "ontology-resource-network-snapshot:run-town-one:membership-v1",
      sourceSavedObjectSetId: "saved-town-one",
      lineage: {
        diagnosticCodes: ["demand_region_not_found"],
        diagnosticCount: 1,
        diagnosticErrorCount: 1,
        diagnosticWarningCount: 0,
        generatedBy: "planner-one",
        membershipVersion: "membership-v1",
        objectIdsTotal: 2,
        objectTypeId: "mixed-town-object",
        runId: "run-town-one",
        savedAt: T0,
        savedObjectSetId: "saved-town-one",
        scenarioId: "scenario-town-one",
        scenarioKind: "resource_network_regional_scenario",
        scope: {
          projectId: "project-town",
          resourceId: "town-draft",
          resourceType: "simulation-sandbox"
        },
        source: "ontology_resource_network_snapshot_draft",
        sourceObjectSetId: "object-set-town-one",
        summary: {
          demandCount: 0,
          ignoredRecordCount: 0,
          regionCount: 1,
          routeCount: 0,
          sourceObjectCount: 2
        },
        updatedAt: T0
      }
    });

    const lineageJson = JSON.stringify(snapshot.lineage);
    assert.equal(lineageJson.includes("records"), false);
    assert.equal(lineageJson.includes("regions"), false);
    assert.equal(lineageJson.includes("Downtown"), false);
  });

  it("marks warning-only resource-network drafts ready", () => {
    const draft = buildOntologyResourceNetworkSnapshotDraft({
      mapping: mappingFixture(),
      ontology: ontologyFixture(),
      savedObjectSet: savedObjectSetResponse([
        record("CityRegion", "downtown", {
          initialInventory: "not-an-inventory",
          regionId: "downtown"
        })
      ])
    });

    assert.deepEqual(draft.diagnostics, [
      {
        code: "invalid_region_inventory",
        message: "Region 'downtown' inventory property 'initialInventory' is not a numeric object.",
        objectTypeId: "CityRegion",
        recordId: "downtown",
        severity: "warning"
      }
    ]);
    assert.deepEqual(evaluateOntologyResourceNetworkSnapshotReadiness(draft), {
      errorCount: 0,
      reasons: [],
      status: "ready",
      summary: {
        demandCount: 0,
        ignoredRecordCount: 0,
        regionCount: 1,
        routeCount: 0,
        sourceObjectCount: 1
      },
      warningCount: 1
    });
  });

  it("keeps broken real-layer references in diagnostics and out of the scenario", () => {
    const draft = buildOntologyResourceNetworkSnapshotDraft({
      mapping: mappingFixture(),
      ontology: ontologyFixture(),
      savedObjectSet: savedObjectSetResponse([
        record("CityRegion", "downtown", {
          initialInventory: { water: 0 },
          regionId: "downtown"
        }),
        record("CityDemand", "ghost-water", {
          amount: 3,
          demandId: "ghost-water",
          regionId: "missing-region",
          resourceId: "water"
        }),
        record("CityRoute", "ghost-route", {
          capacity: 3,
          fromRegionId: "downtown",
          resourceId: "water",
          toRegionId: "missing-region"
        })
      ])
    });

    assert.deepEqual(draft.diagnostics, [
      {
        code: "demand_region_not_found",
        message: "Demand 'ghost-water' references unknown region 'missing-region'.",
        objectTypeId: "CityDemand",
        recordId: "ghost-water",
        severity: "error"
      },
      {
        code: "route_region_not_found",
        message: "Route 'ghost-route' references unknown region 'missing-region'.",
        objectTypeId: "CityRoute",
        recordId: "ghost-route",
        severity: "error"
      }
    ]);
    assert.equal(draft.summary.demandCount, 0);
    assert.equal(draft.summary.routeCount, 0);
    assert.deepEqual(draft.scenario.regions[0]?.demands, []);
    assert.deepEqual(draft.scenario.routes, []);
    assert.deepEqual(evaluateOntologyResourceNetworkSnapshotReadiness(draft), {
      errorCount: 2,
      reasons: ["diagnostic_errors"],
      status: "blocked",
      summary: {
        demandCount: 0,
        ignoredRecordCount: 0,
        regionCount: 1,
        routeCount: 0,
        sourceObjectCount: 3
      },
      warningCount: 0
    });
  });

  it("blocks drafts with no regions before they reach a simulation run", () => {
    const draft = buildOntologyResourceNetworkSnapshotDraft({
      mapping: mappingFixture(),
      ontology: ontologyFixture(),
      savedObjectSet: savedObjectSetResponse([
        record("ObservationNote", "note-one", { body: "not part of the resource network" })
      ])
    });

    assert.deepEqual(evaluateOntologyResourceNetworkSnapshotReadiness(draft), {
      errorCount: 0,
      reasons: ["no_regions"],
      status: "blocked",
      summary: {
        demandCount: 0,
        ignoredRecordCount: 1,
        regionCount: 0,
        routeCount: 0,
        sourceObjectCount: 1
      },
      warningCount: 0
    });
  });
});

function mappingFixture(): OntologyResourceNetworkSnapshotMapping {
  return {
    demands: { objectTypeIds: ["CityDemand"] },
    regions: { objectTypeIds: ["CityRegion"] },
    routes: { objectTypeIds: ["CityRoute"] }
  };
}

function ontologyFixture(): OntologyRegistryResponse {
  return {
    configuration: {
      configured: true,
      files: [],
      mode: "configured_overlay",
      root: "test",
      validation: {
        errors: [],
        ok: true,
        warnings: []
      }
    },
    dataSources: [],
    gaps: [],
    generatedAt: T0,
    governance: {
      approvalRequiredForChanges: false,
      configurable: true,
      graphDatabase: false,
      notes: [],
      versionedDefinitions: true
    },
    kind: "ontology_registry",
    links: [],
    nextActions: [],
    objectTypes: [
      objectType("CityRegion"),
      objectType("CityRoute"),
      objectType("CityDemand")
    ],
    ok: true,
    sourceMappings: [],
    queryPatterns: [],
    summary: {
      dataSources: 0,
      implementedLinks: 0,
      linkTypes: 0,
      nodeTypes: 3,
      queryPatterns: 0,
      sampleNodes: 0
    },
    version: "test-ontology"
  };
}

function objectType(id: string): OntologyObjectTypeDefinition {
  return {
    category: "simulation",
    dataSources: [],
    description: id,
    displayField: "displayName",
    id,
    label: id,
    primaryKey: "objectId",
    properties: [],
    tools: []
  };
}

function savedObjectSetResponse(records: PlatformObjectRecord[]): PlatformSavedObjectSetResponse {
  return {
    generatedAt: T0,
    kind: "saved_object_set",
    objectSet: {
      membershipVersion: "membership-v1",
      name: "Town snapshot",
      objectIds: records.map((item) => item.objectId),
      objectIdsTotal: records.length,
      objectSetId: "saved-town-one",
      objectTypeId: "mixed-town-object",
      query: {
        objectTypeId: "mixed-town-object"
      },
      savedAt: T0,
      sourceObjectSetId: "object-set-town-one",
      total: records.length,
      updatedAt: T0
    },
    ok: true,
    records
  };
}

function record(
  objectTypeId: string,
  objectId: string,
  properties: PlatformObjectProperties
): PlatformObjectRecord {
  return {
    objectId,
    objectTypeId,
    properties
  };
}
