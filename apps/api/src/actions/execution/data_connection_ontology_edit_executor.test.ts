import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type {
  DataConnectionWriteBackRequest,
  DataConnectionWriteBackResponse
} from "#shared/data-connection";
import type {
  ActionTypeDefinition,
  WriteExecutionOutboxRecord,
  WriteExecutorDryRunResult,
  WriteProposalRecord
} from "#shared/actions";
import { createDataConnectionOntologyEditExecutor } from "./data_connection_ontology_edit_executor.js";
import { createPlatformWriteProposalServices } from "../proposals/write_proposal_service.js";

describe("Data Connection ontology edit Action executor", () => {
  it("resolves the configured source in tenant scope without submitting a dry-run mutation", async () => {
    let registryScope: DataConnectionProjectScope | undefined;
    let writeCalls = 0;
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async (scope: DataConnectionProjectScope | undefined) => {
        registryScope = scope;
        return registry();
      },
      writeBackRecords: async () => {
        writeCalls += 1;
        return writeBackResponse();
      }
    } as unknown as DataConnectionService);

    const result = await executor.dryRun(proposal());

    assert.equal(result.ok, true);
    assert.equal(result.mutationSubmitted, false);
    assert.equal(writeCalls, 0);
    assert.deepEqual(registryScope, {
      projectId: "project-one",
      resourceId: "action-resource",
      resourceType: "action-type",
      actor: "operator-one",
      organizationId: "org-one",
      spaceId: "space-one",
      sourceAccessMode: "operate"
    });
    const preview = result.payloadPreview as {
      request: DataConnectionWriteBackRequest;
      source: { sourceId: string };
    };
    assert.equal(preview.source.sourceId, "source-one");
    assert.deepEqual(preview.request.records, [{
      recordId: "record-42",
      fields: { status: "approved" },
      expectedRevision: "7"
    }]);
  });

  it("submits one live write with stable outbox idempotency and verified scope", async () => {
    const requests: DataConnectionWriteBackRequest[] = [];
    const service = {
      registry: async () => registry(),
      writeBackRecords: async (request: DataConnectionWriteBackRequest) => {
        requests.push(request);
        return writeBackResponse();
      }
    } as unknown as DataConnectionService;
    const executor = createDataConnectionOntologyEditExecutor(service);
    const dryRun = await executor.dryRun(proposal());
    const result = await executor.execute!(outbox(dryRun));

    assert.equal(result.ok, true);
    assert.equal(result.executed, true);
    assert.equal(result.mutationSubmitted, true);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0], {
      sourceTypeId: "codebeamer-rest",
      idempotencyKey: "action-outbox:outbox-one",
      objectRef: "tracker:4322",
      action: "update",
      records: [{
        recordId: "record-42",
        fields: { status: "approved" },
        expectedRevision: "7"
      }],
      dryRun: false,
      justification: "Update the governed tracker item.",
      requestedBy: "operator-one",
      projectId: "project-one",
      resourceId: "action-resource",
      resourceType: "action-type",
      organizationId: "org-one",
      spaceId: "space-one"
    });
  });

  it("fails closed when the configured source is not explicitly bound to the object ref", async () => {
    const currentRegistry = registry();
    currentRegistry.sources[0]!.objectRefs = ["tracker:other"];
    let writeCalls = 0;
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => currentRegistry,
      writeBackRecords: async () => {
        writeCalls += 1;
        return writeBackResponse();
      }
    } as unknown as DataConnectionService);

    const result = await executor.dryRun(proposal());

    assert.equal(result.ok, false);
    assert.match(result.blockers.join(" "), /not explicitly bound/);
    assert.equal(writeCalls, 0);
  });

  it("fails closed when an update has no record id", async () => {
    const input = proposal();
    delete input.parameters?.record;
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => writeBackResponse()
    } as unknown as DataConnectionService);

    const readiness = executor.readiness!(input);
    const dryRun = await executor.dryRun(input);

    assert.match(readiness.blockers?.join(" ") ?? "", /record id/);
    assert.equal(dryRun.ok, false);
  });

  it("builds a create write without fabricating a record id", async () => {
    const input = proposal();
    input.executorBinding!.dataConnection = {
      sourceTypeId: "codebeamer-rest",
      sourceId: "source-one",
      objectRef: "tracker:4322",
      action: "create",
      createdObjectTypeId: "tracker-item",
      objectStorageVersion: "osv2"
    };
    input.actions[0]!.ruleKind = "create";
    delete input.actions[0]!.objectParameterId;
    input.actions[0]!.payloadPreview = {
      summary: "New governed item",
      status: "draft"
    };
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => writeBackResponse()
    } as unknown as DataConnectionService);

    const dryRun = await executor.dryRun(input);
    const preview = dryRun.payloadPreview as { request: DataConnectionWriteBackRequest };

    assert.equal(dryRun.ok, true);
    assert.deepEqual(preview.request.records, [{
      fields: {
        summary: "New governed item",
        status: "draft"
      }
    }]);

    const result = await executor.execute!(outbox(dryRun, input));
    assert.equal(result.ok, true);
    assert.deepEqual(result.createdObjects, [{
      editId: "update_tracker_item",
      objectTypeId: "tracker-item",
      objectId: "record-42"
    }]);
  });

  it("fails closed after create when the connector omits the authoritative object id", async () => {
    const input = proposal();
    input.executorBinding!.dataConnection = {
      sourceTypeId: "codebeamer-rest",
      sourceId: "source-one",
      objectRef: "tracker:4322",
      action: "create",
      createdObjectTypeId: "tracker-item",
      objectStorageVersion: "osv2"
    };
    input.actions[0]!.ruleKind = "create";
    delete input.actions[0]!.objectParameterId;
    const response = writeBackResponse();
    delete response.connector.writes[0]!.recordId;
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => response
    } as unknown as DataConnectionService);
    const dryRun = await executor.dryRun(input);

    const result = await executor.execute!(outbox(dryRun, input));

    assert.equal(result.ok, false);
    assert.equal(result.mutationSubmitted, true);
    assert.equal(result.retryable, true);
    assert.match(result.blockers.join(" "), /without returning an authoritative created object ID/);
  });

  it("enforces the official current-storage per-object edit limit", async () => {
    const input = proposal();
    input.actions[0]!.payloadPreview = { description: "x".repeat(3 * 1024 * 1024) };
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => writeBackResponse()
    } as unknown as DataConnectionService);

    const oversized = await executor.dryRun(input);
    assert.equal(oversized.ok, false);
    assert.match(oversized.blockers.join(" "), /exceeds the 3,145,728 byte object edit limit/);

    input.actions[0]!.payloadPreview = { description: "x".repeat(3 * 1024 * 1024 - 32) };
    const withinLimit = await executor.dryRun(input);
    assert.equal(withinLimit.ok, true);
  });

  it("fails closed when the object storage generation is missing", async () => {
    const input = proposal();
    delete input.executorBinding!.dataConnection!.objectStorageVersion;
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => writeBackResponse()
    } as unknown as DataConnectionService);

    const readiness = executor.readiness!(input);
    const dryRun = await executor.dryRun(input);

    assert.match((readiness.blockers ?? []).join(" "), /current object storage/);
    assert.equal(dryRun.ok, false);
  });

  it("records connector revision conflicts as terminal blocked execution evidence", async () => {
    const conflict = writeBackResponse();
    conflict.ok = false;
    conflict.connector.ok = false;
    conflict.connector.writes[0] = {
      recordId: "record-42",
      objectRef: "tracker:4322",
      expectedRevision: "7",
      currentRevision: "8",
      status: "blocked",
      dryRun: false,
      detail: "Revision conflict.",
      blockers: ["Expected revision 7 no longer matches the current record revision."]
    };
    conflict.summary = { requested: 1, completed: 0, blocked: 1, dryRun: false };
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => conflict
    } as unknown as DataConnectionService);
    const dryRun = await executor.dryRun(proposal());

    const result = await executor.execute!(outbox(dryRun));

    assert.equal(result.ok, false);
    assert.equal(result.executed, false);
    assert.equal(result.mutationSubmitted, true);
    assert.equal(result.retryable, false);
    assert.match(result.blockers.join(" "), /revision 7/);
    assert.deepEqual(result.responsePreview, {
      proposalId: "dcwb-one",
      operationId: "operation-one",
      summary: { requested: 1, completed: 0, blocked: 1, dryRun: false },
      blockedWrites: [{
        recordId: "record-42",
        objectRef: "tracker:4322",
        expectedRevision: "7",
        currentRevision: "8",
        detail: "Revision conflict.",
        blockers: ["Expected revision 7 no longer matches the current record revision."]
      }]
    });
  });

  it("runs a published Action through approval, immutable dry-run, outbox, and one live write", async () => {
    const requests: DataConnectionWriteBackRequest[] = [];
    const dataConnection = {
      registry: async () => registry(),
      writeBackRecords: async (request: DataConnectionWriteBackRequest) => {
        requests.push(request);
        return writeBackResponse();
      }
    } as unknown as DataConnectionService;
    const actionType = dataConnectionActionType();
    const services = createPlatformWriteProposalServices({
      objectWriteAuthorizer: async () => ({ blockers: [] }),
      actionTypes: () => [actionType],
      executor: createDataConnectionOntologyEditExecutor(dataConnection),
      realWriteEnabled: () => true
    });
    const tenantScope = {
      projectId: "project-one",
      resourceId: "action-resource",
      resourceType: "action-type",
      organizationId: "org-one",
      spaceId: "space-one"
    };
    const created = await services.writeProposals!.create({
      ...tenantScope,
      actionTypeId: actionType.id,
      question: "Update tracker status?",
      rationale: "Update the governed tracker item.",
      requestedBy: "operator-one",
      parameters: {
        record: { objectId: "record-42", objectTypeId: "TrackerItem" },
        revision: "7",
        status: "approved"
      }
    }, actionType);
    assert.deepEqual(created.proposal.executorBinding, actionType.executor);

    await services.writeProposals!.approve(created.proposal.proposalId, {
      attestation: "decide_as_current_principal",
      comment: "Approved after independent review."
    }, {
      ...tenantScope,
      actor: "reviewer-two"
    });
    const queued = await services.writeExecutions!.execute(created.proposal.proposalId, {
      approvalSecret: "verified-approval",
      confirmRealWrite: true
    }, tenantScope);
    assert.equal(queued.result?.outbox?.status, "waiting_executor");
    assert.equal(requests.length, 0);

    const drained = await services.writeExecutions!.drainOutbox!({
      limit: 10,
      force: true
    }, tenantScope, {
      resolvePrincipal: async (principalId) => ({ id: principalId, source: "verified_session" })
    });
    assert.equal(drained.summary.executed, 1);
    assert.equal(drained.outbox[0]?.status, "executed");
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.idempotencyKey, `action-outbox:${drained.outbox[0]?.outboxId}`);
    assert.equal(requests[0]?.organizationId, "org-one");
    assert.equal(requests[0]?.spaceId, "space-one");
  });

  it("executes several ordered update rules for one object as one connector record", async () => {
    const actionType = dataConnectionActionType();
    actionType.effects.push({
      id: "enforce-reviewed-status",
      kind: "update",
      target: "TrackerItem",
      targetObjectTypeId: "TrackerItem",
      objectParameterId: "record",
      description: "Enforce reviewed status",
      propertyMappings: [{
        propertyId: "status",
        value: { source: "static", value: "reviewed" }
      }, {
        propertyId: "updatedBy",
        value: { source: "current_user" }
      }]
    });
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => writeBackResponse()
    } as unknown as DataConnectionService);
    const services = createPlatformWriteProposalServices({
      objectWriteAuthorizer: async () => ({ blockers: [] }),
      actionTypes: () => [actionType],
      executor
    });
    const created = await services.writeProposals!.create({
      projectId: "project-one",
      resourceId: "action-resource",
      resourceType: "action-type",
      organizationId: "org-one",
      spaceId: "space-one",
      actionTypeId: actionType.id,
      question: "Apply ordered tracker updates?",
      rationale: "Compile the rules before connector execution.",
      requestedBy: "operator-one",
      parameters: {
        record: { objectId: "record-42", objectTypeId: "TrackerItem" },
        revision: "7",
        status: "approved"
      }
    }, actionType);

    assert.equal(created.proposal.actions.length, 1);
    assert.deepEqual(created.proposal.actions[0]?.sourceRuleIds, [
      "update-tracker-item",
      "enforce-reviewed-status"
    ]);
    const dryRun = await executor.dryRun(created.proposal);
    const preview = dryRun.payloadPreview as { request: DataConnectionWriteBackRequest };
    assert.equal(dryRun.ok, true, dryRun.blockers.join(" "));
    assert.deepEqual(preview.request.records, [{
      recordId: "record-42",
      fields: { status: "reviewed", updatedBy: "operator-one" },
      expectedRevision: "7"
    }]);
  });

  it("submits distinct Action object edits as one reconciliation-governed connector batch", async () => {
    const actionType = multiRecordDataConnectionActionType();
    const response = writeBackResponse();
    response.summary = { requested: 2, completed: 2, blocked: 0, dryRun: false };
    response.connector.writes.push({
      recordId: "record-43",
      objectRef: "tracker:4322",
      status: "completed",
      dryRun: false,
      detail: "Updated.",
      blockers: []
    });
    const requests: DataConnectionWriteBackRequest[] = [];
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async (request: DataConnectionWriteBackRequest) => {
        requests.push(request);
        return response;
      }
    } as unknown as DataConnectionService);
    const services = createPlatformWriteProposalServices({
      objectWriteAuthorizer: async () => ({ blockers: [] }),
      actionTypes: () => [actionType],
      executor
    });
    const created = await services.writeProposals!.create({
      projectId: "project-one",
      resourceId: "action-resource",
      resourceType: "action-type",
      organizationId: "org-one",
      spaceId: "space-one",
      actionTypeId: actionType.id,
      question: "Update two tracker records?",
      rationale: "Apply one governed multi-record request.",
      requestedBy: "operator-one",
      parameters: {
        record: { objectId: "record-42", objectTypeId: "TrackerItem" },
        otherRecord: { objectId: "record-43", objectTypeId: "TrackerItem" },
        revision: "7",
        otherRevision: "3",
        status: "approved",
        otherStatus: "closed"
      }
    }, actionType);

    assert.deepEqual(created.proposal.actions.map((action) => action.target), [
      "TrackerItem/record-42",
      "TrackerItem/record-43"
    ]);
    const dryRun = await executor.dryRun(created.proposal);
    const preview = dryRun.payloadPreview as { request: DataConnectionWriteBackRequest };
    assert.equal(dryRun.ok, true, dryRun.blockers.join(" "));
    assert.deepEqual(preview.request.records, [{
      recordId: "record-42",
      fields: { status: "approved" },
      expectedRevision: "7"
    }, {
      recordId: "record-43",
      fields: { status: "closed" },
      expectedRevision: "3"
    }]);

    const result = await executor.execute!(outbox(dryRun, created.proposal));
    assert.equal(result.executed, true);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.records.length, 2);
  });

  it("records partial multi-record completion and blocks automatic replay", async () => {
    const input = proposal();
    input.executorBinding!.dataConnection!.multiRecordWriteMode = "partial_with_reconciliation";
    delete input.executorBinding!.dataConnection!.expectedRevisionParameterId;
    input.executorBinding!.dataConnection!.expectedRevisionParameterIdsByObjectParameterId = {
      record: "revision",
      otherRecord: "otherRevision"
    };
    input.parameters!.otherRecord = { objectId: "record-43", objectTypeId: "tracker-item" };
    input.parameters!.otherRevision = "3";
    input.actions.push({
      id: "update_other_tracker_item",
      ruleKind: "update",
      objectParameterId: "otherRecord",
      label: "Update other tracker item",
      permission: "write",
      target: "tracker-item/record-43",
      payloadPreview: { status: "closed" },
      riskLevel: "medium"
    });
    const response = writeBackResponse();
    response.ok = false;
    response.connector.ok = false;
    response.connector.writes.push({
      recordId: "record-43",
      objectRef: "tracker:4322",
      status: "blocked",
      dryRun: false,
      detail: "Revision conflict.",
      blockers: ["Expected revision does not match."]
    });
    response.summary = { requested: 2, completed: 1, blocked: 1, dryRun: false };
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => response
    } as unknown as DataConnectionService);
    const dryRun = await executor.dryRun(input);

    const result = await executor.execute!(outbox(dryRun, input));

    assert.equal(result.ok, false);
    assert.equal(result.executed, false);
    assert.equal(result.mutationSubmitted, true, result.blockers.join(" "));
    assert.equal(result.retryable, false);
    assert.match(result.warnings.join(" "), /must not be replayed/);
    assert.deepEqual((result.responsePreview as { summary: unknown }).summary, {
      requested: 2,
      completed: 1,
      blocked: 1,
      dryRun: false
    });
  });

  it("submits prepared inline edits as one multi-record writeback request", async () => {
    const input = proposal();
    input.inlineEditBatch = {
      mode: "inline_edit",
      objectTypeId: "TrackerItem",
      objectParameterId: "record",
      effectId: "update_tracker_item",
      rows: [{
        rowId: "row-1",
        objectId: "record-42",
        parameters: { revision: "7", status: "approved" },
        fields: { status: "approved" }
      }, {
        rowId: "row-2",
        objectId: "record-43",
        parameters: { revision: "3", status: "closed" },
        fields: { status: "closed" }
      }]
    };
    input.parameters = undefined;
    input.actions[0]!.target = "TrackerItem/inline-edit-batch";
    input.actions[0]!.payloadPreview = {
      mode: "inline_edit",
      records: input.inlineEditBatch.rows
    };
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => registry(),
      writeBackRecords: async () => writeBackResponse()
    } as unknown as DataConnectionService);

    const readiness = executor.readiness!(input);
    const dryRun = await executor.dryRun(input);
    const preview = dryRun.payloadPreview as { request: DataConnectionWriteBackRequest };

    assert.deepEqual(readiness.blockers, []);
    assert.equal(dryRun.ok, true);
    assert.deepEqual(preview.request.records, [{
      recordId: "record-42",
      fields: { status: "approved" },
      expectedRevision: "7"
    }, {
      recordId: "record-43",
      fields: { status: "closed" },
      expectedRevision: "3"
    }]);
  });

  it("fails closed on branches unless the binding and live source advertise isolated writeback", async () => {
    const input = proposal();
    input.branchContext = {
      branchName: "feature/action-test",
      branchOwnerId: "owner-one",
      projectId: "project-one",
      indexedObjectTypeIds: ["TrackerItem"],
      resolvedAt: "2026-07-28T00:00:00.000Z"
    };
    const currentRegistry = registry();
    const executor = createDataConnectionOntologyEditExecutor({
      registry: async () => currentRegistry,
      writeBackRecords: async () => writeBackResponse()
    } as unknown as DataConnectionService);

    const blocked = await executor.dryRun(input);
    assert.equal(blocked.ok, false);
    assert.match(blocked.blockers.join(" "), /branch-isolated/);

    input.executorBinding!.dataConnection!.branchWritebackSupported = true;
    currentRegistry.sourceTypes[0]!.capabilities.push("governed_branch_writeback");
    const allowed = await executor.dryRun(input);
    const preview = allowed.payloadPreview as { request: DataConnectionWriteBackRequest };
    assert.equal(allowed.ok, true);
    assert.equal(preview.request.branchName, "feature/action-test");
  });
});

