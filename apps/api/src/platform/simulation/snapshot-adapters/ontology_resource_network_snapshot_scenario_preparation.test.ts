import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectProperties,
  PlatformObjectRecord,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type { SimulationScenario } from "#shared/simulation";
import { prepareOntologyResourceNetworkSnapshotForScenario } from "./ontology_resource_network_snapshot_scenario_preparation.js";

const T0 = "2026-06-26T00:00:00.000Z";

describe("ontology resource network snapshot scenario preparation", () => {
  it("prepares a configured simulation scenario through the resource-network snapshot pipeline", async () => {
    const calls = { objects: 0, ontology: 0 };
    const result = await prepareOntologyResourceNetworkSnapshotForScenario(scenarioFixture(), {
      actor: "planner-one",
      frozenAt: T0,
      objectSetAccess: {
        organizationId: "org-simulation-test",
        spaceId: "space-simulation-test",
        projectId: "project-town",
        principal: { id: "planner-one", roles: ["planner"], source: "verified_session" }
      },
      materializer: services(calls, [
        record("TownDistrict", "downtown", {
          districtId: "downtown",
          stock: { water: 2 }
        })
      ]),
      runId: "run-town-one"
    });

    assert.equal(calls.objects, 1);
    assert.equal(calls.ontology, 1);
    assert.equal(result.kind, "ontology_resource_network_snapshot_scenario_preparation");
    assert.equal(result.scenarioId, "scenario-town-one");
    assert.equal(result.status, "ready");
    assert.deepEqual(result.configurationDiagnostics, []);
    assert.equal(result.preparation?.status, "ready");
    assert.equal(result.preparation?.snapshot.snapshotId, "ontology-resource-network-snapshot:run-town-one:membership-v1");
    assert.deepEqual(result.preparation?.readiness.summary, {
      demandCount: 0,
      ignoredRecordCount: 0,
      regionCount: 1,
      routeCount: 0,
      sourceObjectCount: 1
    });
  });

  it("blocks misconfigured scenarios before reading real-layer services", async () => {
    const calls = { objects: 0, ontology: 0 };
    const result = await prepareOntologyResourceNetworkSnapshotForScenario({
      ...scenarioFixture(),
      parameters: {},
      savedObjectSetId: undefined
    }, {
      materializer: services(calls, [])
    });

    assert.equal(calls.objects, 0);
    assert.equal(calls.ontology, 0);
    assert.deepEqual(result, {
      configurationDiagnostics: [
        {
          code: "missing_mapping_parameter",
          message: "resourceNetworkSnapshotMapping parameter must be an object.",
          path: "parameters.resourceNetworkSnapshotMapping",
          severity: "error"
        },
        {
          code: "missing_saved_object_set_id",
          message: "Simulation scenario must reference savedObjectSetId before preparing a resource-network snapshot.",
          path: "savedObjectSetId",
          severity: "error"
        }
      ],
      kind: "ontology_resource_network_snapshot_scenario_preparation",
      scenarioId: "scenario-town-one",
      status: "configuration_blocked"
    });
  });
});

function services(calls: { objects: number; ontology: number }, records: PlatformObjectRecord[]) {
  return {
    objects: {
      async getSavedObjectSet() {
        calls.objects += 1;
        return savedObjectSetResponse(records);
      }
    },
    ontology: {
      registry() {
        calls.ontology += 1;
        return ontologyFixture();
      }
    }
  };
}

function scenarioFixture(patch: Partial<SimulationScenario> = {}): SimulationScenario {
  return {
    allowedActionTypeIds: [],
    createdAt: T0,
    isolation: {
      externalWrites: "proposal_only",
      mode: "detached",
      snapshotPolicy: "none"
    },
    name: "Town scenario",
    parameters: {
      resourceNetworkSnapshotMapping: {
        demands: {
          amountProperty: "dailyNeed",
          objectTypeIds: ["TownDemand"],
          regionIdProperty: "districtId",
          resourceIdProperty: "resourceId"
        },
        regions: {
          idProperty: "districtId",
          inventoryProperty: "stock",
          objectTypeIds: ["TownDistrict"]
        },
        routes: {
          fromRegionIdProperty: "fromDistrictId",
          objectTypeIds: ["TownRoute"],
          resourceIdProperty: "resourceId",
          toRegionIdProperty: "toDistrictId"
        }
      }
    },
    profile: "custom",
    organizationId: "org-simulation-test",
    projectId: "project-town",
    resourceId: "town-draft",
    resourceType: "simulation-sandbox",
    savedObjectSetId: "saved-town-one",
    scenarioId: "scenario-town-one",
    spaceId: "space-simulation-test",
    status: "draft",
    updatedAt: T0,
    ...patch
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
      objectType("TownDistrict"),
      objectType("TownRoute"),
      objectType("TownDemand")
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
