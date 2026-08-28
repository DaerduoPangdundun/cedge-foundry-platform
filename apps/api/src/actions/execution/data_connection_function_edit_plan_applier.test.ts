import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import type {
  DataConnectionRegistryResponse,
  DataConnectionWriteBackRequest,
  DataConnectionWriteBackResponse
} from "#shared/data-connection";
import type { LogicFunctionRunResponse } from "#shared/logic";
import type { OntologyRegistryResponse } from "#shared/ontology";
import {
  createDataConnectionFunctionEditPlanApplier,
  DATA_CONNECTION_FUNCTION_EDIT_RESOLUTION_CONCURRENCY
} from "./data_connection_function_edit_plan_applier.js";
import {
  createLogicFunctionActionExecutor,
  type LogicFunctionOntologyEditExecutionContext
} from "./logic_function_action_executor.js";
import { createRoutedGovernedWriteExecutor } from "./routed_governed_write_executor.js";
import { createPlatformWriteProposalServices } from "../proposals/write_proposal_service.js";

describe("Data Connection Function edit-plan applier", () => {
  it("fails closed before writeback when execution has no current principal resolver", async () => {
    let writes = 0;
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async (request) => {
          writes += 1;
          return writeBackResponse(request);
        }
      }
    });

    const application = await applier.apply(executionContext());

    assert.equal(application.ok, false);
    assert.equal(application.mutationSubmitted, false);
    assert.match(application.blockers.join(" "), /current principal resolver/);
    assert.equal(writes, 0);
  });

  it("maps semantic properties through one active source mapping and submits one tenant-scoped write", async () => {
    let submitted: DataConnectionWriteBackRequest | undefined;
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async (request) => {
          submitted = request;
          return writeBackResponse(request);
        }
      }
    });
    const context = executionContext();
    const validation = await applier.validate(context);
    assert.deepEqual(validation, { ok: true, blockers: [], warnings: [] });

    const application = await applier.apply(context, currentExecutionOptions());
    assert.equal(application.ok, true);
    assert.equal(application.mutationSubmitted, true);
    assert.deepEqual(submitted, {
      sourceTypeId: "codebeamer-rest",
      idempotencyKey: "action-outbox:outbox-1",
      objectRef: "tracker:4322",
      action: "update",
      records: [{
        recordId: "T-1",
        fields: { priority_field: "high" }
      }],
      dryRun: false,
      justification: `Function Action Ticket.resolve@2.0.0; plan ${context.editPlanDigest}`,
      requestedBy: "user-1",
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "ontology",
      organizationId: "org-1",
      spaceId: "space-1"
    });
  });

  it("re-resolves the current principal and blocks protected Function properties before writeback", async () => {
    const ontology = ontologyRegistry();
    ontology.objectTypes[0]!.security = {
      inheritance: "override",
      objectPolicies: [{
        id: "ticket-access",
        label: "Ticket access",
        status: "ready",
        markingIds: ["TICKET"]
      }],
      propertyPolicies: [{
        id: "ticket-priority",
        label: "Ticket priority",
        status: "ready",
        propertyIds: ["priority"],
        markingIds: ["PRIORITY_WRITE"]
      }]
    };
    let writes = 0;
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontology },
      objects: {
        query: async () => { throw new Error("query is not expected"); },
        get: async (_objectTypeId, _objectId, access) => ({
          objectTypeId: "Ticket",
          objectId: "T-1",
          properties: { ticketId: "T-1" },
          security: {
            decision: "allowed",
            mode: "object_policy",
            objectPolicyIds: ["ticket-access"],
            propertyPolicyIds: ["ticket-priority"],
            redactedPropertyIds: access?.principal?.markingIds?.includes("PRIORITY_WRITE") ? [] : ["priority"],
            evaluatedAt: new Date(0).toISOString()
          }
        })
      },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async (request) => {
          writes += 1;
          return writeBackResponse(request);
        }
      }
    });

    const denied = await applier.apply(executionContext(), {
      resolvePrincipal: async () => ({ id: "user-1", markingIds: ["TICKET"] })
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.mutationSubmitted, false);
    assert.match(denied.blockers.join(" "), /cannot write protected property 'priority'/);
    assert.equal(writes, 0);

    const revoked = await applier.apply(executionContext(), {
      resolvePrincipal: async () => null
    });
    assert.equal(revoked.ok, false);
    assert.match(revoked.blockers.join(" "), /disabled, deleted, or unavailable/);
    assert.equal(writes, 0);

    const allowed = await applier.apply(executionContext(), {
      resolvePrincipal: async () => ({
        id: "user-1",
        markingIds: ["TICKET", "PRIORITY_WRITE"]
      })
    });
    assert.equal(allowed.ok, true);
    assert.equal(writes, 1);
  });

  it("fails closed when Ontology mapping is ambiguous or not governed-write capable", async () => {
    const ontology = ontologyRegistry();
    ontology.sourceMappings.push({
      ...ontology.sourceMappings[0]!,
      id: "ticket-source-copy",
      sourceId: "source-copy"
    });
    const registry = dataConnectionRegistry();
    registry.sources.push({
      ...registry.sources[0]!,
      id: "source-copy"
    });
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontology },
      dataConnection: {
        registry: async () => registry,
        writeBackRecords: async (request) => writeBackResponse(request)
      }
    });
    const validation = await applier.validate(executionContext());
    assert.equal(validation.ok, false);
    assert.match(validation.blockers.join(" "), /exactly one active governed_writeback source mapping; found 2/);
  });

  it("rejects primary-key changes and link edits without an authoritative backing-object binding", async () => {
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async (request) => writeBackResponse(request)
      }
    });
    const primaryKey = executionContext();
    primaryKey.editPlan.edits[0] = {
      id: "update-ticket",
      kind: "update_object",
      objectTypeId: "Ticket",
      objectId: "T-1",
      properties: { ticketId: "forged" }
    };
    const primaryKeyValidation = await applier.validate(primaryKey);
    assert.match(primaryKeyValidation.blockers.join(" "), /cannot modify primary key/);

    const unsupported = executionContext();
    unsupported.editPlan.edits = [{
      id: "link-ticket",
      kind: "create_link",
      linkTypeId: "Ticket.related",
      source: { objectTypeId: "Ticket", objectId: "T-1" },
      target: { objectTypeId: "Ticket", objectId: "T-2" }
    }];
    const unsupportedValidation = await applier.validate(unsupported);
    assert.match(unsupportedValidation.blockers.join(" "), /requires one implemented backing-object mapping/);
  });

  it("materializes link creates only through the published backing-object mapping", async () => {
    let submitted: DataConnectionWriteBackRequest | undefined;
    const ontology = ontologyRegistry();
    ontology.objectTypes.push({
      id: "TicketRelation",
      label: { default: "Ticket relation" },
      description: { default: "" },
      category: "entity",
      primaryKey: "relationId",
      displayField: "relationId",
      dataSources: ["ticket-link-ds"],
      properties: [
        { id: "relationId", label: { default: "ID" }, type: "string", required: true },
        { id: "fromTicket", label: { default: "From" }, type: "string", required: true },
        { id: "toTicket", label: { default: "To" }, type: "string", required: true }
      ],
      tools: [],
      sourceBlueprint: { manualEditsAllowed: true, writeMode: "mutable" }
    } as typeof ontology.objectTypes[number]);
    ontology.links.push({
      id: "Ticket.related",
      label: { default: "Related" },
      description: { default: "" },
      from: "Ticket",
      to: "Ticket",
      cardinality: "many_to_many",
      dataSources: ["ticket-link-ds"],
      resolverTools: [],
      implemented: true,
      backingObject: {
        objectTypeId: "TicketRelation",
        fromProperty: "fromTicket",
        toProperty: "toTicket"
      }
    });
    ontology.sourceMappings.push({
      ...ontology.sourceMappings[0]!,
      id: "ticket-link-source",
      entityId: "tracker:relations",
      dataSourceId: "ticket-link-ds",
      targetObjectTypeId: "TicketRelation",
      fields: [
        { sourceField: "id", targetPropertyId: "relationId" },
        { sourceField: "from_id", targetPropertyId: "fromTicket" },
        { sourceField: "to_id", targetPropertyId: "toTicket" }
      ]
    });
    const registry = dataConnectionRegistry();
    registry.sources[0]!.objectRefs!.push("tracker:relations");
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontology },
      dataConnection: {
        registry: async () => registry,
        writeBackRecords: async (request) => {
          submitted = request;
          return writeBackResponse(request);
        }
      }
    });
    const context = executionContext();
    context.editPlan.edits = [{
      id: "link-ticket",
      kind: "create_link",
      linkTypeId: "Ticket.related",
      source: { objectTypeId: "Ticket", objectId: "T-1" },
      target: { objectTypeId: "Ticket", objectId: "T-2" }
    }];

    const validation = await applier.validate(context);
    assert.equal(validation.ok, true, validation.blockers.join("; "));
    assert.equal((await applier.apply(context, currentExecutionOptions())).ok, true);
    assert.equal(submitted?.objectRef, "tracker:relations");
    assert.equal(submitted?.action, "create");
    assert.deepEqual(submitted?.records, [{ fields: { from_id: "T-1", to_id: "T-2" } }]);
  });

  it("deletes a link only after resolving exactly one authorized backing object", async () => {
    let submitted: DataConnectionWriteBackRequest | undefined;
    let queryRequest: Record<string, unknown> | undefined;
    let queryAccess: Record<string, unknown> | undefined;
    const ontology = ontologyRegistry();
    addTicketRelationBacking(ontology);
    const registry = dataConnectionRegistry();
    registry.sources[0]!.objectRefs!.push("tracker:relations");
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontology },
      objects: {
        query: async (request, access) => {
          queryRequest = request as unknown as Record<string, unknown>;
          queryAccess = access as unknown as Record<string, unknown>;
          return {
            items: [{ objectTypeId: "TicketRelation", objectId: "REL-42", properties: {} }],
            page: { limit: 1, nextCursor: null },
            total: 1
          } as never;
        }
      },
      dataConnection: {
        registry: async () => registry,
        writeBackRecords: async (request) => {
          submitted = request;
          return writeBackResponse(request);
        }
      }
    });
    const context = executionContext();
    context.editPlan.edits = [{
      id: "unlink-ticket",
      kind: "delete_link",
      linkTypeId: "Ticket.related",
      source: { objectTypeId: "Ticket", objectId: "T-1" },
      target: { objectTypeId: "Ticket", objectId: "T-2" }
    }];

    const validation = await applier.validate(context);
    assert.equal(validation.ok, true, validation.blockers.join("; "));
    assert.equal(queryRequest, undefined);
    assert.match(validation.warnings.join(" "), /deferred until current-principal authorization/);
    assert.equal((await applier.apply(context, currentExecutionOptions())).ok, true);
    assert.deepEqual((queryRequest as Record<string, unknown> | undefined)?.filters, { fromTicket: "T-1", toTicket: "T-2" });
    assert.deepEqual((queryAccess?.principal as { groups?: string[] } | undefined)?.groups, ["operators"]);
    assert.equal(submitted?.action, "delete");
    assert.deepEqual(submitted?.records, [{ recordId: "REL-42", fields: {} }]);
  });

  it("bounds backing-object resolution across large link edit plans", async () => {
    let queryCalls = 0;
    let activeQueries = 0;
    let peakQueries = 0;
    const ontology = ontologyRegistry();
    addTicketRelationBacking(ontology);
    const registry = dataConnectionRegistry();
    registry.sources[0]!.objectRefs!.push("tracker:relations");
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontology },
      objects: {
        query: async () => {
          queryCalls += 1;
          const callNumber = queryCalls;
          activeQueries += 1;
          peakQueries = Math.max(peakQueries, activeQueries);
          await Promise.resolve();
          activeQueries -= 1;
          return {
            items: [{ objectTypeId: "TicketRelation", objectId: `REL-${callNumber}`, properties: {} }],
            page: { limit: 1, nextCursor: null },
            total: 1
          } as never;
        }
      },
      dataConnection: {
        registry: async () => registry,
        writeBackRecords: async (request) => writeBackResponse(request)
      }
    });
    const context = executionContext();
    context.editPlan.edits = Array.from({ length: 24 }, (_, index) => ({
      id: `unlink-ticket-${index}`,
      kind: "delete_link" as const,
      linkTypeId: "Ticket.related",
      source: { objectTypeId: "Ticket", objectId: `T-${index}` },
      target: { objectTypeId: "Ticket", objectId: `T-${index + 1}` }
    }));

    const application = await applier.apply(context, currentExecutionOptions());

    assert.equal(application.ok, true, application.blockers.join("; "));
    assert.equal(queryCalls, context.editPlan.edits.length);
    assert.equal(peakQueries, DATA_CONNECTION_FUNCTION_EDIT_RESOLUTION_CONCURRENCY);
  });

  it("submits object deletes through a governed-delete capable source", async () => {
    let submitted: DataConnectionWriteBackRequest | undefined;
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async (request) => {
          submitted = request;
          return writeBackResponse(request);
        }
      }
    });
    const context = executionContext();
    context.editPlan.edits = [{
      id: "delete-ticket",
      kind: "delete_object",
      objectTypeId: "Ticket",
      objectId: "T-2"
    }];
    const validation = await applier.validate(context);
    assert.deepEqual(validation, { ok: true, blockers: [], warnings: [] });

    const application = await applier.apply(context, currentExecutionOptions());
    assert.equal(application.ok, true);
    assert.equal(submitted?.action, "delete");
    assert.deepEqual(submitted?.records, [{ recordId: "T-2", fields: {} }]);
  });

  it("uses connector-returned authoritative IDs for created objects", async () => {
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async (request) => {
          const response = writeBackResponse(request);
          response.connector.writes[0]!.recordId = "T-canonical-42";
          return response;
        }
      }
    });
    const context = executionContext();
    context.editPlan.edits = [{
      id: "create-ticket",
      kind: "create_object",
      objectTypeId: "Ticket",
      objectId: "client-generated-id",
      properties: { priority: "high" }
    }];

    const application = await applier.apply(context, currentExecutionOptions());

    assert.equal(application.ok, true);
    assert.deepEqual(application.createdObjects, [{
      editId: "create-ticket",
      objectTypeId: "Ticket",
      objectId: "T-canonical-42"
    }]);
  });

  it("fails closed after a create mutation when the connector omits its authoritative ID", async () => {
    const applier = createDataConnectionFunctionEditPlanApplier({
      ontology: { registry: () => ontologyRegistry() },
      dataConnection: {
        registry: async () => dataConnectionRegistry(),
        writeBackRecords: async (request) => writeBackResponse(request)
      }
    });
    const context = executionContext();
    context.editPlan.edits = [{
      id: "create-ticket",
      kind: "create_object",
      objectTypeId: "Ticket",
      objectId: "client-generated-id",
      properties: { priority: "high" }
    }];

    const application = await applier.apply(context, currentExecutionOptions());

    assert.equal(application.ok, false);
    assert.equal(application.mutationSubmitted, true);
    assert.equal(application.retryable, true);
    assert.equal(application.createdObjects, undefined);
    assert.match(application.blockers.join(" "), /without returning every authoritative created object ID/);
  });

  it("runs an approved Function Action through dry-run, outbox, and one live governed write", async () => {
    const requests: DataConnectionWriteBackRequest[] = [];
    const action = functionActionType();
    const dataConnection = {
      registry: async () => dataConnectionRegistry(),
      writeBackRecords: async (request: DataConnectionWriteBackRequest) => {
        requests.push(request);
        return writeBackResponse(request);
      }
    };
    const logicExecutor = createLogicFunctionActionExecutor({
      logic: {
        runFunction: async (request) => functionRunResponse(request.input)
      },
      actionTypes: () => [action],
      applier: createDataConnectionFunctionEditPlanApplier({
        ontology: { registry: () => ontologyRegistry() },
        dataConnection
      })
    });
    const services = createPlatformWriteProposalServices({
      objectWriteAuthorizer: async () => ({ blockers: [] }),
      actionTypes: () => [action],
      executor: createRoutedGovernedWriteExecutor([logicExecutor]),
      realWriteEnabled: () => true
    });
    const tenant = {
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "ontology",
      organizationId: "org-1",
      spaceId: "space-1"
    };
    const created = await services.writeProposals!.create({
      ...tenant,
      actionTypeId: action.id,
      question: "Resolve ticket?",
      rationale: "Approved operator change.",
      requestedBy: "user-1",
      parameters: {
        ticket: { objectTypeId: "Ticket", objectId: "T-1" },
        priority: "high"
      }
    }, action);
    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal",
      comment: "Independent review complete."
    }, {
      ...tenant,
      actor: "reviewer-1"
    });
    const queued = await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "verified",
      confirmRealWrite: true
    }, tenant);
    assert.equal(queued.result?.outbox?.status, "waiting_executor");
    assert.equal(requests.length, 0);

    const drained = await services.writeExecutions!.drainOutbox!({
      limit: 10,
      force: true
    }, tenant, currentExecutionOptions());
    assert.equal(drained.summary.executed, 1);
    assert.equal(drained.outbox[0]?.status, "executed");
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.idempotencyKey, `action-outbox:${drained.outbox[0]?.outboxId}`);
    assert.deepEqual(requests[0]?.records, [{
      recordId: "T-1",
      fields: { priority_field: "high" }
    }]);
  });
});

