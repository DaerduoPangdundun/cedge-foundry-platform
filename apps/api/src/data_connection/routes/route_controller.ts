import type {
  DataConnectionConnectorAgentHeartbeatRequest,
  DataConnectionConnectorAgentRegistrationRequest,
  DataConnectionMirrorSchemaReviewDecisionRequest,
  DataConnectionOperationRequest,
  DataConnectionSourceCredentialRotateRequest,
  DataConnectionSourceMirrorCheckpointDrainRequest,
  DataConnectionSourceMirrorCheckpointControlRequest,
  DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourcePreviewRequest,
  DataConnectionSyncScheduleDrainRequest,
  DataConnectionSyncScheduleUpsertRequest,
  DataConnectionSyncRunRequest,
  DataConnectionWriteBackProposalDecisionRequest,
  DataConnectionWriteBackProposalDrainRequest,
  DataConnectionWriteBackProposalExecutionRequest,
  DataConnectionWriteBackProposalReconcileRequest,
  DataConnectionWriteBackRequest
} from "#shared/data-connection";
import type {
  DataConnectionConnectorAgentListScope,
  DataConnectionOperationListScope,
  DataConnectionProjectScope,
  DataConnectionSyncScheduleListScope,
  DataConnectionSyncSnapshotListScope,
  DataConnectionSyncRunListScope
} from "../scope/project_scope.js";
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
} from "../service_contract.js";
import {
  buildDataConnectionAgentsRouteResponse,
  buildDataConnectionConfigHealthRouteResponse,
  buildDataConnectionSourcesRouteResponse,
  buildDataConnectionSyncsRouteResponse,
  buildDataConnectionValidationRouteResponse,
  buildDataConnectionWebhooksRouteResponse
} from "./registry_route_model.js";

export type DataConnectionRouteControllerOutcome = "ok" | "not_found" | "unavailable" | "upstream_failure";

export interface DataConnectionRouteControllerResult<T = unknown> {
  body: T;
  outcome: DataConnectionRouteControllerOutcome;
}

