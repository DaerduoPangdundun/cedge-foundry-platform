import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationScenario } from "#shared/simulation";
import { buildOntologyResourceNetworkSnapshotPreparationInputFromScenario } from "./ontology_resource_network_snapshot_scenario_input.js";

describe("ontology resource network snapshot scenario input", () => {
  it("builds preparation input from a configured simulation scenario", () => {
    const read = buildOntologyResourceNetworkSnapshotPreparationInputFromScenario(scenarioFixture(), {
      actor: "planner-one",
      frozenAt: "2026-06-26T00:00:00.000Z",
      objectSetAccess: {
        principal: {
          id: "planner-one",
          roles: ["planner"]
        }
      },
      runId: "run-town-one",
      snapshotId: "snapshot-town-one"
    });

    assert.deepEqual(read.diagnostics, []);
    assert.deepEqual(read.input, {
      actor: "planner-one",
      frozenAt: "2026-06-26T00:00:00.000Z",
      mapping: {
        demands: { objectTypeIds: ["TownDemand"] },
        regions: {
          inventoryProperty: "stock",
          objectTypeIds: ["TownDistrict"]
        },
        routes: { objectTypeIds: ["TownRoute"] }
      },
      objectSetAccess: {
        principal: {
          id: "planner-one",
          roles: ["planner"]
        }
      },
      runId: "run-town-one",
      savedObjectSetId: "saved-town-one",
      scenarioId: "scenario-town-one",
      scope: {
        organizationId: "org-one",
        projectId: "project-town",
        resourceId: "town-draft",
        resourceType: "simulation-sandbox",
        spaceId: "space-one"
      },
      snapshotId: "snapshot-town-one"
    });
  });

  it("reports scenario configuration gaps before preparing a snapshot", () => {
    const read = buildOntologyResourceNetworkSnapshotPreparationInputFromScenario({
      ...scenarioFixture(),
      parameters: {},
      savedObjectSetId: undefined
    });

    assert.deepEqual(read, {
      diagnostics: [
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
      ]
    });
  });

  it("does not build preparation input for malformed mapping parameters", () => {
    const read = buildOntologyResourceNetworkSnapshotPreparationInputFromScenario({
      ...scenarioFixture(),
      parameters: {
        resourceNetworkSnapshotMapping: {
          demands: { objectTypeIds: ["TownDemand"] },
          regions: { objectTypeIds: [] },
          routes: { objectTypeIds: ["TownRoute"] }
        }
      }
    });

    assert.deepEqual(read, {
      diagnostics: [
        {
          code: "invalid_object_type_ids",
          message: "resourceNetworkSnapshotMapping.regions.objectTypeIds must contain at least one string.",
          path: "parameters.resourceNetworkSnapshotMapping.regions.objectTypeIds",
          severity: "error"
        }
      ]
    });
  });
});

function scenarioFixture(patch: Partial<SimulationScenario> = {}): SimulationScenario {
  return {
    allowedActionTypeIds: [],
    createdAt: "2026-06-26T00:00:00.000Z",
    isolation: {
      externalWrites: "proposal_only",
      mode: "detached",
      snapshotPolicy: "none"
    },
    name: "Town scenario",
    organizationId: "org-one",
    parameters: {
      resourceNetworkSnapshotMapping: {
        demands: { objectTypeIds: ["TownDemand"] },
        regions: {
          inventoryProperty: "stock",
          objectTypeIds: ["TownDistrict"]
        },
        routes: { objectTypeIds: ["TownRoute"] }
      }
    },
    profile: "custom",
    projectId: "project-town",
    resourceId: "town-draft",
    resourceType: "simulation-sandbox",
    savedObjectSetId: " saved-town-one ",
    scenarioId: "scenario-town-one",
    spaceId: "space-one",
    status: "draft",
    updatedAt: "2026-06-26T00:00:00.000Z",
    ...patch
  };
}