function executionContext(): LogicFunctionOntologyEditExecutionContext {
  return {
    actionTypeId: "Ticket.resolve",
    actionTypeVersion: "2.0.0",
    functionId: "logic.resolve-ticket",
    requestedFunctionVersion: "1.2.0",
    resolvedFunctionVersion: "1.2.0",
    functionRunId: "run-1",
    editPlan: {
      version: "1",
      edits: [{
        id: "update-ticket",
        kind: "update_object",
        objectTypeId: "Ticket",
        objectId: "T-1",
        properties: { priority: "high" }
      }]
    },
    editPlanDigest: `sha256:${"a".repeat(64)}`,
    idempotencyKey: "action-outbox:outbox-1",
    actor: "user-1",
    projectId: "project-1",
    resourceId: "resource-1",
    resourceType: "ontology",
    organizationId: "org-1",
    spaceId: "space-1"
  };
}

function functionActionType(): ActionTypeDefinition {
  return {
    id: "Ticket.resolve",
    version: "2.0.0",
    title: "Resolve ticket",
    description: "",
    projectId: "project-1",
    resourceId: "resource-1",
    resourceType: "ontology",
    operation: "unknown",
    objectTypes: ["Ticket"],
    ontology: {
      primaryObjectType: "Ticket",
      affectedObjectTypes: ["Ticket"],
      effectObjectTypes: ["Ticket"]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "TEST_FUNCTION_ACTION_WRITE",
    parameters: [
      { id: "ticket", label: "Ticket", type: "object_ref", objectType: "Ticket", required: true },
      { id: "priority", label: "Priority", type: "string", required: true }
    ],
    validationRules: [],
    effects: [{
      id: "resolve-function",
      kind: "function",
      target: "logic.resolve-ticket",
      description: "Resolve ticket",
      function: {
        functionId: "logic.resolve-ticket",
        version: "1.2.0",
        autoUpgrade: false,
        inputMappings: [
          { functionInputId: "ticket", parameterId: "ticket" },
          { functionInputId: "priority", parameterId: "priority" }
        ],
        provenanceObjectTypeIds: ["Ticket"]
      }
    }],
    requiredToolboxes: [],
    executor: {
      name: "logic_function",
      supported: true,
      notes: []
    },
    guardrails: []
  };
}

function functionRunResponse(input: Record<string, unknown>): LogicFunctionRunResponse {
  const ticket = input.ticket as { objectId?: string };
  return {
    ok: true,
    run: {
      runId: "run-integration",
      functionId: "logic.resolve-ticket",
      functionVersion: "1.2.0",
      status: "completed",
      mode: "read_only",
      actor: "user-1",
      startedAt: "2026-07-28T00:00:00.000Z",
      completedAt: "2026-07-28T00:00:01.000Z",
      input,
      outputs: {
        ontologyEditPlan: {
          version: "1",
          edits: [{
            id: "update-ticket",
            kind: "update_object",
            objectTypeId: "Ticket",
            objectId: ticket.objectId,
            properties: { priority: input.priority }
          }]
        }
      },
      blocks: [],
      trace: [],
      problems: [],
      proposalRequired: false,
      audit: {
        toolCalls: 0,
        actionProposals: 0,
        llmBlocks: 0
      }
    }
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [{
      id: "Ticket",
      label: { default: "Ticket" },
      description: { default: "" },
      category: "entity",
      primaryKey: "ticketId",
      displayField: "title",
      dataSources: ["ticket-ds"],
      properties: [
        { id: "ticketId", label: { default: "ID" }, type: "string", required: true },
        { id: "priority", label: { default: "Priority" }, type: "string", required: false }
      ],
      tools: [],
      sourceBlueprint: {
        manualEditsAllowed: true,
        writeMode: "mutable"
      }
    }],
    sourceMappings: [{
      id: "ticket-source",
      label: { default: "Tickets" },
      description: { default: "" },
      sourceId: "source-codebeamer",
      artifactId: "artifact-1",
      entityId: "tracker:4322",
      dataSourceId: "ticket-ds",
      status: "active",
      targetObjectTypeId: "Ticket",
      primaryKeyField: "id",
      fields: [
        { sourceField: "id", targetPropertyId: "ticketId" },
        { sourceField: "priority_field", targetPropertyId: "priority" }
      ],
      evidence: []
    }],
    dataSources: [{
      id: "ticket-ds",
      label: { default: "Tickets" },
      kind: "direct",
      status: "ready",
      description: { default: "" },
      evidence: []
    }],
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-28T00:00:00.000Z",
    version: "1",
    summary: {
      objectTypes: 1,
      links: 0,
      dataSources: 1,
      queryPatterns: 0,
      ready: 1,
      partial: 0,
      blocked: 0
    },
    links: [],
    queryPatterns: [],
    configuration: {
      source: "configured",
      file: "",
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      audit: []
    }
  } as unknown as OntologyRegistryResponse;
}

function addTicketRelationBacking(ontology: OntologyRegistryResponse): void {
  ontology.objectTypes.push({
    id: "TicketRelation",
    label: { default: "Ticket relation" },
    description: { default: "" },
    category: "entity",
    primaryKey: "relationId",
    displayField: "relationId",
    dataSources: ["ticket-link-ds"],
    properties: [
      { id: "relationId", label: { default: "ID" }, type: "string", required: true },
      { id: "fromTicket", label: { default: "From" }, type: "string", required: true },
      { id: "toTicket", label: { default: "To" }, type: "string", required: true }
    ],
    tools: [],
    sourceBlueprint: { manualEditsAllowed: true, writeMode: "mutable" }
  } as typeof ontology.objectTypes[number]);
  ontology.links.push({
    id: "Ticket.related",
    label: { default: "Related" },
    description: { default: "" },
    from: "Ticket",
    to: "Ticket",
    cardinality: "many_to_many",
    dataSources: ["ticket-link-ds"],
    resolverTools: [],
    implemented: true,
    backingObject: {
      objectTypeId: "TicketRelation",
      fromProperty: "fromTicket",
      toProperty: "toTicket"
    }
  });
  ontology.sourceMappings.push({
    ...ontology.sourceMappings[0]!,
    id: "ticket-link-source",
    entityId: "tracker:relations",
    dataSourceId: "ticket-link-ds",
    targetObjectTypeId: "TicketRelation",
    fields: [
      { sourceField: "id", targetPropertyId: "relationId" },
      { sourceField: "from_id", targetPropertyId: "fromTicket" },
      { sourceField: "to_id", targetPropertyId: "toTicket" }
    ]
  });
}

function dataConnectionRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-07-28T00:00:00.000Z",
    version: "1",
    summary: {
      sources: 1,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-codebeamer",
      name: "Codebeamer",
      kind: "codebeamer-rest",
      status: "ready",
      runtime: "remote",
      system: "Codebeamer",
      description: "",
      owner: "platform",
      authMode: "oauth2",
      ontologyDataSources: ["ticket-ds"],
      capabilities: ["governed_writeback", "governed_delete", "governed_link_writeback"],
      syncIds: [],
      agentIds: [],
      webhookIds: [],
      objectRefs: ["tracker:4322"],
      health: {
        state: "healthy",
        checkedAt: "2026-07-28T00:00:00.000Z",
        message: "ready"
      }
    }],
    sourceTypes: [{
      id: "codebeamer-rest",
      name: "Codebeamer",
      description: "",
      category: "application",
      capabilities: ["governed_writeback", "governed_delete", "governed_link_writeback"],
      authModes: ["oauth2"],
      status: "ready"
    }],
    sourceInstances: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      source: "configured",
      file: "",
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "vault",
      writebackPolicy: "governed",
      audit: []
    },
    gaps: [],
    nextActions: []
  } as unknown as DataConnectionRegistryResponse;
}