export interface DataConnectionRouteController {
  registry(scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  discoverSources(
    request?: DataConnectionProjectScope & { sourceTypeId?: string; query?: string; limit?: number; requestedBy?: string }
  ): Promise<DataConnectionRouteControllerResult>;
  config(scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  validation(scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  sources(scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  sourceInstances(scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  sourceHealthRecords(limit: number, scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  sourceAccesses(limit: number, scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  recordSourceAccess(sourceId: string, scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  sourceCredentials(scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  rotateSourceCredential(
    request: DataConnectionSourceCredentialRotateRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  sourceSchema(sourceId: string, scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  sourcePreview(
    sourceId: string,
    request: DataConnectionSourcePreviewRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  syncPreview(
    syncId: string,
    request: DataConnectionSourcePreviewRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  connectorObjectSchema(
    objectRef: string,
    sourceTypeId: string,
    scope?: DataConnectionProjectScope,
    sourceId?: string
  ): Promise<DataConnectionRouteControllerResult>;
  connectorObjectPreview(
    objectRef: string,
    sourceTypeId: string,
    request: DataConnectionSourcePreviewRequest,
    scope?: DataConnectionProjectScope,
    sourceId?: string
  ): Promise<DataConnectionRouteControllerResult>;
  syncs(scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  runs(limit: number, scope?: DataConnectionSyncRunListScope): Promise<DataConnectionRouteControllerResult>;
  syncSchedules(limit: number, scope?: DataConnectionSyncScheduleListScope): Promise<DataConnectionRouteControllerResult>;
  upsertSyncSchedule(
    request: DataConnectionSyncScheduleUpsertRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  deleteSyncSchedule(
    scheduleId: string,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  drainSyncSchedules(
    request: DataConnectionSyncScheduleDrainRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  operations(limit: number, scope?: DataConnectionOperationListScope): Promise<DataConnectionRouteControllerResult>;
  sourceMirrors(limit: number, scope?: DataConnectionSourceMirrorScope): Promise<DataConnectionRouteControllerResult>;
  sourceMirrorHealth(scope?: DataConnectionSourceMirrorHealthScope): Promise<DataConnectionRouteControllerResult>;
  sourceMirrorAlerts(scope: DataConnectionSourceMirrorAlertScope): Promise<DataConnectionRouteControllerResult>;
  upsertSourceMirrorAlertSubscription(
    request: DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
    scope: DataConnectionSourceMirrorAlertScope
  ): Promise<DataConnectionRouteControllerResult>;
  reconcileSourceMirrorAlert(scope: DataConnectionSourceMirrorAlertScope): Promise<DataConnectionRouteControllerResult>;
  sourceMirrorGovernance(scope?: DataConnectionSourceMirrorGovernanceScope): Promise<DataConnectionRouteControllerResult>;
  sourceMirrorRuns(limit: number, scope?: DataConnectionSourceMirrorRunScope): Promise<DataConnectionRouteControllerResult>;
  sourceMirrorCheckpoints(
    limit: number,
    scope?: DataConnectionSourceMirrorCheckpointScope
  ): Promise<DataConnectionRouteControllerResult>;
  drainSourceMirrorCheckpoints(
    request: DataConnectionSourceMirrorCheckpointDrainRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  controlSourceMirrorCheckpoint(
    checkpointId: string,
    request: DataConnectionSourceMirrorCheckpointControlRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  recordSourceMirrorRun(
    request: DataConnectionSourceMirrorRunRecord,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  mirrorSchemaReviews(limit: number, scope?: DataConnectionMirrorSchemaReviewScope): Promise<DataConnectionRouteControllerResult>;
  mirrorSchemaSnapshots(limit: number, scope?: DataConnectionMirrorSchemaSnapshotScope): Promise<DataConnectionRouteControllerResult>;
  decideMirrorSchemaReview(
    reviewId: string,
    request: DataConnectionMirrorSchemaReviewDecisionRequest,
    scope?: DataConnectionMirrorSchemaReviewScope
  ): Promise<DataConnectionRouteControllerResult>;
  mirroredDatasetRows(limit: number, scope?: DataConnectionMirroredDatasetRowScope): Promise<DataConnectionRouteControllerResult>;
  governedDatasetQuery(limit: number, scope?: DataConnectionGovernedDatasetQueryScope): Promise<DataConnectionRouteControllerResult>;
  mirroredDatasetRowEvents(limit: number, scope?: DataConnectionMirroredDatasetRowEventScope): Promise<DataConnectionRouteControllerResult>;
  writeBackProposals(limit: number, scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
  decideWriteBackProposal(
    proposalId: string,
    decision: "approved" | "rejected",
    request: DataConnectionWriteBackProposalDecisionRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  executeWriteBackProposal(
    proposalId: string,
    request: DataConnectionWriteBackProposalExecutionRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  reconcileWriteBackProposalRevision(
    proposalId: string,
    request: DataConnectionWriteBackProposalReconcileRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  drainWriteBackProposals(
    request: DataConnectionWriteBackProposalDrainRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  snapshots(limit: number, scope?: DataConnectionSyncSnapshotListScope): Promise<DataConnectionRouteControllerResult>;
  planSyncs(
    request: DataConnectionSyncRunRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  runSyncs(
    request: DataConnectionSyncRunRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  runOperation(
    request: DataConnectionOperationRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  writeBackRecords(
    request: DataConnectionWriteBackRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  agents(scope?: DataConnectionConnectorAgentListScope): Promise<DataConnectionRouteControllerResult>;
  registerAgent(
    request: DataConnectionConnectorAgentRegistrationRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  recordAgentHeartbeat(
    request: DataConnectionConnectorAgentHeartbeatRequest,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionRouteControllerResult>;
  webhooks(scope?: DataConnectionProjectScope): Promise<DataConnectionRouteControllerResult>;
}

export function createDataConnectionRouteController(
  service: DataConnectionService
): DataConnectionRouteController {
  const scopedRegistry = (scope?: DataConnectionProjectScope) => service.registry(scope);
  return {
    async registry(scope) {
      return ok(await scopedRegistry(scope));
    },
    async discoverSources(request = {}) {
      if (!service.discoverSources) {
        return {
          body: { error: "data connection source discovery service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.discoverSources(request));
    },
    async config(scope) {
      return ok(buildDataConnectionConfigHealthRouteResponse(await scopedRegistry(scope)));
    },
    async validation(scope) {
      return ok(buildDataConnectionValidationRouteResponse(await scopedRegistry(scope)));
    },
    async sources(scope) {
      return ok(buildDataConnectionSourcesRouteResponse(await scopedRegistry(scope)));
    },
    async sourceInstances(scope) {
      if (!service.listSourceInstances) {
        return unavailable("data connection source instance service unavailable");
      }
      return ok(await service.listSourceInstances(scope));
    },
    async sourceHealthRecords(limit, scope) {
      if (!service.listSourceHealthRecords) {
        return unavailable("data connection source health record service unavailable");
      }
      return ok(await service.listSourceHealthRecords(limit, scope));
    },
    async sourceAccesses(limit, scope) {
      if (!service.listSourceAccesses) {
        return unavailable("data connection source access service unavailable");
      }
      return ok(await service.listSourceAccesses(limit, scope));
    },
    async recordSourceAccess(sourceId, scope) {
      if (!service.recordSourceAccess) {
        return unavailable("data connection source access service unavailable");
      }
      const recorded = await service.recordSourceAccess(sourceId, scope);
      return recorded
        ? ok(recorded)
        : { body: { error: "data connection source not found" }, outcome: "not_found" };
    },
    async sourceCredentials(scope) {
      if (!service.listSourceCredentials) {
        return {
          body: { error: "data connection source credential service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listSourceCredentials(scope));
    },
    async rotateSourceCredential(request, scope) {
      if (!service.rotateSourceCredential) {
        return {
          body: { error: "data connection source credential service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.rotateSourceCredential(trustedSourceCredentialRotateRequest(request, scope), scope));
    },
    async sourceSchema(sourceId, scope) {
      return foundOrMissing(await service.sourceSchema(sourceId, scope));
    },
    async sourcePreview(sourceId, request, scope) {
      return foundOrMissing(await service.sourcePreview(sourceId, request, scope));
    },
    async syncPreview(syncId, request, scope) {
      if (!service.syncPreview) {
        return unavailable("data connection sync preview service unavailable");
      }
      return foundOrMissing(await service.syncPreview(syncId, request, scope));
    },
    async connectorObjectSchema(objectRef, sourceTypeId, scope, sourceId) {
      if (!service.connectorObjectSchema) {
        return {
          body: { error: "data connection connector object schema service unavailable" },
          outcome: "unavailable"
        };
      }
      return foundOrMissing(await service.connectorObjectSchema(objectRef, sourceTypeId, scope, sourceId));
    },
    async connectorObjectPreview(objectRef, sourceTypeId, request, scope, sourceId) {
      if (!service.connectorObjectPreview) {
        return {
          body: { error: "data connection connector object preview service unavailable" },
          outcome: "unavailable"
        };
      }
      const preview = await service.connectorObjectPreview(objectRef, sourceTypeId, request, scope, sourceId);
      return preview?.ok === false
        ? { body: preview, outcome: "upstream_failure" }
        : foundOrMissing(preview);
    },
    async syncs(scope) {
      return ok(buildDataConnectionSyncsRouteResponse(await scopedRegistry(scope)));
    },
    async runs(limit, scope) {
      return ok(await service.listRuns(limit, scope));
    },
    async syncSchedules(limit, scope) {
      if (!service.listSyncSchedules) {
        return {
          body: { error: "data connection sync schedule service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listSyncSchedules(limit, scope));
    },
    async upsertSyncSchedule(request, scope) {
      if (!service.upsertSyncSchedule) {
        return {
          body: { error: "data connection sync schedule service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.upsertSyncSchedule(trustedScopedRequest(request, scope), scope));
    },
    async deleteSyncSchedule(scheduleId, scope) {
      if (!service.deleteSyncSchedule) {
        return unavailable("data connection sync schedule service unavailable");
      }
      return ok(await service.deleteSyncSchedule(scheduleId, scope));
    },
    async drainSyncSchedules(request, scope) {
      if (!service.drainSyncSchedules) {
        return {
          body: { error: "data connection sync schedule drain service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.drainSyncSchedules(request, scope));
    },
    async operations(limit, scope) {
      if (!service.listOperations) {
        return unavailable("data connection operation service unavailable");
      }
      return ok(await service.listOperations(limit, scope));
    },
    async sourceMirrors(limit, scope) {
      if (!service.listSourceMirrors) {
        return {
          body: { error: "data connection source mirror service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listSourceMirrors(limit, scope));
    },
    async sourceMirrorHealth(scope) {
      if (!service.sourceMirrorHealth) {
        return {
          body: { error: "data connection source mirror health service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.sourceMirrorHealth(scope));
    },
    async sourceMirrorAlerts(scope) {
      if (!service.sourceMirrorAlerts) {
        return {
          body: { error: "data connection source mirror alert service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.sourceMirrorAlerts(scope));
    },
    async upsertSourceMirrorAlertSubscription(request, scope) {
      if (!service.upsertSourceMirrorAlertSubscription) {
        return {
          body: { error: "data connection source mirror alert subscription service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.upsertSourceMirrorAlertSubscription(request, scope));
    },
    async reconcileSourceMirrorAlert(scope) {
      if (!service.reconcileSourceMirrorAlert) {
        return {
          body: { error: "data connection source mirror alert reconciliation service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.reconcileSourceMirrorAlert(scope));
    },
    async sourceMirrorGovernance(scope) {
      if (!service.sourceMirrorGovernance) {
        return {
          body: { error: "data connection source mirror governance service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.sourceMirrorGovernance(scope));
    },
    async sourceMirrorRuns(limit, scope) {
      if (!service.listSourceMirrorRuns) {
        return {
          body: { error: "data connection source mirror run service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listSourceMirrorRuns(limit, scope));
    },
    async sourceMirrorCheckpoints(limit, scope) {
      if (!service.listSourceMirrorCheckpoints) {
        return {
          body: { error: "data connection source mirror checkpoint service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listSourceMirrorCheckpoints(limit, scope));
    },
    async drainSourceMirrorCheckpoints(request, scope) {
      if (!service.drainSourceMirrorCheckpoints) {
        return {
          body: { error: "data connection source mirror checkpoint drain service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.drainSourceMirrorCheckpoints(request, scope));
    },
    async controlSourceMirrorCheckpoint(checkpointId, request, scope) {
      if (!service.controlSourceMirrorCheckpoint) {
        return {
          body: { error: "data connection source mirror checkpoint control service unavailable" },
          outcome: "unavailable"
        };
      }
      const response = await service.controlSourceMirrorCheckpoint(checkpointId, request, scope);
      return response
        ? ok(response)
        : { body: { error: "data connection source mirror checkpoint not found" }, outcome: "not_found" };
    },
    async recordSourceMirrorRun(request, scope) {
      if (!service.recordSourceMirrorRun) {
        return {
          body: { error: "data connection source mirror run service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.recordSourceMirrorRun(trustedScopedRequest(request, scope), scope));
    },
    async mirrorSchemaReviews(limit, scope) {
      if (!service.listMirrorSchemaReviews) {
        return {
          body: { error: "data connection mirror schema review service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listMirrorSchemaReviews(limit, scope));
    },
    async mirrorSchemaSnapshots(limit, scope) {
      if (!service.listMirrorSchemaSnapshots) {
        return {
          body: { error: "data connection mirror schema snapshot service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listMirrorSchemaSnapshots(limit, scope));
    },
    async decideMirrorSchemaReview(reviewId, request, scope) {
      if (!service.decideMirrorSchemaReview) {
        return {
          body: { error: "data connection mirror schema review service unavailable" },
          outcome: "unavailable"
        };
      }
      const response = await service.decideMirrorSchemaReview(reviewId, request, scope);
      return response ? ok(response) : { body: { error: "data connection mirror schema review not found" }, outcome: "not_found" };
    },
    async mirroredDatasetRows(limit, scope) {
      if (!service.listMirroredDatasetRows) {
        return {
          body: { error: "data connection mirrored dataset row service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listMirroredDatasetRows(limit, scope));
    },
    async governedDatasetQuery(limit, scope) {
      if (!service.queryGovernedDataset) {
        return {
          body: { error: "data connection governed dataset query service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.queryGovernedDataset(limit, scope));
    },
    async mirroredDatasetRowEvents(limit, scope) {
      if (!service.listMirroredDatasetRowEvents) {
        return {
          body: { error: "data connection mirrored dataset row event service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.listMirroredDatasetRowEvents(limit, scope));
    },
    async writeBackProposals(limit, scope) {
      if (service.listWriteBackProposals) {
        return ok(await service.listWriteBackProposals(limit, scope));
      }
      return ok({
        ok: true,
        kind: "data_connection_writeback_proposals",
        generatedAt: new Date().toISOString(),
        proposals: [],
        auditTrail: [],
        summary: {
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
        }
      });
    },
    async decideWriteBackProposal(proposalId, decision, request, scope) {
      if (!service.decideWriteBackProposal) {
        return {
          body: { error: "data connection writeback proposal decision service unavailable" },
          outcome: "unavailable"
        };
      }
      const result = await service.decideWriteBackProposal(proposalId, decision, request, scope);
      return result
        ? ok(result)
        : {
            body: { error: "data connection writeback proposal not found" },
            outcome: "not_found"
          };
    },
    async executeWriteBackProposal(proposalId, request, scope) {
      if (!service.executeWriteBackProposal) {
        return {
          body: { error: "data connection writeback proposal execution service unavailable" },
          outcome: "unavailable"
        };
      }
      const result = await service.executeWriteBackProposal(proposalId, request, scope);
      return result
        ? ok(result)
        : {
            body: { error: "data connection writeback proposal not found" },
            outcome: "not_found"
          };
    },
    async reconcileWriteBackProposalRevision(proposalId, request, scope) {
      if (!service.reconcileWriteBackProposalRevision) {
        return {
          body: { error: "data connection writeback proposal reconciliation service unavailable" },
          outcome: "unavailable"
        };
      }
      const result = await service.reconcileWriteBackProposalRevision(proposalId, request, scope);
      return result
        ? ok(result)
        : {
            body: { error: "data connection writeback proposal not found" },
            outcome: "not_found"
          };
    },
    async drainWriteBackProposals(request, scope) {
      if (!service.drainWriteBackProposals) {
        return {
          body: { error: "data connection writeback proposal drain service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.drainWriteBackProposals(request, scope));
    },
    async snapshots(limit, scope) {
      if (!service.listSyncSnapshots) {
        return unavailable("data connection sync snapshot service unavailable");
      }
      return ok(await service.listSyncSnapshots(limit, scope));
    },
    async planSyncs(request, scope) {
      if (!service.planSyncs) {
        return {
          body: { error: "data connection sync planning service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.planSyncs(trustedScopedRequest(request, scope)));
    },
    async runSyncs(request, scope) {
      return ok(await service.runSyncs(trustedScopedRequest(request, scope)));
    },
    async runOperation(request, scope) {
      if (!service.runOperation) {
        return {
          body: { error: "data connection operation service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.runOperation(trustedScopedRequest(request, scope)));
    },
    async writeBackRecords(request, scope) {
      if (!service.writeBackRecords) {
        return {
          body: { error: "data connection writeback service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.writeBackRecords(trustedScopedRequest(request, scope)));
    },
    async agents(scope) {
      if (service.listConnectorAgents) {
        return ok(await service.listConnectorAgents(scope));
      }
      return ok(buildDataConnectionAgentsRouteResponse(await scopedRegistry(scope)));
    },
    async registerAgent(request, scope) {
      if (!service.registerConnectorAgent) {
        return {
          body: { error: "data connection connector agent registry unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.registerConnectorAgent(request, scope));
    },
    async recordAgentHeartbeat(request, scope) {
      if (!service.recordConnectorAgentHeartbeat) {
        return {
          body: { error: "data connection connector agent heartbeat service unavailable" },
          outcome: "unavailable"
        };
      }
      return ok(await service.recordConnectorAgentHeartbeat(request, scope));
    },
    async webhooks(scope) {
      return ok(buildDataConnectionWebhooksRouteResponse(await scopedRegistry(scope)));
    }
  };
}

export function dataConnectionPreviewRequestFromQuery(
  fieldNames: string[],
  limit: number
): DataConnectionSourcePreviewRequest {
  return {
    fieldNames: fieldNames.length ? fieldNames : undefined,
    limit
  };
}

function ok<T>(body: T): DataConnectionRouteControllerResult<T> {
  return { body, outcome: "ok" };
}

function unavailable(message: string): DataConnectionRouteControllerResult<{ error: string }> {
  return { body: { error: message }, outcome: "unavailable" };
}

function trustedScopedRequest<T extends object>(
  request: T,
  scope: DataConnectionProjectScope | undefined
): T & DataConnectionProjectScope {
  if (scope === undefined) return request as T & DataConnectionProjectScope;
  const scoped = { ...request, ...scope } as T & DataConnectionProjectScope;
  if (!scope.projectId) delete scoped.projectId;
  if (!scope.resourceId) delete scoped.resourceId;
  if (!scope.resourceType) delete scoped.resourceType;
  return scoped;
}

function trustedSourceCredentialRotateRequest(
  request: DataConnectionSourceCredentialRotateRequest,
  scope: DataConnectionProjectScope | undefined
): DataConnectionSourceCredentialRotateRequest & DataConnectionProjectScope {
  return trustedScopedRequest({
    sourceId: request.sourceId,
    ...(request.value !== undefined ? { value: request.value } : {}),
    ...(request.values !== undefined ? { values: request.values } : {}),
    ...(request.label !== undefined ? { label: request.label } : {}),
    ...(request.rotationIntervalDays !== undefined ? { rotationIntervalDays: request.rotationIntervalDays } : {}),
    ...(request.requestedBy !== undefined ? { requestedBy: request.requestedBy } : {})
  }, scope);
}

function foundOrMissing<T>(body: T | null): DataConnectionRouteControllerResult<T | { error: string }> {
  return body
    ? ok(body)
    : {
        body: { error: "data connection source not found" },
        outcome: "not_found"
      };
}
