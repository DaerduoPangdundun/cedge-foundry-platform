import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationScenario } from "#shared/simulation";
import {
  ONTOLOGY_RESOURCE_NETWORK_SNAPSHOT_MAPPING_PARAMETER,
  readOntologyResourceNetworkSnapshotMappingFromScenario,
  readOntologyResourceNetworkSnapshotMappingParameter
} from "./ontology_resource_network_snapshot_parameters.js";

describe("ontology resource network snapshot parameters", () => {
  it("reads a sanitized resource-network mapping from scenario parameters", () => {
    const read = readOntologyResourceNetworkSnapshotMappingParameter({
      [ONTOLOGY_RESOURCE_NETWORK_SNAPSHOT_MAPPING_PARAMETER]: {
        demands: {
          amountProperty: "dailyNeed",
          objectTypeIds: ["TownDemand", "", 7],
          priorityProperty: "priority",
          regionIdProperty: "regionRef",
          resourceIdProperty: "resourceRef"
        },
        regions: {
          idProperty: "districtId",
          inventoryProperty: "stock",
          labelProperty: "name",
          objectTypeIds: ["TownDistrict"]
        },
        routes: {
          capacityProperty: "dailyCapacity",
          fromRegionIdProperty: "fromDistrict",
          objectTypeIds: ["TownRoute"],
          resourceIdProperty: "resourceRef",
          toRegionIdProperty: "toDistrict"
        }
      }
    });

    assert.deepEqual(read, {
      diagnostics: [],
      mapping: {
        demands: {
          amountProperty: "dailyNeed",
          objectTypeIds: ["TownDemand"],
          priorityProperty: "priority",
          regionIdProperty: "regionRef",
          resourceIdProperty: "resourceRef"
        },
        regions: {
          idProperty: "districtId",
          inventoryProperty: "stock",
          labelProperty: "name",
          objectTypeIds: ["TownDistrict"]
        },
        routes: {
          capacityProperty: "dailyCapacity",
          fromRegionIdProperty: "fromDistrict",
          objectTypeIds: ["TownRoute"],
          resourceIdProperty: "resourceRef",
          toRegionIdProperty: "toDistrict"
        }
      },
      parameterId: "resourceNetworkSnapshotMapping"
    });
  });

  it("reads mapping from a SimulationScenario-shaped object", () => {
    const read = readOntologyResourceNetworkSnapshotMappingFromScenario({
      parameters: {
        resourceNetworkSnapshotMapping: {
          demands: { objectTypeIds: ["TownDemand"] },
          regions: { objectTypeIds: ["TownDistrict"] },
          routes: { objectTypeIds: ["TownRoute"] }
        }
      }
    } satisfies Pick<SimulationScenario, "parameters">);

    assert.deepEqual(read.mapping, {
      demands: { objectTypeIds: ["TownDemand"] },
      regions: { objectTypeIds: ["TownDistrict"] },
      routes: { objectTypeIds: ["TownRoute"] }
    });
    assert.deepEqual(read.diagnostics, []);
  });

  it("reports missing or malformed mapping parameters", () => {
    assert.deepEqual(readOntologyResourceNetworkSnapshotMappingParameter({}), {
      diagnostics: [
        {
          code: "missing_mapping_parameter",
          message: "resourceNetworkSnapshotMapping parameter must be an object.",
          path: "resourceNetworkSnapshotMapping",
          severity: "error"
        }
      ],
      parameterId: "resourceNetworkSnapshotMapping"
    });

    const read = readOntologyResourceNetworkSnapshotMappingParameter({
      resourceNetworkSnapshotMapping: {
        demands: { amountProperty: "", objectTypeIds: [] },
        regions: "not-an-object",
        routes: { objectTypeIds: ["TownRoute"], toRegionIdProperty: 42 }
      }
    });

    assert.deepEqual(read, {
      diagnostics: [
        {
          code: "invalid_mapping_section",
          message: "resourceNetworkSnapshotMapping.regions must be an object.",
          path: "resourceNetworkSnapshotMapping.regions",
          severity: "error"
        },
        {
          code: "invalid_property_name",
          message: "resourceNetworkSnapshotMapping.routes.toRegionIdProperty must be a non-empty string.",
          path: "resourceNetworkSnapshotMapping.routes.toRegionIdProperty",
          severity: "error"
        },
        {
          code: "invalid_object_type_ids",
          message: "resourceNetworkSnapshotMapping.demands.objectTypeIds must contain at least one string.",
          path: "resourceNetworkSnapshotMapping.demands.objectTypeIds",
          severity: "error"
        }
      ],
      parameterId: "resourceNetworkSnapshotMapping"
    });
  });
});