function writeBackResponse(request: DataConnectionWriteBackRequest): DataConnectionWriteBackResponse {
  return {
    ok: true,
    kind: "data_connection_writeback",
    generatedAt: "2026-07-28T00:00:01.000Z",
    proposal: {
      proposalId: "dc-proposal-1",
      status: "execution_recorded",
      approvalRequired: true,
      executionMode: "live_write",
      title: "Function edits",
      target: request.objectRef,
      requestedBy: request.requestedBy,
      createdAt: "2026-07-28T00:00:00.000Z",
      dryRun: false,
      nextActions: []
    },
    connector: {
      ok: true,
      operation: "writeBackRecords",
      action: request.action,
      dryRun: false,
      generatedAt: "2026-07-28T00:00:01.000Z",
      diagnostics: [],
      writes: request.records.map((record) => ({
        recordId: record.recordId,
        objectRef: request.objectRef,
        status: "completed",
        dryRun: false,
        detail: "updated",
        blockers: []
      }))
    },
    operation: {
      operationId: "operation-1",
      type: "write_back",
      targetId: request.objectRef,
      targetName: request.objectRef,
      status: "completed",
      detail: "updated",
      diagnostics: [],
      startedAt: "2026-07-28T00:00:00.000Z",
      finishedAt: "2026-07-28T00:00:01.000Z"
    },
    summary: {
      requested: request.records.length,
      completed: request.records.length,
      blocked: 0,
      dryRun: false
    }
  } as unknown as DataConnectionWriteBackResponse;
}

function currentExecutionOptions() {
  return {
    resolvePrincipal: async (principalId: string) => ({
      id: principalId,
      groups: ["operators"],
      source: "verified_session" as const
    })
  };
}
