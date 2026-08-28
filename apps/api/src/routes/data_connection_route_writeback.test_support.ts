import type {
  DataConnectionConnectorAgentsResponse,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionSourceCredentialRotateRequest,
  DataConnectionSourceCredentialRotateResponse,
  DataConnectionWriteBackRequest,
  DataConnectionWriteBackResponse,
  DataConnectionWriteBackProposalDecisionRequest,
  DataConnectionWriteBackProposalDrainRequest,
  DataConnectionWriteBackProposalDrainResponse,
  DataConnectionWriteBackProposalExecutionRequest,
  DataConnectionWriteBackProposalExecutionResponse,
  DataConnectionWriteBackProposalResponse,
  DataConnectionWriteBackProposalsResponse
} from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../data_connection/scope/project_scope.js";

export function sourceCredentialRotateResponse(
  request: DataConnectionSourceCredentialRotateRequest
): DataConnectionSourceCredentialRotateResponse {
  return {
    ok: true,
    kind: "data_connection_source_credential_rotate",
    generatedAt: "2026-06-13T00:00:00.000Z",
    credential: {
      credentialId: `data-connection:source:${request.sourceId}:credential`,
      sourceId: request.sourceId,
      sourceName: request.sourceId,
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {}),
      authMode: "basic",
      required: true,
      status: "configured",
      secretRef: {
        kind: "platform_secret_ref",
        scope: "platform",
        purpose: "data_connection_credential",
        ref: `data-connection:source:${request.sourceId}:credential`,
        status: "configured"
      },
      diagnostics: ["Credential metadata is configured in the platform secret boundary."],
      generatedAt: "2026-06-13T00:00:00.000Z"
    }
  };
}

export function writeBackResponse(request: DataConnectionWriteBackRequest): DataConnectionWriteBackResponse {
  return {
    ok: true,
    kind: "data_connection_writeback",
    generatedAt: "2026-06-13T00:00:00.000Z",
    proposal: {
      proposalId: "dcwb-operation-writeback",
      status: "dry_run_ready",
      approvalRequired: true,
      executionMode: "dry_run",
      title: "Update tracker:4322",
      target: request.objectRef,
      createdAt: "2026-06-13T00:00:00.000Z",
      dryRun: request.dryRun ?? true,
      nextActions: ["Review the dry-run result."]
    },
    connector: {
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-13T00:00:00.000Z",
      connectorId: "platform.codebeamer",
      sourceTypeId: request.sourceTypeId,
      operation: "writeBackRecords",
      diagnostics: [],
      action: request.action,
      dryRun: request.dryRun ?? true,
      writes: request.records.map((record) => ({
        ...(record.recordId ? { recordId: record.recordId } : {}),
        objectRef: request.objectRef,
        status: "completed",
        dryRun: request.dryRun ?? true,
        detail: "planned",
        blockers: []
      }))
    },
    operation: {
      operationId: "operation-writeback",
      operationType: "writeback_records",
      targetKind: "connector_object",
      targetId: request.objectRef,
      targetName: request.objectRef,
      status: "completed",
      detail: "planned",
      diagnostics: [],
      icon: "clipboard",
      createdAt: "2026-06-13T00:00:00.000Z",
      finishedAt: "2026-06-13T00:00:00.000Z",
      projectId: request.projectId,
      resourceId: request.resourceId,
      resourceType: request.resourceType,
      provenance: {
        provider: "data_connection_operation",
        registryVersion: "test",
        configurationMode: "configuration_required"
      }
    },
    summary: {
      requested: request.records.length,
      completed: request.records.length,
      blocked: 0,
      dryRun: request.dryRun ?? true
    }
  };
}

export function writeBackProposalsResponse(scope: DataConnectionProjectScope): DataConnectionWriteBackProposalsResponse {
  return {
    ok: true,
    kind: "data_connection_writeback_proposals",
    generatedAt: "2026-06-13T00:00:00.000Z",
    proposals: [writeBackProposalRecord("dry_run_ready", {}, scope)],
    auditTrail: [{
      proposalId: "dcwb-operation-writeback",
      event: "created",
      at: "2026-06-13T00:00:00.000Z",
      ...(scope.actor ? { actor: scope.actor } : {}),
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      operationId: "operation-writeback",
      status: "dry_run_ready",
      recordCount: 1,
      completedCount: 1,
      blockedCount: 0,
      reason: "Review the dry-run result."
    }],
    summary: {
      total: 1,
      review: 1,
      approved: 0,
      runnable: 0,
      waitingRetry: 0,
      failed: 0,
      executed: 0,
      rejected: 0,
      fieldConflicts: 0,
      editedResolutions: 0
    }
  };
}

export function writeBackProposalResponse(
  status: "approved" | "rejected",
  request: DataConnectionWriteBackProposalDecisionRequest,
  scope: DataConnectionProjectScope,
  overrides: Partial<DataConnectionWriteBackProposalsResponse["proposals"][number]> = {}
): DataConnectionWriteBackProposalResponse {
  return {
    ok: true,
    kind: "data_connection_writeback_proposal",
    generatedAt: "2026-06-13T00:00:00.000Z",
    proposal: {
      ...writeBackProposalRecord(status, request, scope),
      ...overrides
    }
  };
}

