import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionOperationRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionRegistryResponse,
  DataConnectionSourceCredentialRotateRequest,
  DataConnectionSourceCredentialRotateResponse,
  DataConnectionSourcePreviewResponse,
  DataConnectionSyncScheduleDrainRequest,
  DataConnectionSyncScheduleDrainResponse,
  DataConnectionSyncScheduleResponse,
  DataConnectionSyncSchedulesResponse,
  DataConnectionSyncScheduleUpsertRequest,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunResponse,
  DataConnectionSyncRunsResponse,
  DataConnectionWriteBackRequest,
  DataConnectionWriteBackResponse,
  DataConnectionWriteBackProposalDecisionRequest,
  DataConnectionWriteBackProposalDrainRequest,
  DataConnectionWriteBackProposalDrainResponse,
  DataConnectionWriteBackProposalExecutionRequest,
  DataConnectionWriteBackProposalExecutionResponse,
  DataConnectionWriteBackProposalReconcileRequest,
  DataConnectionWriteBackProposalResponse,
  DataConnectionWriteBackProposalsResponse
} from "#shared/data-connection";
import {
  createDataConnectionRouteController,
  dataConnectionPreviewRequestFromQuery
} from "./route_controller.js";
import type { DataConnectionService } from "../service_contract.js";

