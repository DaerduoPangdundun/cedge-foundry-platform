import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentRegistrationRequest,
  DataConnectionConnectorAgentsResponse,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionGovernedDatasetQueryResponse,
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowEventsResponse,
  DataConnectionMirroredDatasetRowsResponse,
  DataConnectionMirrorStorageKernelMetadata,
  DataConnectionMirrorStorageReadSurfaceSource,
  DataConnectionMirrorSchemaReviewDecisionRequest,
  DataConnectionMirrorSchemaReviewResponse,
  DataConnectionMirrorSchemaReviewsResponse,
  DataConnectionMirrorSchemaSnapshotsResponse,
  DataConnectionRegistryResponse,
  DataConnectionSourceCredentialRotateRequest,
  DataConnectionSourceCredentialRotateResponse,
  DataConnectionSourceCredentialsResponse,
  DataConnectionSourceMirrorCheckpointDrainRequest,
  DataConnectionSourceMirrorCheckpointDrainResponse,
  DataConnectionSourceMirrorCheckpointControlRequest,
  DataConnectionSourceMirrorCheckpointControlResponse,
  DataConnectionSourceMirrorCheckpointsResponse,
  DataConnectionSourceMirrorAlertReconcileResponse,
  DataConnectionSourceMirrorAlertsResponse,
  DataConnectionSourceMirrorAlertSubscriptionResponse,
  DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
  DataConnectionSourceMirrorGovernanceResponse,
  DataConnectionSourceMirrorHealthResponse,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourceMirrorRunResponse,
  DataConnectionSourceMirrorRunsResponse,
  DataConnectionSourceMirrorsResponse,
  DataConnectionSourcePreviewRequest,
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
  platformDatasetKernelReadModelFromDataConnectionGovernedDataset,
  platformDatasetKernelReadModelFromDataConnectionMirrorGovernance,
  platformDatasetKernelReadModelFromDataConnectionRowEvents,
  platformDatasetKernelReadModelFromDataConnectionRows
} from "#shared/platform-dataset-kernel";
import {
  platformMirrorKernelDataConnectionReadSurfaceMetadata
} from "#shared/platform-mirror-kernel";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type {
  DataConnectionConnectorAgentListScope,
  DataConnectionOperationListScope,
  DataConnectionProjectScope,
  DataConnectionSyncScheduleListScope,
  DataConnectionSyncSnapshotListScope,
  DataConnectionSyncRunListScope
} from "../data_connection/scope/project_scope.js";
import type {
  DataConnectionGovernedDatasetQueryScope,
  DataConnectionMirroredDatasetRowEventScope,
  DataConnectionMirroredDatasetRowScope,
  DataConnectionMirrorSchemaReviewScope,
  DataConnectionMirrorSchemaSnapshotScope,
  DataConnectionSourceMirrorCheckpointScope,
  DataConnectionSourceMirrorAlertScope,
  DataConnectionSourceMirrorGovernanceScope,
  DataConnectionSourceMirrorHealthScope,
  DataConnectionSourceMirrorRunScope,
  DataConnectionSourceMirrorScope,
  DataConnectionService
} from "../data_connection/service_contract.js";
import { handleDataConnectionRoutes } from "./data_connection.js";
import type { DataConnectionStreamKernel } from "../data_connection/streaming/stream_kernel.js";
import type { DataConnectionStreamWorkerRegistry } from "../data_connection/streaming/stream_worker_registry.js";
import { connectorAgentsResponse, discoverSourcesResponse, sourceCredentialRotateResponse, writeBackProposalDrainResponse, writeBackProposalExecutionResponse, writeBackProposalResponse, writeBackProposalsResponse, writeBackResponse } from "./data_connection_route_writeback.test_support.js";

export type JsonObject = Record<string, unknown>;

export interface ApiResponse {
  status: number;
  body: JsonObject;
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

export async function withDataConnectionApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    dataConnection: DataConnectionService;
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    streamKernel?: DataConnectionStreamKernel;
    streamWorkers?: DataConnectionStreamWorkerRegistry;
  }
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleDataConnectionRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        services
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

