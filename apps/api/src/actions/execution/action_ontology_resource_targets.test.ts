import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import { actionOntologyResourceTargets } from "./action_ontology_resource_targets.js";

describe("Action ontology resource targets", () => {
  it("covers static, Function provenance, interface, and concrete link resources without exposing the Function definition", () => {
    const action = {
      id: "Passenger.transfer",
      objectTypes: ["Passenger"],
      ontology: {
        primaryObjectType: "Passenger",
        affectedObjectTypes: ["Flight"],
        effectObjectTypes: ["Passenger"]
      },
      effects: [{
        id: "transfer",
        kind: "update",
        target: "Passenger",
        targetObjectTypeId: "Passenger",
        description: "Transfer passenger",
        interface: {
          interfaceId: "Transferable",
          operation: "update",
          implementingObjectTypeIds: ["Passenger", "Cargo"]
        },
        function: {
          functionId: "private.transfer.function",
          version: "1.0.0",
          autoUpgrade: false,
          inputMappings: [],
          provenanceObjectTypeIds: ["AuditRecord"]
        }
      }]
    } as unknown as ActionTypeDefinition;

    const targets = actionOntologyResourceTargets(action, [{
      effectId: "transfer",
      interfaceId: "Transferable",
      operation: "update",
      concreteObjectTypeId: "Passenger",
      concreteTargetObjectTypeId: "Flight",
      concreteLinkTypeIds: ["passenger-flight"],
      concreteLinkBackings: [{
        linkTypeId: "passenger-flight-backing",
        backingObjectTypeId: "PassengerFlightBacking",
        sourcePropertyId: "passengerId",
        targetPropertyId: "flightId"
      }],
      propertyMappings: []
    }]);

    assert.deepEqual(new Set(targets.map((target) => `${target.resourceKind}:${target.resourceId}`)), new Set([
      "action_type:Passenger.transfer",
      "object_type:Passenger",
      "object_type:Flight",
      "object_type:Cargo",
      "object_type:AuditRecord",
      "object_type:PassengerFlightBacking",
      "interface:Transferable",
      "link_type:passenger-flight",
      "link_type:passenger-flight-backing"
    ]));
    assert.equal(targets.some((target) => target.resourceId === "private.transfer.function"), false);
  });
});