describe("data connection route controller", () => {
  it("reports unavailable optional service capabilities instead of successful empty data", async () => {
    const controller = createDataConnectionRouteController(service());

    assert.deepEqual(await controller.sources({ projectId: "project-one" }), {
      outcome: "ok",
      body: {
        sources: registry().sources
      }
    });

    assert.deepEqual(await controller.sourceInstances(), {
      outcome: "unavailable",
      body: { error: "data connection source instance service unavailable" }
    });

    assert.deepEqual(await controller.sourceHealthRecords(25), {
      outcome: "unavailable",
      body: { error: "data connection source health record service unavailable" }
    });

    assert.deepEqual(await controller.sourceSchema("missing-source"), {
      outcome: "not_found",
      body: {
        error: "data connection source not found"
      }
    });
    assert.deepEqual(await controller.connectorObjectSchema("tracker:4322", "codebeamer-rest"), {
      outcome: "ok",
      body: {
        ok: true,
        kind: "data_connection_source_schema",
        generatedAt: "2026-06-03T00:00:00.000Z",
        sourceId: "tracker:4322",
        sourceName: "tracker:4322",
        sampledAt: "2026-06-03T00:00:00.000Z",
        fields: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }],
        provenance: {
          provider: "connector_snapshot",
          actionable: true,
          actionability: "actionable_snapshot",
          snapshotId: "tracker:4322:test",
          syncIds: [],
          ontologyDataSources: [],
          diagnostics: []
        }
      }
    });
    assert.deepEqual(await controller.operations(10), {
      outcome: "unavailable",
      body: { error: "data connection operation service unavailable" }
    });
    assert.deepEqual(await controller.snapshots(10), {
      outcome: "unavailable",
      body: { error: "data connection sync snapshot service unavailable" }
    });
    const writeBackProposals = await controller.writeBackProposals(10);
    const writeBackProposalsBody = writeBackProposals.body as DataConnectionWriteBackProposalsResponse;
    assert.deepEqual(writeBackProposals, {
      outcome: "ok",
      body: {
        ok: true,
        kind: "data_connection_writeback_proposals",
        generatedAt: writeBackProposalsBody.generatedAt,
        proposals: [],
        auditTrail: [],
        summary: emptyProposalSummary()
      }
    });
    assert.deepEqual(await controller.runOperation({ operationType: "validate_config" }), {
      outcome: "unavailable",
      body: {
        error: "data connection operation service unavailable"
      }
    });
    assert.deepEqual(await controller.syncSchedules(10), {
      outcome: "unavailable",
      body: {
        error: "data connection sync schedule service unavailable"
      }
    });
    assert.deepEqual(await controller.sourceCredentials(), {
      outcome: "unavailable",
      body: {
        error: "data connection source credential service unavailable"
      }
    });
  });

  it("keeps trusted route scope authoritative over request body scope", async () => {
    let syncRequest: DataConnectionSyncRunRequest | undefined;
    let planRequest: DataConnectionSyncRunRequest | undefined;
    let operationRequest: DataConnectionOperationRequest | undefined;
    let writeBackRequest: DataConnectionWriteBackRequest | undefined;
    let credentialRequest: DataConnectionSourceCredentialRotateRequest | undefined;
    let syncScheduleRequest: DataConnectionSyncScheduleUpsertRequest | undefined;
    let syncScheduleDrain: {
      request: DataConnectionSyncScheduleDrainRequest;
      scope?: Parameters<NonNullable<DataConnectionService["drainSyncSchedules"]>>[1];
    } | undefined;
    let proposalScope: Parameters<NonNullable<DataConnectionService["listWriteBackProposals"]>>[1] | undefined;
    let proposalDecision: {
      proposalId: string;
      decision: "approved" | "rejected";
      request: DataConnectionWriteBackProposalDecisionRequest;
      scope?: Parameters<NonNullable<DataConnectionService["decideWriteBackProposal"]>>[3];
    } | undefined;
    let proposalExecution: {
      proposalId: string;
      request: DataConnectionWriteBackProposalExecutionRequest;
      scope?: Parameters<NonNullable<DataConnectionService["executeWriteBackProposal"]>>[2];
    } | undefined;
    let proposalReconciliation: {
      proposalId: string;
      request: DataConnectionWriteBackProposalReconcileRequest;
      scope?: Parameters<NonNullable<DataConnectionService["reconcileWriteBackProposalRevision"]>>[2];
    } | undefined;
    let proposalDrain: {
      request: DataConnectionWriteBackProposalDrainRequest;
      scope?: Parameters<NonNullable<DataConnectionService["drainWriteBackProposals"]>>[1];
    } | undefined;
    const scopedWriteBackProposalsResponse = (
      scope: Parameters<NonNullable<DataConnectionService["listWriteBackProposals"]>>[1]
    ): DataConnectionWriteBackProposalsResponse => writeBackProposalsResponse(scope);
    const controller = createDataConnectionRouteController({
      ...service(),
      planSyncs: async (request) => {
        planRequest = request;
        return syncPlanResponse(request);
      },
      runSyncs: async (request) => {
        syncRequest = request;
        return syncRunResponse(request);
      },
      runOperation: async (request) => {
        operationRequest = request;
        return {
          ok: true,
          kind: "data_connection_operation",
          generatedAt: "2026-06-03T00:00:00.000Z",
          root: "",
          operation: {
            operationId: "operation-one",
            operationType: "validate_config",
            targetKind: "configuration",
            targetId: "configuration",
            targetName: "configuration",
            status: "completed",
            detail: "done",
            diagnostics: [],
            icon: "tick-circle",
            createdAt: "2026-06-03T00:00:00.000Z",
            finishedAt: "2026-06-03T00:00:00.000Z",
            projectId: request.projectId,
            resourceId: request.resourceId,
            resourceType: request.resourceType,
            provenance: {
              provider: "data_connection_operation",
              registryVersion: "test-version",
              configurationMode: "configured_overlay"
            }
          }
        };
      },
      writeBackRecords: async (request) => {
        writeBackRequest = request;
        return writeBackResponse(request);
      },
      rotateSourceCredential: async (request) => {
        credentialRequest = request;
        return sourceCredentialRotateResponse(request);
      },
      listSyncSchedules: async (_limit, scope) => syncSchedulesResponse(scope),
      upsertSyncSchedule: async (request) => {
        syncScheduleRequest = request;
        return syncScheduleResponse(request);
      },
      drainSyncSchedules: async (request, scope) => {
        syncScheduleDrain = { request, scope };
        return syncScheduleDrainResponse(request, scope);
      },
      listWriteBackProposals: async (_limit, scope) => {
        proposalScope = scope;
        return scopedWriteBackProposalsResponse(scope);
      },
      decideWriteBackProposal: async (proposalId, decision, request, scope) => {
        proposalDecision = { proposalId, decision, request, scope };
        return writeBackProposalResponse(decision, request, scope);
      },
      executeWriteBackProposal: async (proposalId, request, scope) => {
        proposalExecution = { proposalId, request, scope };
        return writeBackProposalExecutionResponse(request, scope);
      },
      reconcileWriteBackProposalRevision: async (proposalId, request, scope) => {
        proposalReconciliation = { proposalId, request, scope };
        return writeBackProposalResponse("approved", request, scope);
      },
      drainWriteBackProposals: async (request, scope) => {
        proposalDrain = { request, scope };
        return writeBackProposalDrainResponse(request, scope);
      }
    });
    const routeScope = {
      projectId: "trusted-project",
      resourceId: "trusted-resource",
      resourceType: "data-pipeline"
    };

    await controller.planSyncs({
      syncIds: ["sync-one"],
      objectRefs: ["tracker:4322"],
      projectId: "body-project",
      resourceId: "body-resource",
      resourceType: "upload-files"
    }, routeScope);
    await controller.runSyncs({
      syncIds: ["sync-one"],
      objectRefs: ["tracker:4322"],
      projectId: "body-project",
      resourceId: "body-resource",
      resourceType: "upload-files"
    }, routeScope);
    await controller.runOperation({
      operationType: "validate_config",
      projectId: "body-project",
      resourceId: "body-resource",
      resourceType: "upload-files"
    }, routeScope);
    await controller.writeBackRecords({
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      records: [{ recordId: "1518", fields: { status: "Done" } }],
      projectId: "body-project",
      resourceId: "body-resource",
      resourceType: "upload-files"
    }, routeScope);
    await controller.rotateSourceCredential({
      sourceId: "source-one",
      value: "secret-value",
      values: { username: "reader", password: "secret-value" },
      label: "Rotated source credential",
      rotationIntervalDays: 60,
      projectId: "body-project",
      resourceId: "body-resource",
      resourceType: "upload-files",
      requestedBy: "body-user",
      scope: "user"
    } as unknown as DataConnectionSourceCredentialRotateRequest, routeScope);
    await controller.upsertSyncSchedule({
      syncId: "sync-one",
      intervalMs: 60_000,
      projectId: "body-project",
      resourceId: "body-resource",
      resourceType: "upload-files",
      requestedBy: "body-user"
    }, routeScope);
    await controller.drainSyncSchedules({
      limit: 2,
      requestedBy: "route-admin"
    }, routeScope);
    await controller.writeBackProposals(10, routeScope);
    await controller.decideWriteBackProposal(
      "dcwb-operation-writeback",
      "approved",
      { actor: "route-admin", reason: "reviewed", changeTicket: "CHG-1001" },
      routeScope
    );
    await controller.executeWriteBackProposal(
      "dcwb-operation-writeback",
      { actor: "route-admin", reason: "execute approved proposal" },
      routeScope
    );
    await controller.reconcileWriteBackProposalRevision(
      "dcwb-operation-writeback",
      {
        actor: "route-admin",
        reason: "accept current fields",
        fieldResolutions: [{ recordId: "1518", field: "Name", action: "accept_current" }]
      },
      routeScope
    );
    await controller.drainWriteBackProposals(
      { actor: "route-admin", reason: "scheduled drain", limit: 2 },
      routeScope
    );

    assert.deepEqual(planRequest, {
      syncIds: ["sync-one"],
      objectRefs: ["tracker:4322"],
      projectId: "trusted-project",
      resourceId: "trusted-resource",
      resourceType: "data-pipeline"
    });
    assert.deepEqual(syncRequest, {
      syncIds: ["sync-one"],
      objectRefs: ["tracker:4322"],
      projectId: "trusted-project",
      resourceId: "trusted-resource",
      resourceType: "data-pipeline"
    });
    assert.deepEqual(operationRequest, {
      operationType: "validate_config",
      projectId: "trusted-project",
      resourceId: "trusted-resource",
      resourceType: "data-pipeline"
    });
    assert.deepEqual(writeBackRequest, {
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:4322",
      action: "update",
      records: [{ recordId: "1518", fields: { status: "Done" } }],
      projectId: "trusted-project",
      resourceId: "trusted-resource",
      resourceType: "data-pipeline"
    });
    assert.deepEqual(credentialRequest, {
      sourceId: "source-one",
      value: "secret-value",
      values: { username: "reader", password: "secret-value" },
      label: "Rotated source credential",
      rotationIntervalDays: 60,
      projectId: "trusted-project",
      resourceId: "trusted-resource",
      resourceType: "data-pipeline",
      requestedBy: "body-user"
    });
    assert.deepEqual(syncScheduleRequest, {
      syncId: "sync-one",
      intervalMs: 60_000,
      projectId: "trusted-project",
      resourceId: "trusted-resource",
      resourceType: "data-pipeline",
      requestedBy: "body-user"
    });
    assert.deepEqual(syncScheduleDrain, {
      request: {
        limit: 2,
        requestedBy: "route-admin"
      },
      scope: routeScope
    });
    assert.deepEqual(proposalScope, routeScope);
    assert.deepEqual(proposalDecision, {
      proposalId: "dcwb-operation-writeback",
      decision: "approved",
      request: {
        actor: "route-admin",
        reason: "reviewed",
        changeTicket: "CHG-1001"
      },
      scope: routeScope
    });
    assert.deepEqual(proposalExecution, {
      proposalId: "dcwb-operation-writeback",
      request: {
        actor: "route-admin",
        reason: "execute approved proposal"
      },
      scope: routeScope
    });
    assert.deepEqual(proposalReconciliation, {
      proposalId: "dcwb-operation-writeback",
      request: {
        actor: "route-admin",
        reason: "accept current fields",
        fieldResolutions: [{ recordId: "1518", field: "Name", action: "accept_current" }]
      },
      scope: routeScope
    });
    assert.deepEqual(proposalDrain, {
      request: {
        actor: "route-admin",
        reason: "scheduled drain",
        limit: 2
      },
      scope: routeScope
    });
  });

  it("normalizes GET preview query inputs before service calls", () => {
    assert.deepEqual(dataConnectionPreviewRequestFromQuery(["id", "name"], 7), {
      fieldNames: ["id", "name"],
      limit: 7
    });
    assert.deepEqual(dataConnectionPreviewRequestFromQuery([], 7), {
      fieldNames: undefined,
      limit: 7
    });
  });
});