export function syncPlanResponse(request: DataConnectionSyncRunRequest): DataConnectionConnectorPlanSyncResponse {
  return {
    ok: true,
    kind: "data_connection_connector_response",
    generatedAt: "2026-06-13T00:00:00.000Z",
    connectorId: "connector-one",
    sourceTypeId: "source-type-one",
    operation: "planSync",
    diagnostics: [],
    plans: (request.syncIds ?? []).map((syncId) => ({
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

export function dataConnectionService({
  registryScopes = [],
  proposalScopes = [],
  credentialScopes = [],
  operationScopes = [],
  syncRunScopes = [],
  syncScheduleScopes = [],
  syncSnapshotScopes = [],
  runRequests = [],
  planRequests = [],
  writeBackRequests = [],
  credentialRequests = [],
  scheduleRequests = [],
  scheduleDeletes = [],
  scheduleDrains = [],
  proposalDecisions = [],
  proposalExecutions = [],
  proposalReconciliations = [],
  proposalDrains = [],
  mirrorSchemaSnapshotScopes = [],
  mirrorSchemaReviewScopes = [],
  mirrorSchemaReviewDecisions = [],
  mirrorRunRequests = [],
  sourceMirrorScopes = [],
  sourceMirrorHealthScopes = [],
  sourceMirrorAlertScopes = [],
  sourceMirrorAlertSubscriptions = [],
  sourceMirrorAlertReconciliations = [],
  sourceMirrorGovernanceScopes = [],
  sourceMirrorRunScopes = [],
  sourceMirrorCheckpointScopes = [],
  sourceMirrorCheckpointDrains = [],
  sourceMirrorCheckpointControls = [],
  mirroredRowScopes = [],
  governedDatasetQueryScopes = [],
  mirroredRowEventScopes = [],
  discoverRequests = [],
  agentListScopes = [],
  registerRequests = [],
  heartbeatRequests = [],
  previewRequests = []
}: {
  registryScopes?: DataConnectionProjectScope[];
  proposalScopes?: DataConnectionProjectScope[];
  credentialScopes?: DataConnectionProjectScope[];
  operationScopes?: DataConnectionOperationListScope[];
  syncRunScopes?: DataConnectionSyncRunListScope[];
  syncScheduleScopes?: DataConnectionSyncScheduleListScope[];
  syncSnapshotScopes?: DataConnectionSyncSnapshotListScope[];
  runRequests?: DataConnectionSyncRunRequest[];
  planRequests?: DataConnectionSyncRunRequest[];
  writeBackRequests?: DataConnectionWriteBackRequest[];
  credentialRequests?: DataConnectionSourceCredentialRotateRequest[];
  scheduleRequests?: DataConnectionSyncScheduleUpsertRequest[];
  scheduleDeletes?: Array<{ scheduleId: string; scope?: DataConnectionProjectScope }>;
  scheduleDrains?: Array<{
    request: DataConnectionSyncScheduleDrainRequest;
    scope?: DataConnectionProjectScope;
  }>;
  proposalDecisions?: Array<{
    proposalId: string;
    decision: "approved" | "rejected";
    request: DataConnectionWriteBackProposalDecisionRequest;
    scope?: DataConnectionProjectScope;
  }>;
  proposalExecutions?: Array<{
    proposalId: string;
    request: DataConnectionWriteBackProposalExecutionRequest;
    scope?: DataConnectionProjectScope;
  }>;
  proposalReconciliations?: Array<{
    proposalId: string;
    request: DataConnectionWriteBackProposalReconcileRequest;
    scope?: DataConnectionProjectScope;
  }>;
  proposalDrains?: Array<{
    request: DataConnectionWriteBackProposalDrainRequest;
    scope?: DataConnectionProjectScope;
  }>;
  mirrorSchemaSnapshotScopes?: DataConnectionMirrorSchemaSnapshotScope[];
  mirrorSchemaReviewScopes?: DataConnectionMirrorSchemaReviewScope[];
  mirrorSchemaReviewDecisions?: Array<{
    reviewId: string;
    request: DataConnectionMirrorSchemaReviewDecisionRequest;
    scope?: DataConnectionMirrorSchemaReviewScope;
  }>;
  mirrorRunRequests?: Array<{
    request: DataConnectionSourceMirrorRunRecord;
    scope?: DataConnectionProjectScope;
  }>;
  sourceMirrorScopes?: DataConnectionSourceMirrorScope[];
  sourceMirrorHealthScopes?: DataConnectionSourceMirrorHealthScope[];
  sourceMirrorAlertScopes?: DataConnectionSourceMirrorAlertScope[];
  sourceMirrorAlertSubscriptions?: Array<{
    request: DataConnectionSourceMirrorAlertSubscriptionUpsertRequest;
    scope: DataConnectionSourceMirrorAlertScope;
  }>;
  sourceMirrorAlertReconciliations?: DataConnectionSourceMirrorAlertScope[];
  sourceMirrorGovernanceScopes?: DataConnectionSourceMirrorGovernanceScope[];
  sourceMirrorRunScopes?: DataConnectionSourceMirrorRunScope[];
  sourceMirrorCheckpointScopes?: DataConnectionSourceMirrorCheckpointScope[];
  sourceMirrorCheckpointDrains?: Array<{
    request: DataConnectionSourceMirrorCheckpointDrainRequest;
    scope?: DataConnectionProjectScope;
  }>;
  sourceMirrorCheckpointControls?: Array<{
    checkpointId: string;
    request: DataConnectionSourceMirrorCheckpointControlRequest;
    scope?: DataConnectionProjectScope;
  }>;
  mirroredRowScopes?: DataConnectionMirroredDatasetRowScope[];
  governedDatasetQueryScopes?: DataConnectionGovernedDatasetQueryScope[];
  mirroredRowEventScopes?: DataConnectionMirroredDatasetRowEventScope[];
  discoverRequests?: Array<Parameters<NonNullable<DataConnectionService["discoverSources"]>>[0]>;
  agentListScopes?: DataConnectionConnectorAgentListScope[];
  previewRequests?: Array<{ objectRef: string; sourceTypeId: string; request: DataConnectionSourcePreviewRequest; scope?: DataConnectionProjectScope }>;
  registerRequests?: Array<{
    request: DataConnectionConnectorAgentRegistrationRequest;
    scope?: DataConnectionProjectScope;
  }>;
  heartbeatRequests?: Array<{
    request: DataConnectionConnectorAgentHeartbeatRequest;
    scope?: DataConnectionProjectScope;
  }>;
} = {}): DataConnectionService {
  return {
    registry: async (scope = {}) => {
      registryScopes.push(scope);
      return registryResponse(scope);
    },
    discoverSources: async (request = {}) => {
      discoverRequests.push(request);
      return discoverSourcesResponse();
    },
    listConnectorAgents: async (scope = {}) => {
      agentListScopes.push(scope);
      return connectorAgentsResponse();
    },
    listWriteBackProposals: async (_limit, scope = {}) => {
      proposalScopes.push(scope);
      return writeBackProposalsResponse(scope);
    },
    listSourceCredentials: async (scope = {}) => {
      credentialScopes.push(scope);
      return sourceCredentialsResponse(scope);
    },
    decideWriteBackProposal: async (proposalId, decision, request, scope = {}) => {
      proposalDecisions.push({ proposalId, decision, request, scope });
      return writeBackProposalResponse(decision, request, scope);
    },
    executeWriteBackProposal: async (proposalId, request, scope = {}) => {
      proposalExecutions.push({ proposalId, request, scope });
      return writeBackProposalExecutionResponse(request, scope);
    },
    reconcileWriteBackProposalRevision: async (proposalId, request, scope = {}) => {
      proposalReconciliations.push({ proposalId, request, scope });
      return writeBackProposalResponse("approved", {
        actor: request.actor,
        reason: request.reason
      }, scope, {
        reconciledBy: request.actor,
        reconciliationReason: request.reason
      });
    },
    drainWriteBackProposals: async (request, scope = {}) => {
      proposalDrains.push({ request, scope });
      return writeBackProposalDrainResponse(request, scope);
    },
    listSourceMirrors: async (_limit, scope = {}) => {
      sourceMirrorScopes.push(scope);
      return sourceMirrorsResponse();
    },
    sourceMirrorHealth: async (scope = {}) => {
      sourceMirrorHealthScopes.push(scope);
      return sourceMirrorHealthResponse();
    },
    sourceMirrorAlerts: async (scope) => {
      sourceMirrorAlertScopes.push(scope);
      return sourceMirrorAlertsResponse();
    },
    upsertSourceMirrorAlertSubscription: async (request, scope) => {
      sourceMirrorAlertSubscriptions.push({ request, scope });
      return sourceMirrorAlertSubscriptionResponse(request, scope);
    },
    reconcileSourceMirrorAlert: async (scope) => {
      sourceMirrorAlertReconciliations.push(scope);
      return sourceMirrorAlertReconcileResponse();
    },
    sourceMirrorGovernance: async (scope = {}) => {
      sourceMirrorGovernanceScopes.push(scope);
      return sourceMirrorGovernanceResponse();
    },
    listSourceMirrorRuns: async (_limit, scope = {}) => {
      sourceMirrorRunScopes.push(scope);
      return sourceMirrorRunsResponse();
    },
    listSourceMirrorCheckpoints: async (_limit, scope = {}) => {
      sourceMirrorCheckpointScopes.push(scope);
      return sourceMirrorCheckpointsResponse();
    },
    drainSourceMirrorCheckpoints: async (request, scope = {}) => {
      sourceMirrorCheckpointDrains.push({ request, scope });
      return sourceMirrorCheckpointDrainResponse(request);
    },
    controlSourceMirrorCheckpoint: async (checkpointId, request, scope = {}) => {
      sourceMirrorCheckpointControls.push({ checkpointId, request, scope });
      return sourceMirrorCheckpointControlResponse(request);
    },
    listMirrorSchemaSnapshots: async (_limit, scope = {}) => {
      mirrorSchemaSnapshotScopes.push(scope);
      return mirrorSchemaSnapshotsResponse();
    },
    listMirrorSchemaReviews: async (_limit, scope = {}) => {
      mirrorSchemaReviewScopes.push(scope);
      return mirrorSchemaReviewsResponse();
    },
    decideMirrorSchemaReview: async (reviewId, request, scope = {}) => {
      mirrorSchemaReviewDecisions.push({ reviewId, request, scope });
      return mirrorSchemaReviewResponse(request, scope);
    },
    recordSourceMirrorRun: async (request, scope = {}) => {
      mirrorRunRequests.push({ request, scope });
      return sourceMirrorRunResponse(request);
    },
    listMirroredDatasetRows: async (_limit, scope = {}) => {
      mirroredRowScopes.push(scope);
      return mirroredDatasetRowsResponse();
    },
    queryGovernedDataset: async (_limit, scope = {}) => {
      governedDatasetQueryScopes.push(scope);
      return governedDatasetQueryResponse();
    },
    listMirroredDatasetRowEvents: async (_limit, scope = {}) => {
      mirroredRowEventScopes.push(scope);
      return mirroredDatasetRowEventsResponse();
    },
    registerConnectorAgent: async (request, scope) => {
      registerRequests.push({ request, scope });
      return {
        ok: true,
        kind: "data_connection_connector_agent_registration_response",
        generatedAt: "2026-06-13T00:00:00.000Z",
        lease: {
          kind: "data_connection_connector_agent_lease",
          agentId: request.agentId,
          leaseId: "lease-1",
          topologyMode: request.topologyMode,
          expiresAt: "2026-06-13T00:05:00.000Z",
          heartbeatIntervalSeconds: 30,
          dispatchMode: request.topologyMode === "reverse_tunnel" ? "reverse_tunnel" : "direct_http"
        },
        diagnostics: []
      };
    },
    recordConnectorAgentHeartbeat: async (request, scope) => {
      heartbeatRequests.push({ request, scope });
      return {
        ok: true,
        kind: "data_connection_connector_agent_heartbeat_response",
        generatedAt: "2026-06-13T00:01:00.000Z",
        accepted: true,
        nextHeartbeatIntervalSeconds: 30,
        diagnostics: []
      };
    },
    sourceSchema: async () => null,
    sourcePreview: async () => null,
    connectorObjectPreview: async (objectRef, sourceTypeId, request = {}, scope) => {
      previewRequests.push({ objectRef, sourceTypeId, request, scope });
      return {
        ok: true,
        kind: "data_connection_source_preview",
        generatedAt: "2026-06-13T00:00:00.000Z",
        sourceId: objectRef,
        sourceName: objectRef,
        sampledAt: "2026-06-13T00:00:00.000Z",
        fields: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }],
        rows: [["1518"]],
        rowCount: 1,
        masked: true,
        provenance: {
          provider: "connector_snapshot",
          actionable: true,
          actionability: "actionable_snapshot",
          snapshotId: `${objectRef}:preview`,
          syncIds: [],
          ontologyDataSources: [],
          diagnostics: []
        }
      };
    },
    listRuns: async (_limit, scope = {}) => {
      syncRunScopes.push(scope);
      return syncRunsResponse();
    },
    listOperations: async (_limit, scope = {}) => {
      operationScopes.push(scope);
      return {
    ok: true,
    kind: "data_connection_operations",
    generatedAt: "2026-07-10T00:00:00.000Z",
    root: "test",
    items: [],
    page: { limit: 30, nextCursor: null }
};
    },
    listSyncSchedules: async (_limit, scope = {}) => {
      syncScheduleScopes.push(scope);
      return syncSchedulesResponse();
    },
    listSyncSnapshots: async (_limit, scope = {}) => {
      syncSnapshotScopes.push(scope);
      return {
    ok: true,
    kind: "data_connection_sync_snapshots",
    generatedAt: "2026-07-10T00:00:00.000Z",
    root: "test",
    total: 0,
    items: [],
    page: { limit: 30, nextCursor: null }
};
    },
    upsertSyncSchedule: async (request) => {
      scheduleRequests.push(request);
      return syncScheduleResponse(request);
    },
    deleteSyncSchedule: async (scheduleId, scope = {}) => {
      scheduleDeletes.push({ scheduleId, scope });
      return {
        ok: true,
        kind: "data_connection_sync_schedule_deleted",
        generatedAt: "2026-07-13T00:00:00.000Z",
        scheduleId,
        syncId: "sync-one"
      };
    },
    drainSyncSchedules: async (request, scope = {}) => {
      scheduleDrains.push({ request, scope });
      return syncScheduleDrainResponse(request, scope);
    },
    planSyncs: async (request) => {
      planRequests.push(request);
      return syncPlanResponse(request);
    },
    runSyncs: async (request) => {
      runRequests.push(request);
      return syncRunResponse();
    },
    writeBackRecords: async (request) => {
      writeBackRequests.push(request);
      return writeBackResponse(request);
    },
    rotateSourceCredential: async (request) => {
      credentialRequests.push(request);
      return sourceCredentialRotateResponse(request);
    }
  };
}

export function sourceCredentialsResponse(scope: DataConnectionProjectScope = {}): DataConnectionSourceCredentialsResponse {
  return {
    ok: true,
    kind: "data_connection_source_credentials",
    generatedAt: "2026-06-13T00:00:00.000Z",
    credentials: [{
      credentialId: "data-connection:source:source-codebeamer-rest:credential",
      sourceId: "source-codebeamer-rest",
      sourceName: "Codebeamer REST",
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      authMode: "basic",
      required: true,
      status: "configured",
      secretRef: {
        kind: "platform_secret_ref",
        scope: "platform",
        purpose: "data_connection_credential",
        ref: "data-connection:source:source-codebeamer-rest:credential",
        status: "configured"
      },
      diagnostics: ["Credential metadata is configured in the platform secret boundary."],
      generatedAt: "2026-06-13T00:00:00.000Z"
    }],
    summary: {
      total: 1,
      required: 1,
      configured: 1,
      missing: 0,
      rotationDue: 0,
      expired: 0
    }
  };
}

export function sourceMirrorRunResponse(request: DataConnectionSourceMirrorRunRecord): DataConnectionSourceMirrorRunResponse {
  return {
    ok: request.status !== "failed" && request.status !== "canceled",
    kind: "data_connection_source_mirror_run",
    generatedAt: "2026-06-20T00:05:00.000Z",
    run: request,
    mirror: {
      mirrorId: request.mirrorId,
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {}),
      sourceId: request.sourceId,
      sourceName: request.sourceName,
      ...(request.sourceInstanceId ? { sourceInstanceId: request.sourceInstanceId } : {}),
      mode: request.mode,
      status: request.status === "completed" ? "healthy" : request.status === "failed" ? "failed" : "running",
      ...(request.targetDatasetId ? { targetDatasetId: request.targetDatasetId } : {}),
      ...(request.targetObjectTypeId ? { targetObjectTypeId: request.targetObjectTypeId } : {}),
      checkpoint: request.checkpointAfter ?? request.checkpointBefore,
      ...(request.watermark ? { watermark: request.watermark } : {}),
      ...(request.schemaVersion ? { schemaVersion: request.schemaVersion } : {}),
      ...(request.schemaDigest ? { schemaDigest: request.schemaDigest } : {}),
      lastRunId: request.runId,
      ...(request.status === "completed" ? { lastSuccessfulRunId: request.runId } : {}),
      ...(request.status === "completed" && request.finishedAt ? { lastSuccessfulRunAt: request.finishedAt } : {}),
      ...(request.status === "failed" ? { lastFailedRunId: request.runId } : {}),
      ...(request.status === "failed" && request.finishedAt ? { lastFailedRunAt: request.finishedAt } : {}),
      ...(request.rowsMirrored !== undefined ? { rowsMirrored: request.rowsMirrored } : {}),
      ...(request.bytesMirrored !== undefined ? { bytesMirrored: request.bytesMirrored } : {}),
      createdAt: request.startedAt,
      updatedAt: request.finishedAt ?? request.startedAt,
      diagnostics: request.diagnostics,
      provenance: request.provenance
    },
    checkpoint: {
      checkpointId: `source-mirror-checkpoint:${request.mirrorId}`,
      mirrorId: request.mirrorId,
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {}),
      sourceId: request.sourceId,
      sourceName: request.sourceName,
      ...(request.sourceInstanceId ? { sourceInstanceId: request.sourceInstanceId } : {}),
      mode: request.mode,
      status: request.status === "completed" ? "ready" : request.status === "failed" ? "replay_required" : "running",
      ...(request.targetDatasetId ? { targetDatasetId: request.targetDatasetId } : {}),
      ...(request.targetObjectTypeId ? { targetObjectTypeId: request.targetObjectTypeId } : {}),
      checkpoint: request.checkpointAfter ?? request.checkpointBefore,
      ...(request.watermark ? { watermark: request.watermark } : {}),
      ...(request.status === "failed" && request.checkpointBefore ? { replayFromCheckpoint: request.checkpointBefore } : {}),
      ...(request.schemaVersion ? { schemaVersion: request.schemaVersion } : {}),
      ...(request.schemaDigest ? { schemaDigest: request.schemaDigest } : {}),
      lastRunId: request.runId,
      ...(request.status === "completed" ? { lastSuccessfulRunId: request.runId } : {}),
      ...(request.status === "completed" && request.finishedAt ? { lastSuccessfulRunAt: request.finishedAt } : {}),
      ...(request.status === "failed" ? { lastFailedRunId: request.runId } : {}),
      ...(request.status === "failed" && request.finishedAt ? { lastFailedRunAt: request.finishedAt } : {}),
      ...(request.rowsMirrored !== undefined ? { rowsMirrored: request.rowsMirrored } : {}),
      ...(request.bytesMirrored !== undefined ? { bytesMirrored: request.bytesMirrored } : {}),
      createdAt: request.startedAt,
      updatedAt: request.finishedAt ?? request.startedAt,
      diagnostics: request.diagnostics,
      provenance: {
        provider: "source_mirror_checkpoint",
        ...(request.provenance.registryVersion ? { registryVersion: request.provenance.registryVersion } : {}),
        sourceSystem: request.provenance.sourceSystem,
        ...(request.provenance.schemaGovernance ? { schemaGovernance: request.provenance.schemaGovernance } : {})
      }
    }
  };
}

export function sourceMirrorsResponse(): DataConnectionSourceMirrorsResponse {
  const response = sourceMirrorRunResponse(sourceMirrorRunRecord());
  return {
    ok: true,
    kind: "data_connection_source_mirrors",
    generatedAt: "2026-06-20T00:05:00.000Z",
    items: [response.mirror],
    page: { limit: 1, nextCursor: {
            updatedAt: response.mirror.updatedAt,
            mirrorId: response.mirror.mirrorId
        } },
    summary: {
        total: 1,
        healthy: 1,
        running: 0,
        lagging: 0,
        failed: 0,
        paused: 0,
        latestSuccessfulRunAt: response.mirror.lastSuccessfulRunAt
    }
};
}

export function sourceMirrorHealthResponse(): DataConnectionSourceMirrorHealthResponse {
  return {
    ok: false,
    kind: "data_connection_source_mirror_health",
    generatedAt: "2026-06-20T00:05:00.000Z",
    health: {
      status: "critical",
      staleAfterSeconds: 3600,
      reasons: ["replay_required", "pending_schema_reviews"]
    },
    summary: {
      totalMirrors: 1,
      healthyMirrors: 0,
      runningMirrors: 0,
      laggingMirrors: 1,
      failedMirrors: 0,
      pausedMirrors: 0,
      staleMirrors: 1,
      maxLagSeconds: 3601,
      latestSuccessfulRunAt: "2026-06-20T00:04:00.000Z",
      checkpoints: {
        total: 1,
        ready: 0,
        running: 0,
        replayRequired: 1,
        blocked: 0,
        paused: 0,
        due: 1,
        retryDue: 1,
        retryWaiting: 0,
        circuitOpen: 0,
        activeLeases: 0,
        expiredLeases: 0,
        maxConsecutiveFailures: 1,
        latestSuccessfulRunAt: "2026-06-20T00:04:00.000Z"
      },
      schemaReviews: {
        pending: 1,
        changed: 1,
        latestPendingRequestedAt: "2026-06-20T00:04:30.000Z"
      }
    }
  };
}

export function sourceMirrorAlertsResponse(): DataConnectionSourceMirrorAlertsResponse {
  const health = sourceMirrorHealthResponse();
  return {
    ok: true,
    kind: "data_connection_source_mirror_alerts",
    generatedAt: health.generatedAt,
    health: health.health,
    summary: health.summary,
    alerts: [],
    events: [],
    subscriptions: [],
    notifications: []
  };
}

export function sourceMirrorAlertSubscriptionResponse(
  request: DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
  scope: DataConnectionSourceMirrorAlertScope
): DataConnectionSourceMirrorAlertSubscriptionResponse {
  return {
    ok: true,
    kind: "data_connection_source_mirror_alert_subscription",
    generatedAt: "2026-07-28T04:00:00.000Z",
    subscription: {
      subscriptionId: "subscription-one",
      projectId: scope.projectId,
      ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
      ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
      sourceId: scope.sourceId,
      userId: scope.actor ?? "member_user",
      enabled: request.enabled,
      minimumSeverity: request.minimumSeverity ?? "attention",
      notifyOn: request.notifyOn ?? ["opened", "resolved"],
      createdAt: "2026-07-28T04:00:00.000Z",
      updatedAt: "2026-07-28T04:00:00.000Z"
    }
  };
}

export function sourceMirrorAlertReconcileResponse(): DataConnectionSourceMirrorAlertReconcileResponse {
  return {
    ok: true,
    kind: "data_connection_source_mirror_alert_reconcile",
    generatedAt: "2026-07-28T04:00:00.000Z",
    notifications: []
  };
}

export function sourceMirrorGovernanceResponse(): DataConnectionSourceMirrorGovernanceResponse {
  const health = sourceMirrorHealthResponse();
  const response: Omit<DataConnectionSourceMirrorGovernanceResponse, "kernel"> = {
    ok: false,
    kind: "data_connection_source_mirror_governance",
    generatedAt: "2026-06-20T00:05:00.000Z",
    health: health.health,
    summary: {
      mirrors: health.summary,
      schemaReviews: {
        total: 1,
        pending: 1,
        approved: 0,
        rejected: 0,
        superseded: 0,
        changed: 1,
        latestPendingRequestedAt: "2026-06-20T00:04:30.000Z"
      },
      schemaSnapshots: {
        total: 1,
        changed: 1,
        unchanged: 0,
        firstSeen: 0,
        artifactCount: 1,
        fieldCount: 4,
        latestRecordedAt: "2026-06-20T00:04:20.000Z"
      }
    }
  };
  return {
    ...response,
    kernel: platformDatasetKernelReadModelFromDataConnectionMirrorGovernance(response)
  };
}

export function sourceMirrorRunsResponse(): DataConnectionSourceMirrorRunsResponse {
  const run = sourceMirrorRunRecord();
  return {
    ok: true,
    kind: "data_connection_source_mirror_runs",
    generatedAt: "2026-06-20T00:05:00.000Z",
    items: [run],
    page: { limit: 30, nextCursor: null },
    summary: {
        total: 1,
        running: 0,
        completed: 1,
        failed: 0,
        canceled: 0,
        rowsMirrored: run.rowsMirrored ?? 0,
        bytesMirrored: run.bytesMirrored ?? 0,
        latestFinishedAt: run.finishedAt
    }
};
}

export function sourceMirrorCheckpointsResponse(): DataConnectionSourceMirrorCheckpointsResponse {
  const checkpoint = sourceMirrorRunResponse(sourceMirrorRunRecord()).checkpoint!;
  return {
    ok: true,
    kind: "data_connection_source_mirror_checkpoints",
    generatedAt: "2026-06-20T00:05:00.000Z",
    items: [checkpoint],
    page: { limit: 1, nextCursor: {
            dueAt: "2026-06-20T00:05:00.000Z",
            checkpointId: checkpoint.checkpointId
        } },
    summary: {
        total: 1,
        ready: 1,
        running: 0,
        replayRequired: 0,
        blocked: 0,
        paused: 0,
        due: 1,
        latestSuccessfulRunAt: checkpoint.lastSuccessfulRunAt
    }
};
}

export function sourceMirrorCheckpointDrainResponse(
  request: DataConnectionSourceMirrorCheckpointDrainRequest
): DataConnectionSourceMirrorCheckpointDrainResponse {
  const checkpoint = sourceMirrorRunResponse(sourceMirrorRunRecord()).checkpoint!;
  const run = {
    runId: "sync-run-one",
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: checkpoint.sourceId,
    sourceName: checkpoint.sourceName,
    status: "completed" as const,
    mode: "manual" as const,
    target: "SupportRequest",
    dryRun: false,
    rows: 1,
    startedAt: "2026-06-21T00:00:00.000Z",
    finishedAt: "2026-06-21T00:00:01.000Z",
    detail: "Completed.",
    blockers: [],
    toolNames: ["sync-one"],
    ...(checkpoint.projectId ? { projectId: checkpoint.projectId } : {}),
    ...(checkpoint.resourceId ? { resourceId: checkpoint.resourceId } : {}),
    ...(checkpoint.resourceType ? { resourceType: checkpoint.resourceType } : {})
  };
  return {
    ok: true,
    kind: "data_connection_source_mirror_checkpoint_drain",
    generatedAt: request.now ?? "2026-06-21T00:00:00.000Z",
    checkpoints: [checkpoint],
    runs: [run],
    results: [{
      checkpointId: checkpoint.checkpointId,
      mirrorId: checkpoint.mirrorId,
      sourceId: checkpoint.sourceId,
      syncId: "sync-one",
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
      rows: run.rows ?? 0
    }
  };
}

export function sourceMirrorCheckpointControlResponse(
  request: DataConnectionSourceMirrorCheckpointControlRequest
): DataConnectionSourceMirrorCheckpointControlResponse {
  const checkpoint = sourceMirrorRunResponse(sourceMirrorRunRecord()).checkpoint!;
  return {
    ok: true,
    kind: "data_connection_source_mirror_checkpoint_control",
    generatedAt: "2026-06-21T00:00:00.000Z",
    action: request.action,
    checkpoint: {
      ...checkpoint,
      status: request.action === "resume" ? "replay_required" : "paused",
      replayReason: request.reason
    }
  };
}

export function mirrorSchemaSnapshotsResponse(): DataConnectionMirrorSchemaSnapshotsResponse {
  return {
    ok: true,
    kind: "data_connection_mirror_schema_snapshots",
    generatedAt: "2026-06-20T00:06:00.000Z",
    items: [{
            snapshotId: "snapshot-one",
            mirrorId: "mirror-one",
            runId: "run-one",
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "data-connection-source",
            sourceId: "source-one",
            sourceName: "PostgreSQL source",
            sourceInstanceId: "instance-one",
            mode: "incremental",
            targetDatasetId: "dataset-one",
            targetObjectTypeId: "SupportRequest",
            schemaVersion: "v1",
            schemaDigest: "schema-one",
            previousSchemaDigest: "schema-zero",
            fieldFingerprint: "fingerprint-one",
            previousFieldFingerprint: "fingerprint-zero",
            change: {
                status: "changed",
                changedAt: "2026-06-20T00:06:00.000Z",
                previousFieldFingerprint: "fingerprint-zero",
                previousSchemaDigest: "schema-zero",
                addedFields: ["artifact.priority"],
                removedFields: [],
                changedFields: []
            },
            artifacts: [{
                    artifactId: "artifact:support_requests",
                    name: "Support requests",
                    fieldCount: 2,
                    fields: [
                        { name: "id", type: "TEXT" },
                        { name: "priority", type: "TEXT" }
                    ]
                }],
            artifactCount: 1,
            fieldCount: 2,
            recordedAt: "2026-06-20T00:06:00.000Z",
            evidence: ["Mirror mirror-one"],
            provenance: {
                provider: "source_mirror_schema_snapshot",
                registryVersion: "test",
                sourceSystem: "postgres"
            }
        }],
    page: { limit: 1, nextCursor: {
            recordedAt: "2026-06-20T00:06:00.000Z",
            snapshotId: "snapshot-one"
        } },
    summary: {
        total: 1,
        changed: 1,
        unchanged: 0,
        firstSeen: 0,
        artifactCount: 1,
        fieldCount: 2
    }
};
}

export function mirrorSchemaReviewsResponse(): DataConnectionMirrorSchemaReviewsResponse {
  return {
    ok: true,
    kind: "data_connection_mirror_schema_reviews",
    generatedAt: "2026-06-20T00:06:00.000Z",
    page: { limit: 30, nextCursor: null },
    items: [{
            reviewId: "mirror-schema-review-one",
            mirrorId: "mirror-one",
            runId: "mirror-run-one",
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "data-connection-source",
            sourceId: "source-one",
            sourceName: "PostgreSQL source",
            sourceInstanceId: "instance-one",
            schemaDigest: "schema-two",
            previousSchemaDigest: "schema-one",
            fieldFingerprint: "fingerprint-one",
            previousFieldFingerprint: "fingerprint-zero",
            change: {
                status: "changed",
                changedAt: "2026-06-20T00:06:00.000Z",
                previousFieldFingerprint: "fingerprint-zero",
                previousSchemaDigest: "schema-one",
                addedFields: ["artifact.priority"],
                removedFields: [],
                changedFields: []
            },
            status: "pending",
            requestedAt: "2026-06-20T00:06:00.000Z",
            evidence: ["Mirror mirror-one"],
            provenance: {
                provider: "source_mirror_schema_review",
                sourceSystem: "postgres",
                registryVersion: "test"
            }
        }],
    summary: {
        total: 1,
        pending: 1,
        approved: 0,
        rejected: 0,
        superseded: 0,
        changed: 1,
        firstSeen: 0
    }
};
}

export function mirrorSchemaReviewResponse(
  request: DataConnectionMirrorSchemaReviewDecisionRequest,
  scope: DataConnectionMirrorSchemaReviewScope
): DataConnectionMirrorSchemaReviewResponse {
  const listed = mirrorSchemaReviewsResponse().items[0]!;
  return {
    ok: true,
    kind: "data_connection_mirror_schema_review",
    generatedAt: "2026-06-20T00:07:00.000Z",
    review: {
      ...listed,
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      status: request.decision,
      decidedAt: "2026-06-20T00:07:00.000Z",
      ...(request.decidedBy ? { decidedBy: request.decidedBy } : {}),
      ...(request.reason ? { decisionReason: request.reason } : {})
    }
  };
}

export function mirroredDatasetRowsResponse(): DataConnectionMirroredDatasetRowsResponse {
  const row = mirroredDatasetRowRecord();
  const generatedAt = "2026-06-21T00:00:00.000Z";
  const kernel = platformDatasetKernelReadModelFromDataConnectionRows([row], { generatedAt });
  return {
    ok: true,
    kind: "data_connection_mirrored_dataset_rows",
    generatedAt,
    items: [row],
    page: { limit: 1, nextCursor: {
            updatedAt: "2026-06-21T00:00:00.000Z",
            rowId: row.rowId
        } },
    kernel,
    storage: mirroredDatasetStorageMetadata({
        source: "mirrored_dataset_rows",
        generatedAt
    }),
    summary: {
        total: 1,
        active: 1,
        deleted: 0
    }
};
}

export function governedDatasetQueryResponse(): DataConnectionGovernedDatasetQueryResponse {
  const rows = mirroredDatasetRowsResponse();
  const governance = sourceMirrorGovernanceResponse();
  const generatedAt = "2026-06-21T00:00:00.000Z";
  const kernel = platformDatasetKernelReadModelFromDataConnectionGovernedDataset(rows.items, governance, {
    generatedAt
  });
  return {
    ok: governance.ok,
    kind: "data_connection_governed_dataset_query",
    generatedAt,
    items: rows.items,
    page: { limit: 1, nextCursor: {
            updatedAt: "2026-06-21T00:00:00.000Z",
            rowId: "row-one"
        } },
    governance: {
        health: governance.health,
        summary: governance.summary
    },
    kernel,
    storage: mirroredDatasetStorageMetadata({
        source: "governed_dataset_query",
        generatedAt
    }),
    summary: {
        total: rows.summary.total,
        active: rows.summary.active,
        deleted: rows.summary.deleted,
        mirrors: governance.summary.mirrors.totalMirrors,
        staleMirrors: governance.summary.mirrors.staleMirrors,
        pendingSchemaReviews: governance.summary.schemaReviews.pending,
        changedSchemaReviews: governance.summary.schemaReviews.changed,
        changedSchemaSnapshots: governance.summary.schemaSnapshots.changed,
        artifactCount: governance.summary.schemaSnapshots.artifactCount,
        fieldCount: governance.summary.schemaSnapshots.fieldCount,
        latestRowUpdatedAt: "2026-06-21T00:00:00.000Z",
        latestGovernanceAt: "2026-06-20T00:05:00.000Z"
    }
};
}

export function mirroredDatasetStorageMetadata(input: {
  source: DataConnectionMirrorStorageReadSurfaceSource;
  generatedAt: string;
}): DataConnectionMirrorStorageKernelMetadata {
  return platformMirrorKernelDataConnectionReadSurfaceMetadata(input);
}

export function mirroredDatasetRowEventsResponse(): DataConnectionMirroredDatasetRowEventsResponse {
  const event = mirroredDatasetRowEvent();
  const generatedAt = "2026-06-21T00:00:00.000Z";
  return {
    ok: true,
    kind: "data_connection_mirrored_dataset_row_events",
    generatedAt,
    events: [event],
    kernel: platformDatasetKernelReadModelFromDataConnectionRowEvents([event], { generatedAt }),
    summary: {
      total: 1,
      upserted: 1,
      deleted: 0,
      latestCommittedAt: event.committedAt
    }
  };
}

export function sourceMirrorRunRecord(
  overrides: Partial<DataConnectionSourceMirrorRunRecord> = {}
): DataConnectionSourceMirrorRunRecord {
  return {
    runId: "mirror-run-demo",
    mirrorId: "source-mirror-demo",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceName: "PostgreSQL demo",
    sourceInstanceId: "source-postgres-demo:instance",
    mode: "incremental",
    status: "completed",
    targetDatasetId: "dataset:postgres-demo",
    targetObjectTypeId: "objectType:SupportRequest",
    checkpointBefore: "cursor-1",
    checkpointAfter: "cursor-2",
    watermark: "2026-06-20T00:03:00.000Z",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    startedAt: "2026-06-20T00:00:00.000Z",
    finishedAt: "2026-06-20T00:04:00.000Z",
    rowsMirrored: 1200,
    bytesMirrored: 2048,
    changesInserted: 900,
    changesUpdated: 250,
    changesDeleted: 50,
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres"
    },
    ...overrides
  };
}

export function mirroredDatasetRowEvent(
  overrides: Partial<DataConnectionMirroredDatasetRowEventRecord> = {}
): DataConnectionMirroredDatasetRowEventRecord {
  return {
    eventId: "row-event-demo",
    rowId: "support-request:SR-100",
    mirrorId: "source-mirror-demo",
    runId: "mirror-run-demo",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceInstanceId: "source-postgres-demo:instance",
    sourcePrimaryKey: "support_requests/SR-100",
    operation: "upsert",
    targetDatasetId: "dataset:postgres-demo",
    targetObjectTypeId: "objectType:SupportRequest",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    contentDigest: "sha256:row",
    payload: { requestId: "SR-100", title: "Pump vibration" },
    searchText: "SR-100 Pump vibration",
    committedAt: "2026-06-21T00:00:00.000Z",
    ingestedAt: "2026-06-21T00:00:01.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres"
    },
    ...overrides
  };
}

