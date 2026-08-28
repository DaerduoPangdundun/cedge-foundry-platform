import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type {
  DataConnectionRegistryResponse,
  DataConnectionWriteBackRequest,
  DataConnectionWriteBackResponse
} from "#shared/data-connection";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  createInterfaceDataConnectionActionExecutor
} from "./interface_data_connection_action_executor.js";

describe("Interface Data Connection Action executor", () => {
  it("executes a resolved Interface create and preserves nested Struct fields", async () => {
    const requests: DataConnectionWriteBackRequest[] = [];
    const executor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async (request) => {
          requests.push(request);
          return writeBackResponse("BUG-101");
        }
      }
    });
    const proposal = interfaceProposal("create");
    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.ok, true);
    assert.deepEqual(
      (dryRun.payloadPreview as {
        request: DataConnectionWriteBackRequest;
      }).request.records[0]?.fields,
      {
        bug_id: "BUG-101",
        details_json: {
          severity: "high",
          location: { latitude: 1.25, longitude: 103.8 }
        }
      }
    );

    const result = await executor.execute!(outbox(proposal, dryRun));
    assert.equal(result.ok, true);
    assert.equal(result.executed, true);
    assert.deepEqual(result.createdObjects, [{
      editId: "create-ticket",
      objectTypeId: "Bug",
      objectId: "BUG-101"
    }]);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.idempotencyKey, "action-outbox:outbox-1");
    assert.deepEqual(requests[0]?.records[0]?.fields.details_json, {
      severity: "high",
      location: { latitude: 1.25, longitude: 103.8 }
    });
  });

  it("revalidates the Ontology field mapping after dry-run and blocks drift", async () => {
    let ontology = ontologyRegistry();
    let writes = 0;
    const executor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontology },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async () => {
          writes += 1;
          return writeBackResponse();
        }
      }
    });
    const proposal = interfaceProposal("update");
    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.ok, true);
    ontology = structuredClone(ontology);
    ontology.sourceMappings[0]!.fields[1]!.sourceField = "details_changed";

    const result = await executor.execute!(outbox(proposal, dryRun));
    assert.equal(result.ok, false);
    assert.equal(result.mutationSubmitted, false);
    assert.equal(writes, 0);
    assert.match(result.blockers.join(" "), /field mapping changed after dry-run/);
  });

  it("requires explicit connector delete capability and executes by authoritative object id", async () => {
    const blockedExecutor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async () => writeBackResponse()
      }
    });
    const proposal = interfaceProposal("delete");

    const blocked = await blockedExecutor.dryRun(proposal);
    assert.equal(blocked.ok, false);
    assert.match(blocked.blockers.join(" "), /found 0/);

    const requests: DataConnectionWriteBackRequest[] = [];
    const executor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(true),
        writeBackRecords: async (request) => {
          requests.push(request);
          return writeBackResponse();
        }
      }
    });
    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.ok, true);
    const result = await executor.execute!(outbox(proposal, dryRun));
    assert.equal(result.ok, true);
    assert.equal(requests[0]?.action, "delete");
    assert.equal(requests[0]?.records[0]?.recordId, "BUG-101");
    assert.deepEqual(requests[0]?.records[0]?.fields, {});
  });

  it("executes create-link through the authoritative backing object and records its canonical identity", async () => {
    const requests: DataConnectionWriteBackRequest[] = [];
    const executor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(true, true),
        writeBackRecords: async (request) => {
          requests.push(request);
          return writeBackResponse("EDGE-1");
        }
      }
    });
    const dryRun = await executor.dryRun(interfaceProposal("create_link"));
    assert.equal(dryRun.ok, true);
    const result = await executor.execute!(outbox(interfaceProposal("create_link"), dryRun));
    assert.equal(result.ok, true);
    assert.deepEqual(requests[0]?.records[0]?.fields, {
      bug_id: "BUG-101",
      employee_id: "EMP-1"
    });
    assert.equal(
      requests[0]?.idempotencyKey,
      "action-outbox:outbox-1:link:ticket-owner"
    );
    assert.deepEqual(result.createdLinks, [{
      effectId: "create_link-ticket",
      linkTypeId: "ticket-owner",
      source: { objectTypeId: "Bug", objectId: "BUG-101" },
      target: { objectTypeId: "Employee", objectId: "EMP-1" },
      backingObjectTypeId: "TicketOwnerEdge",
      backingObjectId: "EDGE-1"
    }]);
  });

  it("executes delete-link only with the immutable backing-object identity", async () => {
    const requests: DataConnectionWriteBackRequest[] = [];
    const executor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(true, true),
        writeBackRecords: async (request) => {
          requests.push(request);
          return writeBackResponse();
        }
      }
    });
    const proposal = interfaceProposal("delete_link");
    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.ok, true);
    const result = await executor.execute!(outbox(proposal, dryRun));
    assert.equal(result.ok, true);
    assert.equal(requests[0]?.action, "delete");
    assert.equal(requests[0]?.records[0]?.recordId, "EDGE-1");
    assert.deepEqual(requests[0]?.records[0]?.fields, {});
  });

  it("deletes every resolved concrete link implementation with stable per-link idempotency", async () => {
    const ontology = ontologyRegistry();
    ontology.objectTypes.push({
      id: "TicketOwnerMirrorEdge",
      primaryKey: "edgeId",
      sourceBlueprint: { manualEditsAllowed: true },
      properties: [
        { id: "edgeId", label: "Edge ID", type: "string" },
        { id: "bugId", label: "Bug ID", type: "string" },
        { id: "employeeId", label: "Employee ID", type: "string" }
      ]
    } as OntologyRegistryResponse["objectTypes"][number]);
    ontology.links.push({
      id: "ticket-owner-mirror",
      from: "Bug",
      to: "Employee",
      implemented: true,
      backingObject: {
        objectTypeId: "TicketOwnerMirrorEdge",
        fromProperty: "bugId",
        toProperty: "employeeId"
      }
    } as OntologyRegistryResponse["links"][number]);
    ontology.sourceMappings.push({
      ...structuredClone(ontology.sourceMappings[1]!),
      id: "mapping-ticket-owner-mirror",
      entityId: "ticket_owner_mirrors",
      targetObjectTypeId: "TicketOwnerMirrorEdge"
    });
    const registry = dataConnectionRegistry(true, true);
    registry.sources[0]!.objectRefs!.push("ticket_owner_mirrors");
    const proposal = interfaceProposal("delete_link");
    proposal.interfaceResolutions![0]!.concreteLinkTypeIds!.push("ticket-owner-mirror");
    proposal.interfaceResolutions![0]!.concreteLinkBackings!.push({
      linkTypeId: "ticket-owner-mirror",
      backingObjectTypeId: "TicketOwnerMirrorEdge",
      backingObjectId: "EDGE-2",
      sourcePropertyId: "bugId",
      targetPropertyId: "employeeId"
    });
    const requests: DataConnectionWriteBackRequest[] = [];
    const executor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontology },
      dataConnection: {
        registry: async () => registry,
        writeBackRecords: async (request) => {
          requests.push(request);
          return writeBackResponse();
        }
      }
    });

    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.ok, true);
    const result = await executor.execute!(outbox(proposal, dryRun));
    assert.equal(result.ok, true);
    assert.deepEqual(
      requests.map((request) => request.records[0]?.recordId),
      ["EDGE-1", "EDGE-2"]
    );
    assert.deepEqual(
      requests.map((request) => request.idempotencyKey),
      [
        "action-outbox:outbox-1:link:ticket-owner",
        "action-outbox:outbox-1:link:ticket-owner-mirror"
      ]
    );
  });

  it("keeps Interface object writes on the authoritative branch only when the source advertises isolation", async () => {
    const proposal = interfaceProposal("update");
    proposal.branchContext = branchContext();
    const blockedExecutor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async () => writeBackResponse()
      }
    });
    const blocked = await blockedExecutor.dryRun(proposal);
    assert.equal(blocked.ok, false);
    assert.match(blocked.blockers.join(" "), /governed_branch_writeback/);

    const requests: DataConnectionWriteBackRequest[] = [];
    const executor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(false, false, true),
        writeBackRecords: async (request) => {
          requests.push(request);
          return writeBackResponse();
        }
      }
    });
    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.ok, true);
    assert.equal(
      (dryRun.payloadPreview as { request: DataConnectionWriteBackRequest }).request.branchName,
      "feature/interface-test"
    );
    const result = await executor.execute!(outbox(proposal, dryRun));
    assert.equal(result.ok, true);
    assert.equal(requests[0]?.branchName, "feature/interface-test");
  });

  it("propagates the authoritative branch through every Interface backing-link write", async () => {
    const proposal = interfaceProposal("create_link");
    proposal.branchContext = branchContext();
    const requests: DataConnectionWriteBackRequest[] = [];
    const executor = createInterfaceDataConnectionActionExecutor({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(false, true, true),
        writeBackRecords: async (request) => {
          requests.push(request);
          return writeBackResponse("EDGE-1");
        }
      }
    });

    const dryRun = await executor.dryRun(proposal);
    assert.equal(dryRun.ok, true);
    const result = await executor.execute!(outbox(proposal, dryRun));
    assert.equal(result.ok, true);
    assert.deepEqual(requests.map((request) => request.branchName), [
      "feature/interface-test"
    ]);
  });
});