function proposal(): WriteProposalRecord {
  return {
    proposalId: "proposal-one",
    projectId: "project-one",
    resourceId: "action-resource",
    resourceType: "action-type",
    organizationId: "org-one",
    spaceId: "space-one",
    requestedBy: "operator-one",
    createdAt: "2026-07-25T00:00:00.000Z",
    status: "approved",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "Update tracker item",
    question: "Apply update?",
    operation: "unknown",
    actionTypeId: "update-tracker-item",
    actionTypeVersion: "1.0.0",
    executorBinding: {
      name: "data_connection_writeback",
      supported: true,
      notes: [],
      dataConnection: {
        sourceTypeId: "codebeamer-rest",
        sourceId: "source-one",
        objectRef: "tracker:4322",
        action: "update",
        objectStorageVersion: "osv2",
        recordIdParameterId: "record",
        expectedRevisionParameterId: "revision"
      }
    },
    target: "tracker:4322/record-42",
    rationale: "Update the governed tracker item.",
    parameters: {
      record: { objectId: "record-42", objectTypeId: "tracker-item" },
      revision: "7",
      status: "approved"
    },
    evidencePreview: [],
    actions: [{
      id: "update_tracker_item",
      ruleKind: "update",
      objectParameterId: "record",
      label: "Update tracker item",
      permission: "write",
      target: "tracker:4322/record-42",
      payloadPreview: { status: "approved" },
      riskLevel: "medium"
    }],
    approvalRequired: true,
    separationOfDuties: true,
    blockedReason: ""
  };
}

