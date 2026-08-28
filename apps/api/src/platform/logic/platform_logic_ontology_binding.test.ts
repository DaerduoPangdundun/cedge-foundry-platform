import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { logicOntologyBindingProblems } from "./platform_logic_ontology_binding.js";

describe("Logic authoritative Ontology binding", () => {
  it("accepts project-published object, link and property bindings", () => {
    assert.deepEqual(logicOntologyBindingProblems(definition(), ontology()), []);
  });

  it("rejects missing properties, wrong link direction and service reads", () => {
    const candidate = definition();
    candidate.ontologyBinding.readPolicy = "service";
    candidate.blocks[0]!.objectQuery!.orderBy![0]!.propertyPath = "properties.missing";
    candidate.blocks[0]!.objectQuery!.searchAround!.direction = "incoming";
    assert.deepEqual(
      logicOntologyBindingProblems(candidate, ontology()).map((problem) => problem.code),
      [
        "logic_ontology_service_read_policy_unsupported",
        "logic_ontology_query_link_target_mismatch",
        "logic_ontology_property_missing"
      ]
    );
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "logic.query-observations",
    inputs: [{ id: "vessel", label: "Vessel", type: "object", objectTypeId: "Vessel", required: true }],
    outputs: [{ id: "observations", label: "Observations", type: "object_set", objectTypeId: "Observation", required: true }],
    blocks: [{
      id: "query",
      kind: "query_objects",
      label: "Query",
      outputKey: "observations",
      objectQuery: {
        objectTypeId: "Observation",
        searchAround: { sourceRef: "vessel", linkTypeId: "vessel-observations", direction: "outgoing", sourceLimit: 1 },
        orderBy: [{ propertyPath: "properties.observedAt", direction: "descending" }],
        limit: 10,
        resultMode: "records"
      }
    }],
    ontologyBinding: {
      objectTypeIds: ["Vessel", "Observation"],
      linkTypeIds: ["vessel-observations"],
      readPolicy: "current_user"
    },
    projectBinding: { projectId: "project-one", resourceId: "logic-one" }
  } as LogicFunctionDefinition;
}

function ontology(): { registry: () => OntologyRegistryResponse } {
  return {
    registry: () => ({
      objectTypes: [
        { id: "Vessel", properties: [{ id: "name", label: "Name", type: "string" }] },
        { id: "Observation", properties: [{ id: "observedAt", label: "Observed at", type: "timestamp" }] }
      ],
      links: [{ id: "vessel-observations", from: "Vessel", to: "Observation", implemented: true }]
    } as OntologyRegistryResponse)
  };
}