function interfaceProposal(
  operation: "create" | "update" | "delete" | "create_link" | "delete_link"
): WriteProposalRecord {
  const effectId = `${operation}-ticket`;
  return {
    proposalId: "proposal-1",
    projectId: "project-1",
    organizationId: "org-1",
    spaceId: "space-1",
    requestedBy: "user-1",
    createdAt: "2026-07-28T00:00:00.000Z",
    status: "approved",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "Ticket change",
    question: "Change ticket",
    operation: "unknown",
    actionTypeId: `Ticket.${operation}`,
    actionTypeVersion: "1.0.0",
    executorBinding: {
      name: "interface_data_connection_writeback",
      supported: true,
      notes: []
    },
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    target: operation === "create" ? "Bug" : "Bug/BUG-101",
    rationale: "Approved test",
    parameters: {},
    interfaceResolutions: [{
      effectId,
      interfaceId: "Ticket",
      operation,
      concreteObjectTypeId: "Bug",
      ...(operation === "create" ? {} : { concreteObjectId: "BUG-101" }),
      ...(operation === "create_link" || operation === "delete_link"
        ? {
            concreteTargetObjectTypeId: "Employee",
            concreteTargetObjectId: "EMP-1",
            concreteLinkTypeIds: ["ticket-owner"],
            concreteLinkBackings: [{
              linkTypeId: "ticket-owner",
              backingObjectTypeId: "TicketOwnerEdge",
              ...(operation === "delete_link" ? { backingObjectId: "EDGE-1" } : {}),
              sourcePropertyId: "bugId",
              targetPropertyId: "employeeId"
            }]
          }
        : {}),
      propertyMappings: [
        { interfacePropertyId: "ticket-id", objectPropertyId: "bugId" },
        { interfacePropertyId: "ticket-details", objectPropertyId: "details" }
      ]
    }],
    evidencePreview: [],
    actions: [{
      id: effectId,
      label: effectId,
      permission: "write",
      target: operation === "create" ? "Bug" : "Bug/BUG-101",
      payloadPreview: operation === "delete"
        ? undefined
        : {
            ...(operation === "create" ? { bugId: "BUG-101" } : {}),
            details: {
              severity: "high",
              location: { latitude: 1.25, longitude: 103.8 }
            }
          },
      riskLevel: "medium"
    }],
    approvalRequired: true,
    blockedReason: "",
    approvedAt: "2026-07-28T00:01:00.000Z",
    approvedBy: "reviewer-1"
  };
}

