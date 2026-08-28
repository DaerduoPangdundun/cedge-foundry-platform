import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition, WriteProposalRequest } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectService,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import { resolveActionInterfaceSubmission } from "./action_interface_submission_resolver.js";

describe("Action interface submission resolver", () => {
  it("resolves an interface create to the submitted current implementation and concrete primary key", async () => {
    const action = interfaceAction("create");
    action.parameters = [
      {
        id: "objectType",
        label: "Object type",
        type: "object_type",
        required: true,
        interfaceId: "Ticket"
      },
      { id: "ticketId", label: "Ticket ID", type: "string", required: true }
    ];
    action.effects = [{
      id: "create-ticket",
      kind: "create_interface",
      target: "Ticket",
      description: "Create concrete ticket",
      interface: {
        interfaceId: "Ticket",
        operation: "create",
        implementingObjectTypeIds: ["Bug"],
        objectTypeParameterId: "objectType"
      },
      propertyMappings: [{
        propertyId: "ticket-id",
        value: { source: "parameter", parameterId: "ticketId" }
      }]
    }];
    const request: WriteProposalRequest = {
      actionTypeId: action.id,
      operation: "unknown",
      question: "Create a Bug",
      parameters: { objectType: "Bug", ticketId: "BUG-1" }
    };

    const result = await resolveActionInterfaceSubmission(request, action, {
      ontology: ontologyService(ontologyRegistry())
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.ok ? result.request.interfaceResolutions : undefined, [{
      effectId: "create-ticket",
      interfaceId: "Ticket",
      operation: "create",
      concreteObjectTypeId: "Bug",
      propertyMappings: [{
        interfacePropertyId: "ticket-id",
        objectPropertyId: "bugId"
      }]
    }]);
  });

  it("authoritatively resolves interface references and refuses primary-key updates", async () => {
    const action = interfaceAction("update");
    action.parameters = [
      {
        id: "ticket",
        label: "Ticket",
        type: "interface_ref",
        required: true,
        interfaceId: "Ticket"
      },
      { id: "ticketId", label: "Ticket ID", type: "string", required: true }
    ];
    action.effects = [{
      id: "update-ticket",
      kind: "update_interface",
      target: "Ticket",
      description: "Update concrete ticket",
      interface: {
        interfaceId: "Ticket",
        operation: "update",
        implementingObjectTypeIds: ["Bug"],
        interfaceReferenceParameterId: "ticket"
      },
      propertyMappings: [{
        propertyId: "ticket-id",
        value: { source: "parameter", parameterId: "ticketId" }
      }]
    }];

    const result = await resolveActionInterfaceSubmission({
      actionTypeId: action.id,
      operation: "unknown",
      question: "Change ticket ID",
      parameters: {
        ticket: { objectTypeId: "Bug", objectId: "BUG-1" },
        ticketId: "BUG-2"
      }
    }, action, {
      ontology: ontologyService(ontologyRegistry()),
      objects: objectService()
    });

    assert.equal(result.ok, false);
    assert.equal(result.ok ? undefined : result.status, 422);
    assert.match(result.ok ? "" : result.error, /cannot modify concrete primary key/);
  });

  it("resolves an Interface link to its authoritative backing-object mapping", async () => {
    const action = interfaceLinkAction("create_link");
    const result = await resolveActionInterfaceSubmission({
      actionTypeId: action.id,
      operation: "unknown",
      question: "Assign owner",
      projectId: "project-1",
      parameters: {
        source: { objectTypeId: "Bug", objectId: "BUG-1" },
        target: { objectTypeId: "Person", objectId: "PERSON-1" }
      }
    }, action, {
      ontology: ontologyService(linkOntologyRegistry()),
      objects: linkObjectService()
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.ok ? result.request.interfaceResolutions?.[0]?.concreteLinkBackings : undefined, [{
      linkTypeId: "BugOwner",
      backingObjectTypeId: "BugOwnerEdge",
      sourcePropertyId: "bugId",
      targetPropertyId: "personId"
    }]);
  });

  it("resolves delete-link to exactly one authorized backing-object identity", async () => {
    const action = interfaceLinkAction("delete_link");
    const result = await resolveActionInterfaceSubmission({
      actionTypeId: action.id,
      operation: "unknown",
      question: "Remove owner",
      projectId: "project-1",
      parameters: {
        source: { objectTypeId: "Bug", objectId: "BUG-1" },
        target: { objectTypeId: "Person", objectId: "PERSON-1" }
      }
    }, action, {
      ontology: ontologyService(linkOntologyRegistry()),
      objects: linkObjectService()
    });

    assert.equal(result.ok, true);
    assert.equal(
      result.ok
        ? result.request.interfaceResolutions?.[0]?.concreteLinkBackings?.[0]?.backingObjectId
        : undefined,
      "EDGE-1"
    );
  });
});

function interfaceAction(operation: string): ActionTypeDefinition {
  return {
    id: `Ticket.${operation}`,
    version: "1.0.0",
    title: `${operation} ticket`,
    description: `${operation} ticket`,
    operation,
    objectTypes: ["Bug"],
    ontology: {
      primaryObjectType: "Bug",
      affectedObjectTypes: ["Bug"],
      effectObjectTypes: ["Bug"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}

function interfaceLinkAction(
  operation: "create_link" | "delete_link"
): ActionTypeDefinition {
  const action = interfaceAction(operation);
  action.parameters = [
    { id: "source", label: "Ticket", type: "object_ref", required: true, objectType: "Bug" },
    { id: "target", label: "Owner", type: "object_ref", required: true, objectType: "Person" }
  ];
  action.effects = [{
    id: `${operation}-owner`,
    kind: operation,
    target: "Ticket.owner",
    description: operation,
    interface: {
      interfaceId: "Ticket",
      operation,
      implementingObjectTypeIds: ["Bug"],
      linkConstraintId: "owner",
      sourceParameterId: "source",
      targetParameterId: "target"
    }
  }];
  return action;
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "Bug",
      primaryKey: "bugId",
      interfaces: ["Ticket"],
      properties: [{
        id: "bugId",
        label: "Bug ID",
        type: "string",
        sharedPropertyId: "shared-property:ticket-id"
      }]
    }],
    links: [],
    interfaces: [{
      id: "Ticket",
      propertyIds: ["ticket-id"],
      propertyRequirements: [{
        propertyId: "ticket-id",
        required: true,
        sharedPropertyId: "ticket-id"
      }],
      actionTypeIds: [],
      implementedBy: ["Bug"]
    }]
  } as unknown as OntologyRegistryResponse;
}

function linkOntologyRegistry(): OntologyRegistryResponse {
  const registry = ontologyRegistry();
  registry.objectTypes.push(
    {
      id: "Person",
      primaryKey: "personId",
      properties: [{ id: "personId", label: "Person ID", type: "string" }]
    } as OntologyRegistryResponse["objectTypes"][number],
    {
      id: "BugOwnerEdge",
      primaryKey: "edgeId",
      sourceBlueprint: { manualEditsAllowed: true },
      properties: [
        { id: "edgeId", label: "Edge ID", type: "string" },
        { id: "bugId", label: "Bug ID", type: "string" },
        { id: "personId", label: "Person ID", type: "string" }
      ]
    } as OntologyRegistryResponse["objectTypes"][number]
  );
  registry.links.push({
    id: "BugOwner",
    from: "Bug",
    to: "Person",
    implemented: true,
    backingObject: {
      objectTypeId: "BugOwnerEdge",
      fromProperty: "bugId",
      toProperty: "personId"
    }
  } as OntologyRegistryResponse["links"][number]);
  registry.interfaces![0]!.linkTypeConstraints = [{
    id: "owner",
    targetKind: "objectType",
    targetId: "Person",
    fulfilledByLinkTypeIds: ["BugOwner"],
    cardinality: "one_to_many",
    required: false
  }];
  return registry;
}

function ontologyService(
  registry: OntologyRegistryResponse
): Pick<PlatformOntologyService, "registry"> {
  return { registry: () => registry };
}

function objectService(): PlatformObjectService {
  return {
    async get(objectTypeId: string, objectId: string) {
      return objectTypeId === "Bug" && objectId === "BUG-1"
        ? {
            objectTypeId,
            objectId,
            displayName: "Bug 1",
            properties: { bugId: "BUG-1" }
          }
        : null;
    }
  } as unknown as PlatformObjectService;
}

function linkObjectService(): PlatformObjectService {
  return {
    async get(objectTypeId: string, objectId: string) {
      if (objectTypeId === "Bug" && objectId === "BUG-1") {
        return { objectTypeId, objectId, properties: { bugId: objectId } };
      }
      if (objectTypeId === "Person" && objectId === "PERSON-1") {
        return { objectTypeId, objectId, properties: { personId: objectId } };
      }
      return null;
    },
    async query(request: Parameters<PlatformObjectService["query"]>[0]) {
      const records = request.objectTypeId === "BugOwnerEdge"
        ? [{
            objectTypeId: "BugOwnerEdge",
            objectId: "EDGE-1",
            properties: { edgeId: "EDGE-1", bugId: "BUG-1", personId: "PERSON-1" }
          }]
        : [];
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-07-28T00:00:00.000Z",
        total: records.length,
        items: records, page: { limit: Math.max(1, records.length), nextCursor: null }
      };
    }
  } as unknown as PlatformObjectService;
}