export function mirroredDatasetRowRecord(
  overrides: Partial<DataConnectionMirroredDatasetRowsResponse["items"][number]> = {}
): DataConnectionMirroredDatasetRowsResponse["items"][number] {
  return {
    rowId: "support-request:SR-100",
    mirrorId: "source-mirror-demo",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "data-connection-source",
    sourceId: "source-postgres-demo",
    sourceInstanceId: "source-postgres-demo:instance",
    sourcePrimaryKey: "support_requests/SR-100",
    targetDatasetId: "dataset:postgres-demo",
    targetObjectTypeId: "objectType:SupportRequest",
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    contentDigest: "sha256:row",
    payload: { requestId: "SR-100", title: "Pump vibration" },
    searchText: "SR-100 Pump vibration",
    latestEventId: "row-event-demo",
    lastRunId: "mirror-run-demo",
    active: true,
    firstSeenAt: "2026-06-21T00:00:00.000Z",
    updatedAt: "2026-06-21T00:00:00.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "postgres"
    },
    ...overrides
  };
}

export function registryResponse(_scope: DataConnectionProjectScope = {}): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-05T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 2,
      agents: 0,
      webhooks: 0,
      ready: 3,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-codebeamer-rest",
      name: "Codebeamer ALM REST",
      kind: "codebeamer-rest",
      status: "ready",
      runtime: "external_http",
      system: "PTC Codebeamer",
      description: "Codebeamer source",
      owner: "platform",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-codebeamer-tracker-items", "sync-codebeamer-traceability"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        diagnostics: []
      }
    }],
    sourceInstances: [],
    sourceTypes: [{
      id: "codebeamer-rest",
      name: "PTC Codebeamer",
      family: "ALM and requirements",
      protocol: "REST",
      status: "beta",
      description: "Codebeamer REST source",
      icon: "application",
      capabilities: ["Batch syncs"],
      declaredCapabilities: ["Batch syncs"],
      effectiveCapabilities: [
        "test_connection",
        "source_exploration",
        "inspect_schema",
        "preview_records",
        "plan_sync",
        "batch_sync"
      ],
      runtimeAvailability: "executable",
      creationAvailability: "wizard",
      effectiveOperations: [
        "testConnection",
        "discoverSources",
        "inspectSchema",
        "previewRecords",
        "planSync",
        "runSync"
      ],
      runtimeAdapterIds: ["platform.codebeamer"],
      runtimeDiagnostics: ["Test fixture runtime is executable."],
      runtimeSummary: "Loaded test runtime capabilities.",
      workerSupport: ["foundry_worker", "agent_worker"],
      setupRequirements: [],
      configuration: {
        version: "1",
        connectionModes: ["direct", "agent"],
        defaultConnectionMode: "direct",
        fields: [
          { key: "endpoint", label: "Codebeamer base URL", type: "string", required: false },
          { key: "scope", label: "Project and tracker scope", type: "string", required: false }
        ],
        credentialModes: [{ id: "basic", label: "Username and password", fields: [] }]
      }
    }],
    syncs: [{
      id: "sync-codebeamer-tracker-items",
      sourceId: "source-codebeamer-rest",
      name: "Codebeamer tracker item preview",
      mode: "batch",
      status: "ready",
      target: "Tracker item snapshots",
      description: "Tracker preview",
      schedule: "On demand",
      tools: [],
      blockers: []
    }, {
      id: "sync-codebeamer-traceability",
      sourceId: "source-codebeamer-rest",
      name: "Codebeamer traceability preview",
      mode: "batch",
      status: "ready",
      target: "Requirement traceability",
      description: "Traceability preview",
      schedule: "On demand",
      tools: [],
      blockers: []
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: false,
      root: "test",
      mode: "configuration_required",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "test",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

export function syncRunsResponse(): DataConnectionSyncRunsResponse {
  return {
    ok: true,
    kind: "data_connection_sync_runs",
    generatedAt: "2026-06-05T00:00:00.000Z",
    root: "test",
    items: [],
    page: { limit: 30, nextCursor: null }
};
}

export function syncSchedulesResponse(): DataConnectionSyncSchedulesResponse {
  return {
    ok: true,
    kind: "data_connection_sync_schedules",
    generatedAt: "2026-06-05T00:00:00.000Z",
    items: [],
    page: { limit: 30, nextCursor: null },
    summary: {
        total: 0,
        active: 0,
        paused: 0,
        blocked: 0,
        due: 0
    }
};
}

export function syncScheduleResponse(request: DataConnectionSyncScheduleUpsertRequest): DataConnectionSyncScheduleResponse {
  return {
    ok: true,
    kind: "data_connection_sync_schedule",
    generatedAt: "2026-06-05T00:00:00.000Z",
    schedule: {
      scheduleId: "schedule-sync-one",
      syncId: request.syncId,
      syncName: request.syncId,
      sourceId: "source-one",
      sourceName: "source-one",
      status: request.status ?? "active",
      schedule: "Every 1 minute",
      intervalMs: request.intervalMs,
      nextRunAt: request.nextRunAt ?? "2026-06-05T00:01:00.000Z",
      dryRun: request.dryRun ?? true,
      createdAt: "2026-06-05T00:00:00.000Z",
      updatedAt: "2026-06-05T00:00:00.000Z",
      diagnostics: [],
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {})
    }
  };
}

export function syncScheduleDrainResponse(
  request: DataConnectionSyncScheduleDrainRequest,
  _scope: DataConnectionProjectScope
): DataConnectionSyncScheduleDrainResponse {
  return {
    ok: true,
    kind: "data_connection_sync_schedule_drain",
    generatedAt: "2026-06-05T00:00:00.000Z",
    schedules: [],
    runs: [],
    results: [],
    summary: {
      due: 0,
      drained: 0,
      completed: 0,
      blocked: 0,
      skipped: 0,
      rows: 0,
      ...(request.now ? { nextRunAt: request.now } : {})
    }
  };
}

export function syncRunResponse(): DataConnectionSyncRunResponse {
  return {
    ok: true,
    kind: "data_connection_sync_run",
    generatedAt: "2026-06-05T00:00:00.000Z",
    root: "test",
    runs: [],
    summary: {
      requested: 1,
      completed: 0,
      blocked: 0,
      queued: 1,
      rows: 0
    }
  };
}

export function authService(userId: string): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        status: "active",
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        roles: [],
        groups: [],
        permissions: [],
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
}

