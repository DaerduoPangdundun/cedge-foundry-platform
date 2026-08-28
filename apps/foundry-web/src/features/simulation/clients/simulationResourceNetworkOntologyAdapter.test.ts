import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectProperties, PlatformObjectRecord } from "#shared/objects";
import { describe, expect, it } from "vitest";
import {
  compileSimulationResourceNetworkRegionalScenarioFromOntologyRecords,
  type SimulationResourceNetworkOntologyAdapterMapping
} from "./simulationResourceNetworkOntologyAdapter";
import { runSimulationResourceNetworkRegional } from "./simulationResourceNetworkRegion";

describe("simulation resource network ontology adapter", () => {
  it("compiles ontology object records into a runnable regional resource scenario", () => {
    const result = compileSimulationResourceNetworkRegionalScenarioFromOntologyRecords(
      ontologyFixture(),
      [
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
        record("ObservationNote", "note-one", { body: "kept outside the simulation mapping" })
      ],
      adapterMapping()
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.summary).toEqual({
      demandCount: 1,
      ignoredRecordCount: 1,
      regionCount: 2,
      routeCount: 1
    });
    expect(result.scenario.regions.map((region) => region.id)).toEqual(["depot", "downtown"]);
    expect(result.scenario.routes?.[0]).toMatchObject({
      capacity: 4,
      fromRegionId: "depot",
      resourceId: "food",
      toRegionId: "downtown"
    });

    const run = runSimulationResourceNetworkRegional(result.scenario, { tickCount: 1 });

    expect(run.summary).toMatchObject({
      totalServed: 4,
      totalUnmetDemand: 0
    });
  });

  it("keeps bad real-layer references out of the compiled scenario diagnostics", () => {
    const result = compileSimulationResourceNetworkRegionalScenarioFromOntologyRecords(
      ontologyFixture(),
      [
        record("CityRegion", "downtown", {
          initialInventory: { water: 0 },
          regionId: "downtown"
        }),
        record("CityDemand", "ghost-water", {
          amount: 3,
          demandId: "ghost-water",
          regionId: "missing-region",
          resourceId: "water"
        })
      ],
      adapterMapping()
    );

    expect(result.diagnostics).toEqual([
      {
        code: "demand_region_not_found",
        message: "Demand 'ghost-water' references unknown region 'missing-region'.",
        objectTypeId: "CityDemand",
        recordId: "ghost-water",
        severity: "error"
      }
    ]);
    expect(result.summary).toMatchObject({
      demandCount: 0,
      regionCount: 1,
      routeCount: 0
    });
    expect(result.scenario.regions[0]?.demands).toEqual([]);
  });
});

function adapterMapping(): SimulationResourceNetworkOntologyAdapterMapping {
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
    generatedAt: "2026-06-26T00:00:00.000Z",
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
