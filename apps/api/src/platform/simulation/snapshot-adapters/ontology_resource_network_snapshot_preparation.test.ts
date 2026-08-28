import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectProperties,
  PlatformObjectRecord,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type { OntologyResourceNetworkSnapshotMapping } from "./ontology_resource_network_snapshot_adapter.js";
import { prepareOntologyResourceNetworkSnapshot } from "./ontology_resource_network_snapshot_preparation.js";

const T0 = "2026-06-26T00:00:00.000Z";

describe("ontology resource network snapshot preparation", () => {
  it("prepares a ready resource-network snapshot package", async () => {
    const preparation = await prepareOntologyResourceNetworkSnapshot({
      actor: "planner-one",
      frozenAt: T0,
      mapping: mappingFixture(),
      runId: "run-town-one",
      savedObjectSetId: "saved-town-one",
      scenarioId: "scenario-town-one",
      scope: {
        projectId: "project-town",
        resourceId: "town-draft",
        resourceType: "simulation-sandbox"
      }
    }, services([
      record("CityRegion", "downtown", {
        initialInventory: { water: 2 },
        regionId: "downtown"
      })
    ]));

    assert.equal(preparation.kind, "ontology_resource_network_snapshot_preparation");
    assert.equal(preparation.status, "ready");
    assert.deepEqual(preparation.readiness, {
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
      warningCount: 0
    });
    assert.equal(preparation.snapshot.sourceSavedObjectSetId, "saved-town-one");
    assert.equal(preparation.snapshot.snapshotId, "ontology-resource-network-snapshot:run-town-one:membership-v1");
    assert.equal(preparation.snapshot.ontologyVersion, "test-ontology");
    assert.deepEqual(preparation.snapshot.lineage?.summary, preparation.readiness.summary);
  });

  it("keeps blocked drafts auditable without pretending they are runnable", async () => {
    const preparation = await prepareOntologyResourceNetworkSnapshot({
      actor: "planner-one",
      frozenAt: T0,
      mapping: mappingFixture(),
      runId: "run-town-blocked",
      savedObjectSetId: "saved-town-one",
      scenarioId: "scenario-town-one"
    }, services([
      record("CityDemand", "ghost-water", {
        amount: 3,
        demandId: "ghost-water",
        regionId: "missing-region",
        resourceId: "water"
      })
    ]));

    assert.equal(preparation.status, "blocked");
    assert.deepEqual(preparation.readiness, {
      errorCount: 1,
      reasons: ["diagnostic_errors", "no_regions"],
      status: "blocked",
      summary: {
        demandCount: 0,
        ignoredRecordCount: 0,
        regionCount: 0,
        routeCount: 0,
        sourceObjectCount: 1
      },
      warningCount: 0
    });
    assert.equal(preparation.snapshot.objectCount, 1);
    assert.equal(preparation.snapshot.lineage?.diagnosticErrorCount, 1);
    assert.deepEqual(preparation.snapshot.lineage?.diagnosticCodes, ["demand_region_not_found"]);
  });
});

function services(records: PlatformObjectRecord[]) {
  return {
    access: {
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "project-town",
      principal: {
        id: "planner-one",
        displayName: "Planner One",
        permissions: [],
        source: "verified_session" as const
      }
    },
    objects: {
      async getSavedObjectSet() {
        return savedObjectSetResponse(records);
      }
    },
    ontology: {
      registry() {
        return ontologyFixture();
      }
    }
  };
}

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