export function projectService(
  role: PlatformProjectRole,
  memberUserId: string,
  options: {
    createdResources?: Array<{ projectId: string; request: Parameters<PlatformProjectService["createResource"]>[1] }>;
    deletedResources?: Array<{ projectId: string; resourceId: string; request: Parameters<NonNullable<PlatformProjectService["deleteResource"]>>[2] }>;
    updatedResources?: Array<{ projectId: string; resourceId: string; request: Parameters<PlatformProjectService["updateResource"]>[2] }>;
    listedResources?: PlatformProjectResourceRecord[];
  } = {}
): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: options.listedResources?.length ?? 0,
      items: options.listedResources ?? [],
      page: { limit: 100, nextCursor: null }}),
    getResource: async (projectId, resourceId) => {
      const resource = options.listedResources?.find((item) =>
        item.projectId === projectId && item.resourceId === resourceId
      );
      if (!resource) throw Object.assign(new Error("project resource not found"), { status: 404 });
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource
      };
    },
    authorizeResource: async (projectId, resourceId) => {
      const resource = options.listedResources?.find((item) =>
        item.projectId === projectId && item.resourceId === resourceId
      );
      if (!resource) throw Object.assign(new Error("project resource not found"), { status: 404 });
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource
      };
    },
    createResource: async (projectId, request) => {
      options.createdResources?.push({ projectId, request });
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource: projectResource(projectId, request)
      };
    },
    updateResource: async (projectId, resourceId, request) => {
      options.updatedResources?.push({ projectId, resourceId, request });
      const existing = options.listedResources?.find((item) =>
        item.projectId === projectId && item.resourceId === resourceId
      ) ?? projectResource(projectId, { resourceId });
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource: {
          ...existing,
          ...(request.name !== undefined ? { name: request.name ?? existing.name } : {}),
          ...(request.kind !== undefined ? { kind: request.kind === "link" ? "link" : "folder" } : {}),
          ...(request.resourceType !== undefined ? { resourceType: request.resourceType ?? existing.resourceType } : {}),
          ...(request.status !== undefined ? { status: request.status === "active" ? "active" : "draft" } : {}),
          ...(request.icon !== undefined ? { icon: request.icon ?? existing.icon } : {}),
          ...(request.sourceUrl !== undefined ? { sourceUrl: request.sourceUrl ?? undefined } : {}),
          ...(request.tags !== undefined ? { tags: Array.isArray(request.tags) ? request.tags.map(String) : [] } : {}),
          ...(request.metadata !== undefined ? { metadata: request.metadata as Record<string, unknown> | undefined } : {}),
          resourceId,
          projectId,
          updatedAt: "2026-06-05T00:00:00.000Z",
          updatedBy: request.actor ?? "member_user"
        }
      };
    },
    archiveResource: unused,
    deleteResource: async (projectId, resourceId, request = {}) => {
      options.deletedResources?.push({ projectId, resourceId, request });
      const existing = options.listedResources?.find((item) => item.projectId === projectId && item.resourceId === resourceId)
        ?? projectResource(projectId, { resourceId, resourceType: "data-connection-source", status: "active" });
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-06-05T00:00:00.000Z",
        resource: { ...existing, status: "deleted", updatedBy: request.actor ?? "member_user" }
      };
    },
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

export function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

export function projectResource(
  projectId: string,
  request: Parameters<PlatformProjectService["createResource"]>[1]
): PlatformProjectResourceRecord {
  return {
    resourceId: request.resourceId ?? "resource-one",
    projectId,
    name: request.name ?? "Resource One",
    kind: request.kind === "link" ? "link" : "folder",
    resourceType: request.resourceType ?? "file",
    status: request.status === "active" ? "active" : "draft",
    icon: request.icon ?? "document",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: request.actor ?? "member_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: request.actor ?? "member_user",
    tags: Array.isArray(request.tags) ? request.tags.map(String) : [],
    metadata: request.metadata as Record<string, unknown> | undefined
  };
}

export function listen(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

export function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