function outbox(
  proposal: WriteProposalRecord,
  dryRun: WriteExecutionOutboxRecord["executorDryRun"]
): WriteExecutionOutboxRecord {
  return {
    outboxId: "outbox-1",
    proposalId: proposal.proposalId,
    requestedBy: proposal.requestedBy,
    projectId: proposal.projectId,
    organizationId: proposal.organizationId,
    spaceId: proposal.spaceId,
    operation: proposal.operation,
    actionTypeId: proposal.actionTypeId,
    actionTypeVersion: proposal.actionTypeVersion,
    executorBinding: proposal.executorBinding,
    ...(proposal.branchContext ? { branchContext: structuredClone(proposal.branchContext) } : {}),
    realWriteEnvironmentFlag: proposal.realWriteEnvironmentFlag,
    status: "waiting_executor",
    attempt: 1,
    maxAttempts: 3,
    createdAt: "2026-07-28T00:01:00.000Z",
    updatedAt: "2026-07-28T00:01:00.000Z",
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: true,
    executorAttached: true,
    executorDryRun: dryRun
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [
      {
        id: "Bug",
        primaryKey: "bugId",
        interfaces: ["Ticket"],
        sourceBlueprint: { manualEditsAllowed: true },
        properties: [
          { id: "bugId", label: "Bug ID", type: "string", sharedPropertyId: "ticket-id" },
          { id: "details", label: "Details", type: "struct", structTypeId: "struct:ticket-details", sharedPropertyId: "ticket-details" }
        ]
      },
      {
        id: "Employee",
        primaryKey: "employeeId",
        properties: [{ id: "employeeId", label: "Employee ID", type: "string" }]
      },
      {
        id: "TicketOwnerEdge",
        primaryKey: "edgeId",
        sourceBlueprint: { manualEditsAllowed: true },
        properties: [
          { id: "edgeId", label: "Edge ID", type: "string" },
          { id: "bugId", label: "Bug ID", type: "string" },
          { id: "employeeId", label: "Employee ID", type: "string" }
        ]
      }
    ],
    links: [{
      id: "ticket-owner",
      from: "Bug",
      to: "Employee",
      implemented: true,
      backingObject: {
        objectTypeId: "TicketOwnerEdge",
        fromProperty: "bugId",
        toProperty: "employeeId"
      }
    }],
    interfaces: [{
      id: "Ticket",
      propertyIds: ["ticket-id", "ticket-details"],
      actionTypeIds: [],
      implementedBy: ["Bug"]
    }],
    sourceMappings: [
      {
        id: "mapping-bug",
        label: "Bug mapping",
        description: "",
        sourceId: "source-1",
        artifactId: "artifact-1",
        entityId: "bugs",
        dataSourceId: "data-source-1",
        fieldFingerprint: "fingerprint-1",
        status: "active",
        targetObjectTypeId: "Bug",
        fields: [
          { sourceField: "bug_id", targetPropertyId: "bugId" },
          { sourceField: "details_json", targetPropertyId: "details" }
        ],
        evidence: []
      },
      {
        id: "mapping-ticket-owner",
        label: "Ticket owner mapping",
        description: "",
        sourceId: "source-1",
        artifactId: "artifact-1",
        entityId: "ticket_owners",
        dataSourceId: "data-source-1",
        fieldFingerprint: "fingerprint-2",
        status: "active",
        targetObjectTypeId: "TicketOwnerEdge",
        fields: [
          { sourceField: "edge_id", targetPropertyId: "edgeId" },
          { sourceField: "bug_id", targetPropertyId: "bugId" },
          { sourceField: "employee_id", targetPropertyId: "employeeId" }
        ],
        evidence: []
      }
    ]
  } as unknown as OntologyRegistryResponse;
}