function dataConnectionActionType(): ActionTypeDefinition {
  return {
    id: "update-tracker-item",
    version: "1.0.0",
    title: "Update tracker item",
    description: "Update a governed tracker item.",
    projectId: "project-one",
    resourceId: "action-resource",
    resourceType: "action-type",
    operation: "update",
    objectTypes: ["TrackerItem"],
    ontology: {
      primaryObjectType: "TrackerItem",
      affectedObjectTypes: ["TrackerItem"],
      effectObjectTypes: ["TrackerItem"]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "TEST_DATA_CONNECTION_ACTION_WRITE",
    parameters: [{
      id: "record",
      label: "Record",
      type: "object_ref",
      objectType: "TrackerItem",
      required: true
    }, {
      id: "revision",
      label: "Revision",
      type: "string",
      required: false
    }, {
      id: "status",
      label: "Status",
      type: "string",
      required: true
    }],
    validationRules: [],
    effects: [{
      id: "update-tracker-item",
      kind: "update",
      target: "TrackerItem",
      targetObjectTypeId: "TrackerItem",
      objectParameterId: "record",
      description: "Update tracker item",
      propertyMappings: [{
        propertyId: "status",
        value: { source: "parameter", parameterId: "status" }
      }]
    }],
    requiredToolboxes: [],
    executor: {
      name: "data_connection_writeback",
      supported: true,
      notes: [],
      dataConnection: {
        sourceTypeId: "codebeamer-rest",
        sourceId: "source-one",
        objectRef: "tracker:4322",
        action: "update",
        objectStorageVersion: "osv2",
        recordIdParameterId: "record",
        expectedRevisionParameterId: "revision"
      }
    },
    guardrails: []
  };
}

function multiRecordDataConnectionActionType(): ActionTypeDefinition {
  const action = dataConnectionActionType();
  action.parameters.push({
    id: "otherRecord",
    label: "Other record",
    type: "object_ref",
    objectType: "TrackerItem",
    required: true
  }, {
    id: "otherStatus",
    label: "Other status",
    type: "string",
    required: true
  }, {
    id: "otherRevision",
    label: "Other revision",
    type: "string",
    required: true
  });
  action.effects.push({
    id: "update-other-tracker-item",
    kind: "update",
    target: "TrackerItem",
    targetObjectTypeId: "TrackerItem",
    objectParameterId: "otherRecord",
    description: "Update other tracker item",
    propertyMappings: [{
      propertyId: "status",
      value: { source: "parameter", parameterId: "otherStatus" }
    }]
  });
  delete action.executor!.dataConnection!.expectedRevisionParameterId;
  action.executor!.dataConnection!.expectedRevisionParameterIdsByObjectParameterId = {
    record: "revision",
    otherRecord: "otherRevision"
  };
  action.executor!.dataConnection!.multiRecordWriteMode = "partial_with_reconciliation";
  return action;
}

function outbox(
  dryRun: WriteExecutorDryRunResult,
  input: WriteProposalRecord = proposal()
): WriteExecutionOutboxRecord {
  return {
    outboxId: "outbox-one",
    proposalId: input.proposalId,
    requestedBy: input.requestedBy,
    projectId: input.projectId,
    resourceId: input.resourceId,
    resourceType: input.resourceType,
    organizationId: input.organizationId,
    spaceId: input.spaceId,
    operation: input.operation,
    actionTypeId: input.actionTypeId,
    actionTypeVersion: input.actionTypeVersion,
    executorBinding: input.executorBinding,
    status: "waiting_executor",
    attempt: 1,
    maxAttempts: 3,
    createdAt: "2026-07-25T00:00:00.000Z",
    updatedAt: "2026-07-25T00:00:00.000Z",
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: true,
    executorAttached: true,
    executorDryRun: dryRun
  };
}

function registry() {
  return {
    ok: true,
    kind: "data_connection_registry" as const,
    generatedAt: "2026-07-25T00:00:00.000Z",
    version: "test",
    summary: { sources: 1, syncs: 0, agents: 0, webhooks: 0, ready: 1, partial: 0, blocked: 0, planned: 0 },
    sources: [{
      id: "source-one",
      name: "Requirements",
      kind: "codebeamer-rest",
      status: "ready" as const,
      runtime: "external_http" as const,
      system: "Codebeamer",
      description: "Governed tracker",
      owner: "engineering",
      authMode: "basic" as const,
      ontologyDataSources: [],
      capabilities: ["governed_writeback"],
      syncIds: [],
      agentIds: [],
      webhookIds: [],
      objectRefs: ["tracker:4322"],
      health: { configured: true, diagnostics: [] }
    }],
    sourceInstances: [],
    sourceTypes: [{
      id: "codebeamer-rest",
      name: "Codebeamer",
      family: "ALM",
      status: "beta" as const,
      description: "Codebeamer",
      icon: "codebeamer",
      capabilities: ["governed_writeback"],
      workerSupport: ["local_runtime" as const],
      setupRequirements: []
    }],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay" as const,
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: { credentialStorage: "test", writebackPolicy: "governed", audit: [] },
    gaps: [],
    nextActions: []
  };
}

function writeBackResponse(): DataConnectionWriteBackResponse {
  return {
    ok: true,
    kind: "data_connection_writeback",
    generatedAt: "2026-07-25T00:00:01.000Z",
    proposal: {
      proposalId: "dcwb-one",
      status: "execution_recorded",
      approvalRequired: true,
      executionMode: "live_write",
      title: "Update Requirements",
      target: "tracker:4322",
      requestedBy: "operator-one",
      createdAt: "2026-07-25T00:00:01.000Z",
      dryRun: false,
      nextActions: []
    },
    connector: {
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-07-25T00:00:01.000Z",
      connectorId: "platform.codebeamer",
      sourceTypeId: "codebeamer-rest",
      operation: "writeBackRecords",
      diagnostics: [],
      action: "update",
      dryRun: false,
      writes: [{
        recordId: "record-42",
        objectRef: "tracker:4322",
        status: "completed",
        dryRun: false,
        detail: "Updated.",
        blockers: []
      }]
    },
    operation: {
      operationId: "operation-one",
      operationType: "writeback_records",
      targetKind: "connector_object",
      targetId: "tracker:4322",
      targetName: "Requirements",
      status: "completed",
      detail: "Updated.",
      diagnostics: [],
      icon: "edit",
      createdAt: "2026-07-25T00:00:01.000Z",
      finishedAt: "2026-07-25T00:00:01.000Z",
      provenance: {
        provider: "data_connection_operation",
        registryVersion: "test",
        configurationMode: "configured_overlay"
      }
    },
    summary: { requested: 1, completed: 1, blocked: 0, dryRun: false }
  };
}