export function writeBackProposalExecutionResponse(
  request: DataConnectionWriteBackProposalExecutionRequest,
  scope: DataConnectionProjectScope
): DataConnectionWriteBackProposalExecutionResponse {
  return {
    ok: true,
    kind: "data_connection_writeback_proposal_execution",
    generatedAt: "2026-06-13T00:00:00.000Z",
    proposal: {
      ...writeBackProposalRecord("execution_recorded", request, scope),
      executionOperationId: "operation-live-writeback",
      executedAt: "2026-06-13T00:01:00.000Z",
      ...(request.actor ? { executedBy: request.actor } : {}),
      ...(request.reason ? { executionReason: request.reason } : {})
    },
    connector: {
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-13T00:01:00.000Z",
      connectorId: "platform.codebeamer",
      sourceTypeId: "codebeamer-rest",
      operation: "writeBackRecords",
      diagnostics: [],
      action: "update",
      dryRun: false,
      writes: [{
        recordId: "1518",
        objectRef: "tracker:4322",
        status: "completed",
        dryRun: false,
        detail: "executed",
        blockers: []
      }]
    },
    operation: {
      operationId: "operation-live-writeback",
      operationType: "writeback_records",
      targetKind: "connector_object",
      targetId: "tracker:4322",
      targetName: "tracker:4322",
      status: "completed",
      detail: "executed",
      diagnostics: [],
      icon: "edit",
      createdAt: "2026-06-13T00:01:00.000Z",
      finishedAt: "2026-06-13T00:01:00.000Z",
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
      ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
      provenance: {
        provider: "data_connection_operation",
        registryVersion: "test",
        configurationMode: "configuration_required"
      }
    },
    summary: {
      requested: 1,
      completed: 1,
      blocked: 0,
      dryRun: false
    }
  };
}

export function writeBackProposalDrainResponse(
  request: DataConnectionWriteBackProposalDrainRequest,
  scope: DataConnectionProjectScope
): DataConnectionWriteBackProposalDrainResponse {
  const execution = writeBackProposalExecutionResponse(request, scope);
  return {
    ok: true,
    kind: "data_connection_writeback_proposal_drain",
    generatedAt: "2026-06-13T00:00:00.000Z",
    executions: [execution],
    skipped: [],
    summary: {
      requested: 1,
      executed: 1,
      completed: 1,
      blocked: 0,
      reconciled: request.autoReconcileRevisionConflicts ? 1 : 0,
      skipped: 0
    }
  };
}

export function writeBackProposalRecord(
  status: "dry_run_ready" | "approved" | "rejected" | "execution_recorded",
  request: DataConnectionWriteBackProposalDecisionRequest | DataConnectionWriteBackProposalExecutionRequest,
  scope: DataConnectionProjectScope
): DataConnectionWriteBackProposalsResponse["proposals"][number] {
  return {
    proposalId: "dcwb-operation-writeback",
    status,
    approvalRequired: true,
    executionMode: "dry_run",
    title: "Update tracker:4322",
    target: "tracker:4322",
    ...(scope.actor ? { requestedBy: scope.actor } : {}),
    createdAt: "2026-06-13T00:00:00.000Z",
    dryRun: true,
    nextActions: ["Review the dry-run result."],
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    ...(status === "approved" && request.actor ? { approvedBy: request.actor } : {}),
    ...(status === "rejected" && request.actor ? { rejectedBy: request.actor } : {}),
    ...(request.reason ? { decisionReason: request.reason } : {}),
    ...("changeTicket" in request && request.changeTicket ? { changeTicket: request.changeTicket } : {}),
    sourceTypeId: "codebeamer-rest",
    objectRef: "tracker:4322",
    sourceId: "source-codebeamer",
    operationId: "operation-writeback",
    action: "update",
    records: [{ recordId: "1518", fields: { status: "Done" } }],
    recordCount: 1,
    completedCount: 1,
    blockedCount: 0
  };
}

export function connectorAgentsResponse(): DataConnectionConnectorAgentsResponse {
  return {
    ok: true,
    kind: "data_connection_connector_agents",
    generatedAt: "2026-06-13T00:00:00.000Z",
    items: [],
    page: { limit: 100, nextCursor: null }
};
}

export function discoverSourcesResponse(): DataConnectionConnectorDiscoverSourcesResponse {
  return {
    ok: true,
    kind: "data_connection_connector_response",
    generatedAt: "2026-06-05T00:00:00.000Z",
    connectorId: "data-connection.discovery",
    sourceTypeId: "rest-api",
    operation: "discoverSources",
    diagnostics: [],
    sources: [{
      objectRef: "source-rest-api-training",
      name: "REST API training",
      type: "rest-api"
    }]
  };
}