function service(): DataConnectionService {
  return {
    registry: async () => registry(),
    sourceSchema: async () => null,
    sourcePreview: async (sourceId, request) => sourceId === "source-one"
      ? sourcePreviewResponse(request?.limit ?? 7)
      : null,
    connectorObjectSchema: async (objectRef, sourceTypeId) => sourceTypeId === "codebeamer-rest"
      ? {
          ok: true,
          kind: "data_connection_source_schema",
          generatedAt: "2026-06-03T00:00:00.000Z",
          sourceId: objectRef,
          sourceName: objectRef,
          sampledAt: "2026-06-03T00:00:00.000Z",
          fields: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }],
          provenance: {
            provider: "connector_snapshot",
            actionable: true,
            actionability: "actionable_snapshot",
            snapshotId: `${objectRef}:test`,
            syncIds: [],
            ontologyDataSources: [],
            diagnostics: []
          }
        }
      : null,
    listRuns: async (limit) => syncRunsResponse(limit),
    planSyncs: async (request) => syncPlanResponse(request),
    runSyncs: async (request) => syncRunResponse(request)
  };
}

function syncPlanResponse(request: DataConnectionSyncRunRequest): DataConnectionConnectorPlanSyncResponse {
  return {
    ok: true,
    kind: "data_connection_connector_response",
    generatedAt: "2026-06-03T00:00:00.000Z",
    connectorId: "connector-one",
    sourceTypeId: "source-type-one",
    operation: "planSync",
    diagnostics: [],
    plans: request.syncIds.map((syncId) => ({
      syncId,
      sourceId: "source-one",
      name: syncId,
      mode: "manual",
      target: "target",
      objectRefs: request.objectRefs ?? [],
      blockers: []
    }))
  };
}