function dataConnectionRegistry(
  deleteSupported = false,
  linkSupported = false,
  branchSupported = false
): DataConnectionRegistryResponse {
  return {
    sources: [{
      id: "source-1",
      name: "Bug source",
      kind: "test-connector",
      status: "ready",
      objectRefs: ["bugs", "ticket_owners"]
    }],
    sourceTypes: [{
      id: "test-connector",
      name: "Test connector",
      capabilities: [
        "governed_writeback",
        ...(branchSupported ? ["governed_branch_writeback"] : []),
        ...(linkSupported ? ["governed_link_writeback"] : []),
        ...(deleteSupported ? ["governed_delete"] : [])
      ]
    }]
  } as unknown as DataConnectionRegistryResponse;
}

function branchContext(): NonNullable<WriteProposalRecord["branchContext"]> {
  return {
    branchName: "feature/interface-test",
    branchOwnerId: "user-1",
    projectId: "project-1",
    indexedObjectTypeIds: ["Bug", "TicketOwnerEdge"],
    resolvedAt: "2026-07-28T00:00:00.000Z"
  };
}

function writeBackResponse(recordId?: string): DataConnectionWriteBackResponse {
  return {
    ok: true,
    proposal: { proposalId: "dc-proposal-1" },
    operation: { operationId: "dc-operation-1" },
    connector: {
      writes: [{
        ...(recordId ? { recordId } : {}),
        status: "completed",
        blockers: []
      }]
    },
    summary: {
      requested: 1,
      completed: 1,
      blocked: 0,
      dryRun: false
    }
  } as unknown as DataConnectionWriteBackResponse;
}