function registry(): DataConnectionRegistryResponse {
  const generatedAt = "2026-06-03T00:00:00.000Z";
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt,
    version: "test-version",
    summary: {
      sources: 1,
      syncs: 1,
      agents: 0,
      webhooks: 0,
      ready: 2,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-one",
      name: "source-one",
      kind: "local_store",
      status: "ready",
      runtime: "local_store",
      system: "test",
      description: "source-one",
      owner: "test",
      authMode: "none",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-one"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [{
      id: "sync-one",
      sourceId: "source-one",
      name: "sync-one",
      mode: "manual",
      status: "ready",
      target: "object-store",
      description: "sync-one",
      schedule: "manual",
      tools: [],
      blockers: []
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function syncRunsResponse(limit: number): DataConnectionSyncRunsResponse {
  return {
    ok: true,
    kind: "data_connection_sync_runs",
    generatedAt: "2026-06-03T00:00:00.000Z",
    root: "test",
    items: Array.from({ length: limit }, (_, index) => ({
        runId: `run-${index}`,
        syncId: "sync-one",
        syncName: "sync-one",
        sourceId: "source-one",
        sourceName: "source-one",
        status: "completed",
        mode: "manual",
        target: "object-store",
        dryRun: true,
        startedAt: "2026-06-03T00:00:00.000Z",
        finishedAt: "2026-06-03T00:00:00.000Z",
        detail: "done",
        blockers: [],
        toolNames: []
    })),
    page: { limit: 100, nextCursor: null }
};
}

function syncRunResponse(request: DataConnectionSyncRunRequest): DataConnectionSyncRunResponse {
  return {
    ok: true,
    kind: "data_connection_sync_run",
    generatedAt: "2026-06-03T00:00:00.000Z",
    root: "test",
    runs: request.syncIds.map((syncId) => ({
      runId: `run-${syncId}`,
      syncId,
      syncName: syncId,
      sourceId: "source-one",
      sourceName: "source-one",
      status: "completed",
      mode: "manual",
      target: "object-store",
      dryRun: Boolean(request.dryRun),
      startedAt: "2026-06-03T00:00:00.000Z",
      finishedAt: "2026-06-03T00:00:00.000Z",
      detail: "done",
      blockers: [],
      toolNames: [],
      projectId: request.projectId,
      resourceId: request.resourceId,
      resourceType: request.resourceType
    })),
    summary: {
      requested: request.syncIds.length,
      completed: request.syncIds.length,
      blocked: 0,
      queued: 0,
      rows: 0
    }
  };
}

function syncSchedulesResponse(
  scope: Parameters<NonNullable<DataConnectionService["listSyncSchedules"]>>[1]
): DataConnectionSyncSchedulesResponse {
  return {
    ok: true,
    kind: "data_connection_sync_schedules",
    generatedAt: "2026-06-03T00:00:00.000Z",
    items: [syncScheduleRecord(scope)],
    page: { limit: 30, nextCursor: null },
    summary: {
        total: 1,
        active: 1,
        paused: 0,
        blocked: 0,
        due: 1,
        nextRunAt: "2026-06-03T00:00:00.000Z"
    }
};
}

function syncScheduleResponse(request: DataConnectionSyncScheduleUpsertRequest): DataConnectionSyncScheduleResponse {
  return {
    ok: true,
    kind: "data_connection_sync_schedule",
    generatedAt: "2026-06-03T00:00:00.000Z",
    schedule: syncScheduleRecord(request)
  };
}

function sourceCredentialRotateResponse(
  request: DataConnectionSourceCredentialRotateRequest
): DataConnectionSourceCredentialRotateResponse {
  return {
    ok: true,
    kind: "data_connection_source_credential_rotate",
    generatedAt: "2026-06-03T00:00:00.000Z",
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
      generatedAt: "2026-06-03T00:00:00.000Z"
    }
  };
}

function syncScheduleDrainResponse(
  request: DataConnectionSyncScheduleDrainRequest,
  scope: Parameters<NonNullable<DataConnectionService["drainSyncSchedules"]>>[1]
): DataConnectionSyncScheduleDrainResponse {
  const schedule = syncScheduleRecord(scope);
  const run = syncRunResponse({
    syncIds: [schedule.syncId],
    dryRun: request.dryRun,
    projectId: scope?.projectId,
    resourceId: scope?.resourceId,
    resourceType: scope?.resourceType
  }).runs[0]!;
  return {
    ok: true,
    kind: "data_connection_sync_schedule_drain",
    generatedAt: "2026-06-03T00:00:00.000Z",
    schedules: [schedule],
    runs: [run],
    results: [{
      scheduleId: schedule.scheduleId,
      syncId: schedule.syncId,
      status: "completed",
      runId: run.runId,
      diagnostics: []
    }],
    summary: {
      due: 1,
      drained: 1,
      completed: 1,
      blocked: 0,
      skipped: 0,
      rows: 0,
      nextRunAt: "2026-06-03T00:01:00.000Z"
    }
  };
}

function syncScheduleRecord(
  scope: Pick<DataConnectionSyncScheduleUpsertRequest, "projectId" | "resourceId" | "resourceType"> | undefined
): DataConnectionSyncSchedulesResponse["items"][number] {
  return {
    scheduleId: "schedule-sync-one",
    syncId: "sync-one",
    syncName: "sync-one",
    sourceId: "source-one",
    sourceName: "source-one",
    status: "active",
    schedule: "Every 1 minute",
    intervalMs: 60_000,
    nextRunAt: "2026-06-03T00:00:00.000Z",
    dryRun: true,
    createdAt: "2026-06-03T00:00:00.000Z",
    updatedAt: "2026-06-03T00:00:00.000Z",
    diagnostics: [],
    ...(scope?.projectId ? { projectId: scope.projectId } : {}),
    ...(scope?.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope?.resourceType ? { resourceType: scope.resourceType } : {})
  };
}

function writeBackResponse(request: DataConnectionWriteBackRequest): DataConnectionWriteBackResponse {
  return {
    ok: true,
    kind: "data_connection_writeback",
    generatedAt: "2026-06-03T00:00:00.000Z",
    proposal: {
      proposalId: "dcwb-operation-writeback",
      status: "dry_run_ready",
      approvalRequired: true,
      executionMode: "dry_run",
      title: "Update tracker:4322",
      target: request.objectRef,
      createdAt: "2026-06-03T00:00:00.000Z",
      dryRun: request.dryRun ?? true,
      nextActions: ["Review the dry-run result."]
    },
    connector: {
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-03T00:00:00.000Z",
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
      createdAt: "2026-06-03T00:00:00.000Z",
      finishedAt: "2026-06-03T00:00:00.000Z",
      projectId: request.projectId,
      resourceId: request.resourceId,
      resourceType: request.resourceType,
      provenance: {
        provider: "data_connection_operation",
        registryVersion: "test-version",
        configurationMode: "configured_overlay"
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

function writeBackProposalsResponse(
  scope: Parameters<NonNullable<DataConnectionService["listWriteBackProposals"]>>[1]
): DataConnectionWriteBackProposalsResponse {
  return {
    ok: true,
    kind: "data_connection_writeback_proposals",
    generatedAt: "2026-06-03T00:00:00.000Z",
    proposals: [writeBackProposalRecord("dry_run_ready", {}, scope)],
    auditTrail: [{
      proposalId: "dcwb-operation-writeback",
      event: "created",
      at: "2026-06-03T00:00:00.000Z",
      ...(scope?.actor ? { actor: scope.actor } : {}),
      ...(scope?.projectId ? { projectId: scope.projectId } : {}),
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
      ...emptyProposalSummary(),
      total: 1,
      review: 1
    }
  };
}

function emptyProposalSummary(): DataConnectionWriteBackProposalsResponse["summary"] {
  return {
    total: 0,
    review: 0,
    approved: 0,
    runnable: 0,
    waitingRetry: 0,
    failed: 0,
    executed: 0,
    rejected: 0,
    fieldConflicts: 0,
    editedResolutions: 0
  };
}

function writeBackProposalResponse(
  status: "approved" | "rejected",
  request: DataConnectionWriteBackProposalDecisionRequest,
  scope: Parameters<NonNullable<DataConnectionService["decideWriteBackProposal"]>>[3]
): DataConnectionWriteBackProposalResponse {
  return {
    ok: true,
    kind: "data_connection_writeback_proposal",
    generatedAt: "2026-06-03T00:00:00.000Z",
    proposal: writeBackProposalRecord(status, request, scope)
  };
}

function writeBackProposalExecutionResponse(
  request: DataConnectionWriteBackProposalExecutionRequest,
  scope: Parameters<NonNullable<DataConnectionService["executeWriteBackProposal"]>>[2]
): DataConnectionWriteBackProposalExecutionResponse {
  return {
    ok: true,
    kind: "data_connection_writeback_proposal_execution",
    generatedAt: "2026-06-03T00:00:00.000Z",
    proposal: {
      ...writeBackProposalRecord("execution_recorded", request, scope),
      executionOperationId: "operation-live-writeback",
      executedAt: "2026-06-03T00:01:00.000Z",
      ...(request.actor ? { executedBy: request.actor } : {}),
      ...(request.reason ? { executionReason: request.reason } : {})
    },
    connector: {
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-03T00:00:00.000Z",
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
      createdAt: "2026-06-03T00:01:00.000Z",
      finishedAt: "2026-06-03T00:01:00.000Z",
      ...(scope?.projectId ? { projectId: scope.projectId } : {}),
      ...(scope?.resourceId ? { resourceId: scope.resourceId } : {}),
      ...(scope?.resourceType ? { resourceType: scope.resourceType } : {}),
      provenance: {
        provider: "data_connection_operation",
        registryVersion: "test-version",
        configurationMode: "configured_overlay"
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

function writeBackProposalDrainResponse(
  request: DataConnectionWriteBackProposalDrainRequest,
  scope: Parameters<NonNullable<DataConnectionService["drainWriteBackProposals"]>>[1]
): DataConnectionWriteBackProposalDrainResponse {
  const execution = writeBackProposalExecutionResponse(request, scope);
  return {
    ok: true,
    kind: "data_connection_writeback_proposal_drain",
    generatedAt: "2026-06-03T00:00:00.000Z",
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

function writeBackProposalRecord(
  status: "dry_run_ready" | "approved" | "rejected" | "execution_recorded",
  request: DataConnectionWriteBackProposalDecisionRequest | DataConnectionWriteBackProposalExecutionRequest,
  scope: Parameters<NonNullable<DataConnectionService["listWriteBackProposals"]>>[1]
): DataConnectionWriteBackProposalsResponse["proposals"][number] {
  return {
    proposalId: "dcwb-operation-writeback",
    status,
    approvalRequired: true,
    executionMode: "dry_run",
    title: "Update tracker:4322",
    target: "tracker:4322",
    createdAt: "2026-06-03T00:00:00.000Z",
    dryRun: true,
    nextActions: ["Review the dry-run result."],
    ...(scope?.projectId ? { projectId: scope.projectId } : {}),
    ...(scope?.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope?.resourceType ? { resourceType: scope.resourceType } : {}),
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

function sourcePreviewResponse(limit: number): DataConnectionSourcePreviewResponse {
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt: "2026-06-03T00:00:00.000Z",
    sourceId: "source-one",
    sourceName: "source-one",
    sampledAt: "2026-06-03T00:00:00.000Z",
    fields: [{ name: "id", type: "string", origin: "test", linked: 1 }],
    rows: Array.from({ length: limit }, (_, index) => [`row-${index}`]),
    rowCount: limit,
    masked: false,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      syncIds: ["sync-one"],
      ontologyDataSources: []
    }
  };
}
