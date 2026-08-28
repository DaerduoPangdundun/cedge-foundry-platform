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
  DataConnectionSourceMirrorCheckpointsResponse,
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
  platformDatasetKernelActiveViewFromDataConnectionRows,
  platformDatasetKernelGovernedDatasetViewFromDataConnection,
  platformDatasetKernelLineageFromDataConnectionRows,
  platformDatasetKernelLineageFromRowEvents,
  platformDatasetKernelReadModel,
  platformDatasetKernelRowEventFromDataConnectionMirror,
  platformMirrorKernelGovernanceFromDataConnection
} from "#shared/platform-dataset-kernel";
import {
  platformStorageKernelReadSurfaceContract
} from "#shared/platform-storage-kernel";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type {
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
  DataConnectionSourceMirrorAlertScope,
  DataConnectionSourceMirrorCheckpointScope,
  DataConnectionSourceMirrorGovernanceScope,
  DataConnectionSourceMirrorHealthScope,
  DataConnectionSourceMirrorRunScope,
  DataConnectionSourceMirrorScope,
  DataConnectionService
} from "../data_connection/service_contract.js";
import { handleDataConnectionRoutes } from "./data_connection.js";
import { authService, dataConnectionService, mirroredDatasetRowEvent, projectResource, projectService, sourceMirrorRunRecord, withDataConnectionApi, type JsonObject } from "./data_connection.test_support.js";


describe("data connection routes", () => {
  it("persists and lists source access with the verified project actor scope", async () => {
    const listScopes: DataConnectionProjectScope[] = [];
    const recordScopes: Array<{ sourceId: string; scope?: DataConnectionProjectScope }> = [];
    const service = dataConnectionService();
    service.listSourceAccesses = async (_limit, scope = {}) => {
      listScopes.push(scope);
      return {
        ok: true,
        kind: "data_connection_source_accesses",
        generatedAt: "2026-07-12T09:00:00.000Z",
        accesses: [{
          projectId: "project-one",
          sourceId: "source-one",
          actor: "member_user",
          lastViewedAt: "2026-07-12T09:00:00.000Z"
        }]
      };
    };
    service.recordSourceAccess = async (sourceId, scope = {}) => {
      recordScopes.push({ sourceId, scope });
      return {
        ok: true,
        kind: "data_connection_source_access",
        generatedAt: "2026-07-12T09:01:00.000Z",
        access: {
          projectId: scope.projectId!,
          sourceId,
          actor: scope.actor!,
          lastViewedAt: "2026-07-12T09:01:00.000Z"
        }
      };
    };

    await withDataConnectionApi(async ({ request }) => {
      const listed = await request("/api/data-connection/source-accesses?projectId=project-one&limit=5");
      assert.equal(listed.status, 200);
      assert.equal((listed.body.accesses as unknown[]).length, 1);

      const recorded = await request(
        "/api/data-connection/sources/source-one/access?projectId=project-one",
        { method: "POST", body: {} }
      );
      assert.equal(recorded.status, 200);
      assert.equal((recorded.body.access as JsonObject).actor, "member_user");
      assert.equal(listScopes[0]?.projectId, "project-one");
      assert.equal(listScopes[0]?.actor, "member_user");
      assert.equal(recordScopes[0]?.sourceId, "source-one");
      assert.equal(recordScopes[0]?.scope?.projectId, "project-one");
      assert.equal(recordScopes[0]?.scope?.actor, "member_user");
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("returns 404 when checkpoint control targets a missing scoped checkpoint", async () => {
    const service = dataConnectionService();
    service.controlSourceMirrorCheckpoint = async () => null;
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/source-mirror-checkpoints/missing-checkpoint/control?projectId=project-one",
        {
          method: "POST",
          body: {
            action: "pause",
            reason: "Operator request."
          }
        }
      );
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "data connection source mirror checkpoint not found");
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("parses the complete sync run cursor and rejects partial cursors", async () => {
    const syncRunScopes: DataConnectionSyncRunListScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/runs?projectId=project-one&branchName=feature%2Forders&limit=2&sourceId=source-one&syncId=sync-one&cursorStartedAt=2026-07-10T04%3A00%3A00.000Z&cursorRunId=run-3"
      );
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.page, { limit: 30, nextCursor: null });
      assert.deepEqual(syncRunScopes[0]?.cursor, {
        startedAt: "2026-07-10T04:00:00.000Z",
        runId: "run-3"
      });
      assert.equal(syncRunScopes[0]?.projectId, "project-one");
      assert.equal(syncRunScopes[0]?.branchName, "feature/orders");
      assert.equal(syncRunScopes[0]?.sourceId, "source-one");
      assert.equal(syncRunScopes[0]?.syncId, "sync-one");
      assert.equal(syncRunScopes[0]?.actor, "member_user");

      const partialCursor = await request(
        "/api/data-connection/runs?projectId=project-one&cursorStartedAt=2026-07-10T04%3A00%3A00.000Z"
      );
      assert.equal(partialCursor.status, 400);
      assert.equal(partialCursor.body.error, "cursorStartedAt and cursorRunId must be provided together");
      assert.equal(syncRunScopes.length, 1);
    }, {
      dataConnection: dataConnectionService({ syncRunScopes }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("parses the complete sync schedule cursor and rejects partial cursors", async () => {
    const syncScheduleScopes: DataConnectionSyncScheduleListScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/sync-schedules?projectId=project-one&limit=2&cursorNextRunAt=2026-07-10T05%3A00%3A00.000Z&cursorScheduleId=schedule-3"
      );
      assert.equal(response.status, 200);
      assert.deepEqual(syncScheduleScopes[0]?.cursor, {
        nextRunAt: "2026-07-10T05:00:00.000Z",
        scheduleId: "schedule-3"
      });
      assert.equal(syncScheduleScopes[0]?.projectId, "project-one");
      assert.equal(syncScheduleScopes[0]?.actor, "member_user");

      const partialCursor = await request(
        "/api/data-connection/sync-schedules?projectId=project-one&cursorNextRunAt=2026-07-10T05%3A00%3A00.000Z"
      );
      assert.equal(partialCursor.status, 400);
      assert.equal(partialCursor.body.error, "cursorNextRunAt and cursorScheduleId must be provided together");
      assert.equal(syncScheduleScopes.length, 1);
    }, {
      dataConnection: dataConnectionService({ syncScheduleScopes }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("parses the complete operation cursor and rejects partial cursors", async () => {
    const operationScopes: DataConnectionOperationListScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/operations?projectId=project-one&limit=2&cursorFinishedAt=2026-07-10T06%3A00%3A00.000Z&cursorOperationId=operation-3"
      );
      assert.equal(response.status, 200);
      assert.deepEqual(operationScopes[0]?.cursor, {
        finishedAt: "2026-07-10T06:00:00.000Z",
        operationId: "operation-3"
      });
      assert.equal(operationScopes[0]?.projectId, "project-one");
      assert.equal(operationScopes[0]?.actor, "member_user");

      const partialCursor = await request(
        "/api/data-connection/operations?projectId=project-one&cursorFinishedAt=2026-07-10T06%3A00%3A00.000Z"
      );
      assert.equal(partialCursor.status, 400);
      assert.equal(partialCursor.body.error, "cursorFinishedAt and cursorOperationId must be provided together");
      assert.equal(operationScopes.length, 1);
    }, {
      dataConnection: dataConnectionService({ operationScopes }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("parses the complete sync snapshot cursor and rejects partial cursors", async () => {
    const syncSnapshotScopes: DataConnectionSyncSnapshotListScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/snapshots?projectId=project-one&branchName=main&limit=2&cursorSnapshotFinishedAt=2026-07-10T07%3A00%3A00.000Z&cursorSnapshotId=snapshot-3"
      );
      assert.equal(response.status, 200);
      assert.deepEqual(syncSnapshotScopes[0]?.cursor, {
        finishedAt: "2026-07-10T07:00:00.000Z",
        snapshotId: "snapshot-3"
      });
      assert.equal(syncSnapshotScopes[0]?.projectId, "project-one");
      assert.equal(syncSnapshotScopes[0]?.branchName, "main");
      assert.equal(syncSnapshotScopes[0]?.actor, "member_user");

      const partialCursor = await request(
        "/api/data-connection/snapshots?projectId=project-one&cursorSnapshotFinishedAt=2026-07-10T07%3A00%3A00.000Z"
      );
      assert.equal(partialCursor.status, 400);
      assert.equal(partialCursor.body.error, "cursorSnapshotFinishedAt and cursorSnapshotId must be provided together");
      assert.equal(syncSnapshotScopes.length, 1);
    }, {
      dataConnection: dataConnectionService({ syncSnapshotScopes }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("parses the complete source mirror run cursor and rejects partial cursors", async () => {
    const sourceMirrorRunScopes: DataConnectionSourceMirrorRunScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/source-mirror-runs?projectId=project-one&limit=2&cursorMirrorRunStartedAt=2026-07-10T08%3A00%3A00.000Z&cursorMirrorRunId=mirror-run-3"
      );
      assert.equal(response.status, 200);
      assert.deepEqual(sourceMirrorRunScopes[0]?.cursor, {
        startedAt: "2026-07-10T08:00:00.000Z",
        runId: "mirror-run-3"
      });
      assert.equal(sourceMirrorRunScopes[0]?.projectId, "project-one");
      assert.equal(sourceMirrorRunScopes[0]?.actor, "member_user");

      const partialCursor = await request(
        "/api/data-connection/source-mirror-runs?projectId=project-one&cursorMirrorRunStartedAt=2026-07-10T08%3A00%3A00.000Z"
      );
      assert.equal(partialCursor.status, 400);
      assert.equal(partialCursor.body.error, "cursorMirrorRunStartedAt and cursorMirrorRunId must be provided together");
      assert.equal(sourceMirrorRunScopes.length, 1);
    }, {
      dataConnection: dataConnectionService({ sourceMirrorRunScopes }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires bounded scope or explicit global source mirror summaries", async () => {
    const sourceMirrorHealthScopes: DataConnectionSourceMirrorHealthScope[] = [];
    const sourceMirrorGovernanceScopes: DataConnectionSourceMirrorGovernanceScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const unboundedHealth = await request("/api/data-connection/source-mirror-health?staleAfterSeconds=60");
      assert.equal(unboundedHealth.status, 400);
      assert.equal(unboundedHealth.body.error, "source mirror summary requires bounded scope or global=true");
      const unboundedGovernance = await request("/api/data-connection/source-mirror-governance?mode=incremental");
      assert.equal(unboundedGovernance.status, 400);
      assert.equal(unboundedGovernance.body.error, "source mirror summary requires bounded scope or global=true");
      const globalFalse = await request("/api/data-connection/source-mirror-health?global=false");
      assert.equal(globalFalse.status, 400);
      const resourceOnly = await request("/api/data-connection/source-mirror-health?resourceId=resource-one");
      assert.equal(resourceOnly.status, 400);
      const sourceInstanceOnly = await request("/api/data-connection/source-mirror-health?sourceInstanceId=instance-one");
      assert.equal(sourceInstanceOnly.status, 400);
      const objectTypeOnly = await request("/api/data-connection/source-mirror-governance?targetObjectTypeId=SupportRequest");
      assert.equal(objectTypeOnly.status, 400);
      const schemaOnly = await request("/api/data-connection/source-mirror-governance?schemaDigest=schema-one");
      assert.equal(schemaOnly.status, 400);
      assert.equal(sourceMirrorHealthScopes.length, 0);
      assert.equal(sourceMirrorGovernanceScopes.length, 0);

      const globalHealth = await request("/api/data-connection/source-mirror-health?global=true&staleAfterSeconds=60");
      assert.equal(globalHealth.status, 200);
      assert.equal(globalHealth.body.kind, "data_connection_source_mirror_health");
      assert.equal(sourceMirrorHealthScopes[0]?.global, true);
      assert.equal(sourceMirrorHealthScopes[0]?.staleAfterSeconds, 60);

      const globalGovernance = await request("/api/data-connection/source-mirror-governance?scope=global&staleAfterSeconds=60");
      assert.equal(globalGovernance.status, 200);
      assert.equal(globalGovernance.body.kind, "data_connection_source_mirror_governance");
      assert.equal(sourceMirrorGovernanceScopes[0]?.global, true);
      assert.equal(sourceMirrorGovernanceScopes[0]?.staleAfterSeconds, 60);

      const projectResourceHealth = await request("/api/data-connection/source-mirror-health?projectId=project-one&resourceId=resource-one");
      assert.equal(projectResourceHealth.status, 200);
      assert.equal(sourceMirrorHealthScopes[1]?.projectId, "project-one");
      assert.equal(sourceMirrorHealthScopes[1]?.resourceId, "resource-one");
      assert.equal(sourceMirrorHealthScopes[1]?.actor, "member_user");
      assert.equal(sourceMirrorHealthScopes[1]?.staleAfterSeconds, 24 * 60 * 60);

      const datasetSchemaGovernance = await request("/api/data-connection/source-mirror-governance?targetDatasetId=dataset-one&schemaDigest=schema-one");
      assert.equal(datasetSchemaGovernance.status, 200);
      assert.equal(sourceMirrorGovernanceScopes[1]?.actor, "member_user");
      assert.equal(sourceMirrorGovernanceScopes[1]?.targetDatasetId, "dataset-one");
      assert.equal(sourceMirrorGovernanceScopes[1]?.schemaDigest, "schema-one");
      assert.equal(sourceMirrorGovernanceScopes[1]?.staleAfterSeconds, 24 * 60 * 60);
    }, {
      dataConnection: dataConnectionService({ sourceMirrorHealthScopes, sourceMirrorGovernanceScopes }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user", {
        listedResources: [projectResource("project-one", {
          resourceId: "resource-one",
          resourceType: "data-connection-source"
        })]
      })
    });
  });

  it("requires project/source scope and project write access for source mirror alert subscriptions and reconciliation", async () => {
    const sourceMirrorAlertScopes: DataConnectionSourceMirrorAlertScope[] = [];
    const sourceMirrorAlertSubscriptions: Array<{
      request: Parameters<NonNullable<DataConnectionService["upsertSourceMirrorAlertSubscription"]>>[0];
      scope: DataConnectionSourceMirrorAlertScope;
    }> = [];
    const sourceMirrorAlertReconciliations: DataConnectionSourceMirrorAlertScope[] = [];
    const service = dataConnectionService({
      sourceMirrorAlertScopes,
      sourceMirrorAlertSubscriptions,
      sourceMirrorAlertReconciliations
    });
    await withDataConnectionApi(async ({ request }) => {
      const missingProject = await request("/api/data-connection/source-mirror-alerts?sourceId=source-one");
      assert.equal(missingProject.status, 400);
      assert.equal(missingProject.body.error, "data connection read access requires projectId");
      const missingSource = await request("/api/data-connection/source-mirror-alerts?projectId=project-one");
      assert.equal(missingSource.status, 400);
      assert.equal(missingSource.body.error, "source mirror alerts require sourceId");

      const alerts = await request(
        "/api/data-connection/source-mirror-alerts?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&sourceId=source-one"
      );
      assert.equal(alerts.status, 200);
      assert.equal(alerts.body.kind, "data_connection_source_mirror_alerts");
      assert.deepEqual(sourceMirrorAlertScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        sourceId: "source-one",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read"
      });

      const subscription = await request(
        "/api/data-connection/source-mirror-alert-subscription?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&sourceId=source-one",
        {
          method: "PUT",
          body: {
            sourceId: "source-one",
            enabled: true,
            minimumSeverity: "critical",
            notifyOn: ["opened", "resolved"]
          }
        }
      );
      assert.equal(subscription.status, 200);
      assert.equal(subscription.body.kind, "data_connection_source_mirror_alert_subscription");
      assert.equal(sourceMirrorAlertSubscriptions[0]?.scope.actor, "member_user");
      assert.equal(sourceMirrorAlertSubscriptions[0]?.scope.sourceAccessMode, "operate");
      assert.equal(sourceMirrorAlertSubscriptions[0]?.request.minimumSeverity, "critical");

      const reconciled = await request(
        "/api/data-connection/source-mirror-alerts/reconcile?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&sourceId=source-one",
        { method: "POST" }
      );
      assert.equal(reconciled.status, 200);
      assert.equal(reconciled.body.kind, "data_connection_source_mirror_alert_reconcile");
      assert.equal(sourceMirrorAlertReconciliations[0]?.actor, "member_user");
      assert.equal(sourceMirrorAlertReconciliations[0]?.sourceAccessMode, "operate");
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user", {
        listedResources: [projectResource("project-one", {
          resourceId: "resource-one",
          resourceType: "data-connection-source"
        })]
      })
    });

    await withDataConnectionApi(async ({ request }) => {
      const blockedSubscription = await request(
        "/api/data-connection/source-mirror-alert-subscription?projectId=project-one&sourceId=source-one",
        { method: "PUT", body: { sourceId: "source-one", enabled: true } }
      );
      assert.equal(blockedSubscription.status, 403);
      assert.equal(blockedSubscription.body.error, "data connection project write access is forbidden");
      const blockedReconcile = await request(
        "/api/data-connection/source-mirror-alerts/reconcile?projectId=project-one&sourceId=source-one",
        { method: "POST" }
      );
      assert.equal(blockedReconcile.status, 403);
      assert.equal(blockedReconcile.body.error, "data connection project write access is forbidden");
    }, {
      dataConnection: service,
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("enforces project membership before scoped Data Connection reads and writes", async () => {
    const readScopes: DataConnectionProjectScope[] = [];
    const proposalScopes: DataConnectionProjectScope[] = [];
    const credentialScopes: DataConnectionProjectScope[] = [];
    const viewerService = dataConnectionService({ registryScopes: readScopes, proposalScopes, credentialScopes });
    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection?projectId=project-one");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "data_connection_registry");
      const proposals = await request("/api/data-connection/writeback/proposals?projectId=project-one&limit=3");
      assert.equal(proposals.status, 200);
      assert.equal(proposals.body.kind, "data_connection_writeback_proposals");
      assert.equal((proposals.body.proposals as unknown[]).length, 1);
      assert.equal((proposals.body.auditTrail as unknown[]).length, 1);
      const credentials = await request("/api/data-connection/source-credentials?projectId=project-one");
      assert.equal(credentials.status, 200);
      assert.equal(credentials.body.kind, "data_connection_source_credentials");
      assert.equal((credentials.body.credentials as unknown[]).length, 1);
      assert.deepEqual(readScopes, [{
        projectId: "project-one",
        actor: "viewer_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read"
      }]);
      assert.deepEqual(proposalScopes, [{
        projectId: "project-one",
        actor: "viewer_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read"
      }]);
      assert.deepEqual(credentialScopes, [{
        projectId: "project-one",
        actor: "viewer_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read"
      }]);

      const planResponse = await request("/api/data-connection/syncs/plan?projectId=project-one", {
        method: "POST",
        body: {
          syncIds: ["sync-windchill-parts-bom"]
        }
      });
      assert.equal(planResponse.status, 200);
      assert.equal(planResponse.body.operation, "planSync");

      const blockedWrite = await request("/api/data-connection/syncs/run?projectId=project-one", {
        method: "POST",
        body: {
          requestedBy: "body-spoof"
        }
      });
      assert.equal(blockedWrite.status, 403);
      assert.equal(blockedWrite.body.error, "data connection project write access is forbidden");

      const blockedSchedule = await request("/api/data-connection/sync-schedules?projectId=project-one", {
        method: "POST",
        body: {
          syncId: "sync-one",
          intervalMs: 60_000,
          requestedBy: "body-spoof"
        }
      });
        assert.equal(blockedSchedule.status, 403);
        assert.equal(blockedSchedule.body.error, "data connection project write access is forbidden");

        const blockedScheduleDelete = await request("/api/data-connection/sync-schedules/schedule-one?projectId=project-one", {
          method: "DELETE"
        });
        assert.equal(blockedScheduleDelete.status, 403);
        assert.equal(blockedScheduleDelete.body.error, "data connection project write access is forbidden");

      const blockedCredential = await request("/api/data-connection/source-credentials/rotate?projectId=project-one", {
        method: "POST",
        body: {
          sourceId: "source-codebeamer-rest",
          value: "secret"
        }
      });
      assert.equal(blockedCredential.status, 403);
      assert.equal(blockedCredential.body.error, "data connection project write access is forbidden");

      const blockedWriteback = await request("/api/data-connection/writeback?projectId=project-one", {
        method: "POST",
        body: {
          sourceTypeId: "codebeamer-rest",
          objectRef: "tracker:4322",
          action: "update",
          records: [{ recordId: "1518", fields: { status: "Done" } }]
        }
      });
      assert.equal(blockedWriteback.status, 403);
      assert.equal(blockedWriteback.body.error, "data connection project write access is forbidden");

      const blockedApproval = await request("/api/data-connection/writeback/proposals/dcwb-operation-writeback/approve?projectId=project-one", {
        method: "POST",
        body: {
          actor: "body-spoof",
          reason: "reviewed"
        }
      });
      assert.equal(blockedApproval.status, 403);
      assert.equal(blockedApproval.body.error, "data connection project write access is forbidden");

      const blockedMirrorRun = await request("/api/data-connection/source-mirror-runs?projectId=project-one", {
        method: "POST",
        body: sourceMirrorRunRecord({ projectId: "project-one" })
      });
      assert.equal(blockedMirrorRun.status, 403);
      assert.equal(blockedMirrorRun.body.error, "data connection project write access is forbidden");
    }, {
      dataConnection: viewerService,
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });

    const runRequests: DataConnectionSyncRunRequest[] = [];
    const planRequests: DataConnectionSyncRunRequest[] = [];
    const writeBackRequests: DataConnectionWriteBackRequest[] = [];
    const credentialRequests: DataConnectionSourceCredentialRotateRequest[] = [];
    const scheduleRequests: DataConnectionSyncScheduleUpsertRequest[] = [];
    const scheduleDeletes: Array<{ scheduleId: string; scope?: DataConnectionProjectScope }> = [];
    const scheduleDrains: Array<{
      request: DataConnectionSyncScheduleDrainRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const proposalDecisions: Array<{
      proposalId: string;
      decision: "approved" | "rejected";
      request: DataConnectionWriteBackProposalDecisionRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const proposalExecutions: Array<{
      proposalId: string;
      request: DataConnectionWriteBackProposalExecutionRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const proposalReconciliations: Array<{
      proposalId: string;
      request: DataConnectionWriteBackProposalReconcileRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const proposalDrains: Array<{
      request: DataConnectionWriteBackProposalDrainRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const mirrorSchemaSnapshotScopes: DataConnectionMirrorSchemaSnapshotScope[] = [];
    const mirrorSchemaReviewScopes: DataConnectionMirrorSchemaReviewScope[] = [];
    const mirrorSchemaReviewDecisions: Array<{
      reviewId: string;
      request: DataConnectionMirrorSchemaReviewDecisionRequest;
      scope?: DataConnectionMirrorSchemaReviewScope;
    }> = [];
    const mirrorRunRequests: Array<{
      request: DataConnectionSourceMirrorRunRecord;
      scope?: DataConnectionProjectScope;
    }> = [];
    const sourceMirrorScopes: DataConnectionSourceMirrorScope[] = [];
    const sourceMirrorHealthScopes: DataConnectionSourceMirrorHealthScope[] = [];
    const sourceMirrorGovernanceScopes: DataConnectionSourceMirrorGovernanceScope[] = [];
    const sourceMirrorRunScopes: DataConnectionSourceMirrorRunScope[] = [];
    const sourceMirrorCheckpointScopes: DataConnectionSourceMirrorCheckpointScope[] = [];
    const sourceMirrorCheckpointDrains: Array<{
      request: DataConnectionSourceMirrorCheckpointDrainRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const sourceMirrorCheckpointControls: Array<{
      checkpointId: string;
      request: DataConnectionSourceMirrorCheckpointControlRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const mirroredRowScopes: DataConnectionMirroredDatasetRowScope[] = [];
    const governedDatasetQueryScopes: DataConnectionGovernedDatasetQueryScope[] = [];
    const mirroredRowEventScopes: DataConnectionMirroredDatasetRowEventScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const plan = await request("/api/data-connection/syncs/plan?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-two",
          syncIds: ["sync-one"],
          objectRefs: ["tracker:4322"],
          requestedBy: "body-spoof"
        }
      });
      assert.equal(plan.status, 200);
      assert.equal(plan.body.operation, "planSync");
      assert.equal(planRequests[0]?.projectId, "project-one");
      assert.deepEqual(planRequests[0]?.objectRefs, ["tracker:4322"]);
      assert.equal(planRequests[0]?.requestedBy, "member_user");

      const response = await request("/api/data-connection/syncs/run?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-two",
          syncIds: ["sync-one"],
          branchName: "feature/orders",
          objectRefs: ["tracker:4322"],
          requestedBy: "body-spoof"
        }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "data_connection_sync_run");
      assert.equal(runRequests[0]?.projectId, "project-one");
      assert.equal(runRequests[0]?.branchName, "feature/orders");
      assert.deepEqual(runRequests[0]?.objectRefs, ["tracker:4322"]);
      assert.equal(runRequests[0]?.requestedBy, "member_user");

      const writeback = await request("/api/data-connection/writeback?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-two",
          sourceTypeId: "codebeamer-rest",
          objectRef: "tracker:4322",
          action: "update",
          records: [{ recordId: "1518", fields: { status: "Done" } }],
          requestedBy: "body-spoof"
        }
      });
      assert.equal(writeback.status, 200);
      assert.equal(writeback.body.kind, "data_connection_writeback");
      assert.equal(writeBackRequests[0]?.projectId, "project-one");
      assert.equal(writeBackRequests[0]?.organizationId, "platform");
      assert.equal(writeBackRequests[0]?.spaceId, "platform-default");
      assert.equal(writeBackRequests[0]?.requestedBy, "member_user");
      assert.deepEqual(writeBackRequests[0]?.records, [{ recordId: "1518", fields: { status: "Done" } }]);

      const credential = await request("/api/data-connection/source-credentials/rotate?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-two",
          sourceId: "source-codebeamer-rest",
          value: "secret",
          requestedBy: "body-spoof"
        }
      });
      assert.equal(credential.status, 200);
      assert.equal(credential.body.kind, "data_connection_source_credential_rotate");
      assert.deepEqual(credentialRequests[0], {
        sourceId: "source-codebeamer-rest",
        value: "secret",
        requestedBy: "member_user",
        projectId: "project-one",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "operate"
      } as unknown as DataConnectionSourceCredentialRotateRequest);

      const schedule = await request("/api/data-connection/sync-schedules?projectId=project-one", {
        method: "POST",
        body: {
          projectId: "project-two",
          resourceId: "body-resource",
          syncId: "sync-one",
          intervalMs: 60_000,
          requestedBy: "body-spoof"
        }
      });
      assert.equal(schedule.status, 200);
      assert.equal(schedule.body.kind, "data_connection_sync_schedule");
        assert.deepEqual(scheduleRequests[0], {
        syncId: "sync-one",
        intervalMs: 60_000,
        requestedBy: "member_user",
        projectId: "project-one",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "operate"
        } as unknown as DataConnectionSyncScheduleUpsertRequest);

        const deletedSchedule = await request("/api/data-connection/sync-schedules/schedule-one?projectId=project-one", {
          method: "DELETE"
        });
        assert.equal(deletedSchedule.status, 200);
        assert.equal(deletedSchedule.body.kind, "data_connection_sync_schedule_deleted");
        assert.deepEqual(scheduleDeletes[0], {
          scheduleId: "schedule-one",
          scope: {
            organizationId: "platform",
            spaceId: "platform-default",
            projectId: "project-one",
            actor: "member_user",
            sourceAccessMode: "operate"
          }
        });

      const scheduleDrain = await request("/api/data-connection/sync-schedules/drain?projectId=project-one", {
        method: "POST",
          body: {
            requestedBy: "body-spoof",
            limit: 2,
            scheduleIds: ["schedule-windchill"]
        }
      });
      assert.equal(scheduleDrain.status, 200);
      assert.equal(scheduleDrain.body.kind, "data_connection_sync_schedule_drain");
      assert.deepEqual(scheduleDrains[0]?.request, {
          requestedBy: "member_user",
          limit: 2,
          scheduleIds: ["schedule-windchill"]
      });
      assert.equal(scheduleDrains[0]?.scope?.projectId, "project-one");

      const approved = await request("/api/data-connection/writeback/proposals/dcwb-operation-writeback/approve?projectId=project-one", {
        method: "POST",
        body: {
          actor: "body-spoof",
          reason: "reviewed",
          changeTicket: "CHG-1001"
        }
      });
      assert.equal(approved.status, 200);
      assert.equal(approved.body.kind, "data_connection_writeback_proposal");
      assert.equal((approved.body.proposal as JsonObject).status, "approved");
      assert.equal((approved.body.proposal as JsonObject).approvedBy, "member_user");
      assert.equal(proposalDecisions[0]?.proposalId, "dcwb-operation-writeback");
      assert.equal(proposalDecisions[0]?.decision, "approved");
      assert.deepEqual(proposalDecisions[0]?.request, {
        actor: "member_user",
        reason: "reviewed",
        changeTicket: "CHG-1001"
      });
      assert.equal(proposalDecisions[0]?.scope?.projectId, "project-one");

      const executed = await request("/api/data-connection/writeback/proposals/dcwb-operation-writeback/execute?projectId=project-one", {
        method: "POST",
        body: {
          actor: "body-spoof",
          reason: "execute approved proposal"
        }
      });
      assert.equal(executed.status, 200);
      assert.equal(executed.body.kind, "data_connection_writeback_proposal_execution");
      assert.equal((executed.body.proposal as JsonObject).status, "execution_recorded");
      assert.equal((executed.body.proposal as JsonObject).executedBy, "member_user");
      assert.deepEqual(proposalExecutions[0]?.request, {
        actor: "member_user",
        reason: "execute approved proposal"
      });
      assert.equal(proposalExecutions[0]?.scope?.projectId, "project-one");

      const reconciled = await request("/api/data-connection/writeback/proposals/dcwb-operation-writeback/reconcile?projectId=project-one", {
        method: "POST",
        body: {
          actor: "body-spoof",
          reason: "accept latest Codebeamer revision"
        }
      });
      assert.equal(reconciled.status, 200);
      assert.equal(reconciled.body.kind, "data_connection_writeback_proposal");
      assert.equal((reconciled.body.proposal as JsonObject).status, "approved");
      assert.equal((reconciled.body.proposal as JsonObject).reconciledBy, "member_user");
      assert.deepEqual(proposalReconciliations[0]?.request, {
        actor: "member_user",
        reason: "accept latest Codebeamer revision"
      });
      assert.equal(proposalReconciliations[0]?.scope?.projectId, "project-one");

      const drained = await request("/api/data-connection/writeback/proposals/drain?projectId=project-one", {
        method: "POST",
        body: {
          actor: "body-spoof",
          reason: "scheduled drain",
          limit: 2
        }
      });
      assert.equal(drained.status, 200);
      assert.equal(drained.body.kind, "data_connection_writeback_proposal_drain");
      assert.deepEqual(proposalDrains[0]?.request, {
        actor: "member_user",
        reason: "scheduled drain",
        limit: 2
      });
      assert.equal(proposalDrains[0]?.scope?.projectId, "project-one");

      const mirrorRun = await request("/api/data-connection/source-mirror-runs?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source", {
        method: "POST",
        body: sourceMirrorRunRecord({
          projectId: "project-two",
          resourceId: "body-resource",
          resourceType: "body-type"
        })
      });
      assert.equal(mirrorRun.status, 200);
      assert.equal(mirrorRun.body.kind, "data_connection_source_mirror_run");
      assert.equal((mirrorRun.body.mirror as JsonObject).projectId, "project-one");
      assert.equal((mirrorRun.body.mirror as JsonObject).resourceId, "resource-one");
      assert.equal(mirrorRunRequests[0]?.request.projectId, "project-one");
      assert.equal(mirrorRunRequests[0]?.request.resourceId, "resource-one");
      assert.equal(mirrorRunRequests[0]?.scope?.projectId, "project-one");

      const sourceMirrors = await request("/api/data-connection/source-mirrors?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&status=healthy&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&cursorUpdatedAt=2026-06-20T00%3A01%3A00.000Z&cursorMirrorId=mirror-cursor");
      assert.equal(sourceMirrors.status, 200);
      assert.equal(sourceMirrors.body.kind, "data_connection_source_mirrors");
      assert.deepEqual((sourceMirrors.body.page as JsonObject).nextCursor, {
        updatedAt: "2026-06-20T00:04:00.000Z",
        mirrorId: "source-mirror-demo"
      });
      assert.deepEqual(sourceMirrorScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        mirrorId: "mirror-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        status: "healthy",
        mode: "incremental",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one",
        cursor: {
          updatedAt: "2026-06-20T00:01:00.000Z",
          mirrorId: "mirror-cursor"
        }
      });

      const sourceMirrorRuns = await request("/api/data-connection/source-mirror-runs?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&runId=run-one&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&status=completed&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one");
      assert.equal(sourceMirrorRuns.status, 200);
      assert.equal(sourceMirrorRuns.body.kind, "data_connection_source_mirror_runs");
      assert.deepEqual(sourceMirrorRunScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        runId: "run-one",
        mirrorId: "mirror-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        status: "completed",
        mode: "incremental",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one"
      });

      const sourceMirrorHealth = await request("/api/data-connection/source-mirror-health?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&staleAfterSeconds=3600");
      assert.equal(sourceMirrorHealth.status, 200);
      assert.equal(sourceMirrorHealth.body.kind, "data_connection_source_mirror_health");
      assert.deepEqual(sourceMirrorHealthScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        mirrorId: "mirror-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        mode: "incremental",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one",
        staleAfterSeconds: 3600
      });

      const sourceMirrorGovernance = await request("/api/data-connection/source-mirror-governance?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&staleAfterSeconds=3600");
      assert.equal(sourceMirrorGovernance.status, 200);
      assert.equal(sourceMirrorGovernance.body.kind, "data_connection_source_mirror_governance");
      assert.equal((sourceMirrorGovernance.body.kernel as JsonObject).contractVersion, "2026-06-22");
      assert.equal(((sourceMirrorGovernance.body.kernel as JsonObject).mirror as JsonObject).kernelVersion, "2026-06-22");
      assert.deepEqual(sourceMirrorGovernanceScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        mirrorId: "mirror-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        mode: "incremental",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one",
        staleAfterSeconds: 3600
      });

      const sourceMirrorCheckpoints = await request("/api/data-connection/source-mirror-checkpoints?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&checkpointId=checkpoint-one&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&status=replay_required&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&cursorDueAt=2026-06-20T00%3A05%3A00.000Z&cursorCheckpointId=checkpoint-cursor");
      assert.equal(sourceMirrorCheckpoints.status, 200);
      assert.equal(sourceMirrorCheckpoints.body.kind, "data_connection_source_mirror_checkpoints");
      assert.deepEqual((sourceMirrorCheckpoints.body.page as JsonObject).nextCursor, {
        dueAt: "2026-06-20T00:05:00.000Z",
        checkpointId: "source-mirror-checkpoint:source-mirror-demo"
      });
      assert.deepEqual(sourceMirrorCheckpointScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        checkpointId: "checkpoint-one",
        mirrorId: "mirror-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        status: "replay_required",
        mode: "incremental",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one",
        cursor: {
          dueAt: "2026-06-20T00:05:00.000Z",
          checkpointId: "checkpoint-cursor"
        }
      });

      const sourceMirrorCheckpointDrain = await request("/api/data-connection/source-mirror-checkpoints/drain?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source", {
        method: "POST",
        body: {
          requestedBy: "body-spoof",
          limit: 2,
          now: "2026-06-21T00:00:00.000Z",
          dryRun: false
        }
      });
      assert.equal(sourceMirrorCheckpointDrain.status, 200);
      assert.equal(sourceMirrorCheckpointDrain.body.kind, "data_connection_source_mirror_checkpoint_drain");
      assert.deepEqual(sourceMirrorCheckpointDrains[0], {
        request: {
          requestedBy: "member_user",
          limit: 2,
          now: "2026-06-21T00:00:00.000Z",
          dryRun: false
        },
        scope: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "data-connection-source",
          actor: "member_user",
          organizationId: "platform",
          spaceId: "platform-default",
          sourceAccessMode: "operate"
        }
      });

      const sourceMirrorCheckpointControl = await request(
        "/api/data-connection/source-mirror-checkpoints/checkpoint-one/control?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source",
        {
          method: "POST",
          body: {
            action: "cancel",
            reason: "Maintenance window.",
            requestedBy: "body-spoof"
          }
        }
      );
      assert.equal(sourceMirrorCheckpointControl.status, 200);
      assert.equal(sourceMirrorCheckpointControl.body.kind, "data_connection_source_mirror_checkpoint_control");
      assert.deepEqual(sourceMirrorCheckpointControls[0], {
        checkpointId: "checkpoint-one",
        request: {
          action: "cancel",
          reason: "Maintenance window.",
          requestedBy: "member_user"
        },
        scope: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "data-connection-source",
          actor: "member_user",
          organizationId: "platform",
          spaceId: "platform-default",
          sourceAccessMode: "operate"
        }
      });

      const mirrorSchemaSnapshots = await request("/api/data-connection/mirror-schema-snapshots?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&snapshotId=snapshot-one&runId=run-one&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&fieldFingerprint=fingerprint-one&changeStatus=changed&cursorRecordedAt=2026-06-20T00%3A06%3A00.000Z&cursorSnapshotId=snapshot-cursor");
      assert.equal(mirrorSchemaSnapshots.status, 200);
      assert.equal(mirrorSchemaSnapshots.body.kind, "data_connection_mirror_schema_snapshots");
      assert.deepEqual((mirrorSchemaSnapshots.body.page as JsonObject).nextCursor, {
        recordedAt: "2026-06-20T00:06:00.000Z",
        snapshotId: "snapshot-one"
      });
      assert.deepEqual(mirrorSchemaSnapshotScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        snapshotId: "snapshot-one",
        runId: "run-one",
        mirrorId: "mirror-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        mode: "incremental",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one",
        fieldFingerprint: "fingerprint-one",
        changeStatus: "changed",
        cursor: {
          recordedAt: "2026-06-20T00:06:00.000Z",
          snapshotId: "snapshot-cursor"
        }
      });

      const badSourceMirrorStatus = await request("/api/data-connection/source-mirrors?projectId=project-one&status=completed");
      assert.equal(badSourceMirrorStatus.status, 400);
      const badSourceMirrorCursor = await request("/api/data-connection/source-mirrors?projectId=project-one&cursorMirrorId=mirror-one");
      assert.equal(badSourceMirrorCursor.status, 400);
      const badSourceMirrorRunMode = await request("/api/data-connection/source-mirror-runs?projectId=project-one&mode=batch");
      assert.equal(badSourceMirrorRunMode.status, 400);
      const badSourceMirrorCheckpointStatus = await request("/api/data-connection/source-mirror-checkpoints?projectId=project-one&status=failed");
      assert.equal(badSourceMirrorCheckpointStatus.status, 400);
      const badMirrorSchemaSnapshotChangeStatus = await request("/api/data-connection/mirror-schema-snapshots?projectId=project-one&changeStatus=waiting");
      assert.equal(badMirrorSchemaSnapshotChangeStatus.status, 400);
      const badSourceMirrorCheckpointCursor = await request("/api/data-connection/source-mirror-checkpoints?projectId=project-one&cursorDueAt=2026-06-20T00%3A05%3A00.000Z");
      assert.equal(badSourceMirrorCheckpointCursor.status, 400);
      const badMirrorSchemaSnapshotCursor = await request("/api/data-connection/mirror-schema-snapshots?projectId=project-one&cursorSnapshotId=snapshot-one");
      assert.equal(badMirrorSchemaSnapshotCursor.status, 400);

      const mirrorReviews = await request("/api/data-connection/mirror-schema-reviews?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&status=pending&changeStatus=changed&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&datasetKernelRepairReviewId=dataset-kernel-review-one&schemaDigest=schema-one&fieldFingerprint=fingerprint-one&cursorReviewRequestedAt=2026-07-10T00%3A00%3A00.000Z&cursorReviewId=review-one");
      assert.equal(mirrorReviews.status, 200);
      assert.equal(mirrorReviews.body.kind, "data_connection_mirror_schema_reviews");
      assert.deepEqual(mirrorSchemaReviewScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        status: "pending",
        changeStatus: "changed",
        mirrorId: "mirror-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        datasetKernelRepairReviewId: "dataset-kernel-review-one",
        schemaDigest: "schema-one",
        fieldFingerprint: "fingerprint-one",
        cursor: {
          requestedAt: "2026-07-10T00:00:00.000Z",
          reviewId: "review-one"
        }
      });

      const badMirrorReviewStatus = await request("/api/data-connection/mirror-schema-reviews?projectId=project-one&status=waiting");
      assert.equal(badMirrorReviewStatus.status, 400);
      const badMirrorReviewCursor = await request("/api/data-connection/mirror-schema-reviews?projectId=project-one&cursorReviewId=review-one");
      assert.equal(badMirrorReviewCursor.status, 400);

      const decidedMirrorReview = await request("/api/data-connection/mirror-schema-reviews/mirror-schema-review-one/decision?projectId=project-one", {
        method: "POST",
        body: {
          decision: "approved",
          decidedBy: "body-spoof",
          reason: "source rollout accepted"
        }
      });
      assert.equal(decidedMirrorReview.status, 200);
      assert.equal(decidedMirrorReview.body.kind, "data_connection_mirror_schema_review");
      assert.deepEqual(mirrorSchemaReviewDecisions[0], {
        reviewId: "mirror-schema-review-one",
        request: {
          decision: "approved",
          decidedBy: "member_user",
          reason: "source rollout accepted"
        },
        scope: {
          projectId: "project-one",
          actor: "member_user",
          organizationId: "platform",
          spaceId: "platform-default",
          sourceAccessMode: "operate"
        }
      });

      const mirroredRowList = await request("/api/data-connection/mirrored-dataset/rows?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&mirrorId=mirror-one&rowId=row-one&sourceId=source-one&sourceInstanceId=instance-one&sourcePrimaryKey=pk-one&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&active=true&cursorUpdatedAt=2026-06-21T00%3A00%3A00.000Z&cursorRowId=row-cursor");
      assert.equal(mirroredRowList.status, 200);
      assert.equal(mirroredRowList.body.kind, "data_connection_mirrored_dataset_rows");
      assert.deepEqual((mirroredRowList.body.page as JsonObject).nextCursor, {
        updatedAt: "2026-06-21T00:00:00.000Z",
        rowId: "support-request:SR-100"
      });
      assert.deepEqual(mirroredRowScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        mirrorId: "mirror-one",
        rowId: "row-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        sourcePrimaryKey: "pk-one",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one",
        active: true,
        cursor: {
          updatedAt: "2026-06-21T00:00:00.000Z",
          rowId: "row-cursor"
        }
      });

      const governedDatasetQuery = await request("/api/data-connection/mirrored-dataset/query?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&mirrorId=mirror-one&rowId=row-one&sourceId=source-one&sourceInstanceId=instance-one&sourcePrimaryKey=pk-one&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&staleAfterSeconds=3600&cursorUpdatedAt=2026-06-21T00%3A00%3A00.000Z&cursorRowId=row-cursor");
      assert.equal(governedDatasetQuery.status, 200);
      assert.equal(governedDatasetQuery.body.kind, "data_connection_governed_dataset_query");
      assert.equal((governedDatasetQuery.body.summary as JsonObject).pendingSchemaReviews, 1);
      assert.deepEqual(
        (((governedDatasetQuery.body.kernel as JsonObject).lineage as JsonObject).downstream as JsonObject[])
          .map((ref) => ref.datasetId),
        ["dataset:postgres-demo"]
      );
      assert.deepEqual((governedDatasetQuery.body.page as JsonObject).nextCursor, {
        updatedAt: "2026-06-21T00:00:00.000Z",
        rowId: "row-one"
      });
      assert.deepEqual(governedDatasetQueryScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        mirrorId: "mirror-one",
        rowId: "row-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        sourcePrimaryKey: "pk-one",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one",
        active: true,
        staleAfterSeconds: 3600,
        cursor: {
          updatedAt: "2026-06-21T00:00:00.000Z",
          rowId: "row-cursor"
        }
      });

      const mirroredRowEvents = await request("/api/data-connection/mirrored-dataset/row-events?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source&mirrorId=mirror-one&rowId=row-one&sourceId=source-one&sourceInstanceId=instance-one&sourcePrimaryKey=pk-one&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&active=false&runId=run-one&operation=delete");
      assert.equal(mirroredRowEvents.status, 200);
      assert.equal(mirroredRowEvents.body.kind, "data_connection_mirrored_dataset_row_events");
      assert.deepEqual(mirroredRowEventScopes[0], {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "data-connection-source",
        actor: "member_user",
        organizationId: "platform",
        spaceId: "platform-default",
        sourceAccessMode: "read",
        mirrorId: "mirror-one",
        rowId: "row-one",
        sourceId: "source-one",
        sourceInstanceId: "instance-one",
        sourcePrimaryKey: "pk-one",
        targetDatasetId: "dataset-one",
        targetObjectTypeId: "SupportRequest",
        schemaDigest: "schema-one",
        active: false,
        runId: "run-one",
        operation: "delete"
      });

      const badMirroredRowsActive = await request("/api/data-connection/mirrored-dataset/rows?projectId=project-one&active=maybe");
      assert.equal(badMirroredRowsActive.status, 400);
      const badMirroredRowsCursor = await request("/api/data-connection/mirrored-dataset/rows?projectId=project-one&cursorRowId=row-one");
      assert.equal(badMirroredRowsCursor.status, 400);
      const badGovernedDatasetCursor = await request("/api/data-connection/mirrored-dataset/query?projectId=project-one&cursorUpdatedAt=2026-06-21T00%3A00%3A00.000Z");
      assert.equal(badGovernedDatasetCursor.status, 400);
      const badMirroredRowEventOperation = await request("/api/data-connection/mirrored-dataset/row-events?projectId=project-one&operation=patch");
      assert.equal(badMirroredRowEventOperation.status, 400);

      const mirroredRows = await request("/api/data-connection/mirrored-dataset/rows?projectId=project-one&resourceId=resource-one&resourceType=data-connection-source", {
        method: "POST",
        body: {
          events: [mirroredDatasetRowEvent({
            projectId: "project-two",
            resourceId: "body-resource",
            resourceType: "body-type"
          })]
        }
      });
      assert.equal(mirroredRows.status, 404);
    }, {
      dataConnection: dataConnectionService({ runRequests, planRequests, writeBackRequests, credentialRequests, scheduleRequests, scheduleDeletes, scheduleDrains, proposalDecisions, proposalExecutions, proposalReconciliations, proposalDrains, mirrorRunRequests, sourceMirrorScopes, sourceMirrorHealthScopes, sourceMirrorGovernanceScopes, sourceMirrorRunScopes, sourceMirrorCheckpointScopes, sourceMirrorCheckpointDrains, sourceMirrorCheckpointControls, mirrorSchemaSnapshotScopes, mirroredRowScopes, governedDatasetQueryScopes, mirroredRowEventScopes, mirrorSchemaReviewScopes, mirrorSchemaReviewDecisions }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user", {
        listedResources: [projectResource("project-one", {
          resourceId: "resource-one",
          resourceType: "data-connection-source",
          name: "PostgreSQL source",
          kind: "folder"
        })]
      })
    });
  });

  it("rejects scoped Data Connection access for non-members", async () => {
    const readScopes: DataConnectionProjectScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "data connection project access is forbidden");
      assert.deepEqual(readScopes, []);
    }, {
      dataConnection: dataConnectionService({ registryScopes: readScopes }),
      auth: authService("outsider_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("requires project scope for Data Connection reads and writes when auth is configured", async () => {
    await withDataConnectionApi(async ({ request }) => {
      const readResponse = await request("/api/data-connection");
      assert.equal(readResponse.status, 400);
      assert.equal(readResponse.body.error, "data connection read access requires projectId");

      const response = await request("/api/data-connection/syncs/run", {
        method: "POST",
        body: {}
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "data connection write access requires projectId");

      const control = await request(
        "/api/data-connection/source-mirror-checkpoints/checkpoint-one/control",
        {
          method: "POST",
          body: { action: "cancel" }
        }
      );
      assert.equal(control.status, 400);
      assert.equal(control.body.error, "data connection write access requires projectId");
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("routes connector source discovery through project-scoped read access", async () => {
    const discoverRequests: Array<Parameters<NonNullable<DataConnectionService["discoverSources"]>>[0]> = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection/discover?projectId=project-one&sourceTypeId=rest-api&q=training&limit=3");

      assert.equal(response.status, 200);
      assert.equal(response.body.operation, "discoverSources");
      assert.equal(discoverRequests[0]?.projectId, "project-one");
      assert.equal(discoverRequests[0]?.sourceTypeId, "rest-api");
      assert.equal(discoverRequests[0]?.query, "training");
      assert.equal(discoverRequests[0]?.limit, 3);
      assert.equal(discoverRequests[0]?.requestedBy, "viewer_user");
    }, {
      dataConnection: dataConnectionService({ discoverRequests }),
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("saves discovered connector objects as project resources through project-scoped write access", async () => {
    const createdResources: Array<{ projectId: string; request: Parameters<PlatformProjectService["createResource"]>[1] }> = [];
    const registryScopes: DataConnectionProjectScope[] = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection/sources/save-discovered?projectId=project-one", {
        method: "POST",
        body: {
          sourceTypeId: "codebeamer-rest",
          objectRef: "tracker:3253",
          name: "System Requirements",
          type: "tracker",
          path: "project:2 / System Requirements",
          childCount: 42,
          metadata: { trackerId: "3253" }
        }
      });

      assert.equal(response.status, 201);
      assert.equal(response.body.kind, "data_connection_saved_discovered_source");
      assert.equal((response.body.source as JsonObject).projectId, "project-one");
      assert.equal((response.body.source as JsonObject).objectRef, "tracker:3253");
      assert.equal((response.body.source as JsonObject).sourceTypeId, "codebeamer-rest");
      assert.deepEqual((response.body.source as JsonObject).syncIds, [
        "data-connection-project-one-codebeamer-rest-tracker:3253:sync-codebeamer-tracker-items"
      ]);
      assert.deepEqual(registryScopes, [{
        actor: "member_user",
        organizationId: "platform",
        projectId: "project-one",
        spaceId: "platform-default",
        sourceAccessMode: "operate"
      }]);
      assert.equal(createdResources[0]?.projectId, "project-one");
      assert.equal(createdResources[0]?.request.actor, "member_user");
      assert.equal(createdResources[0]?.request.resourceId, "data-connection-project-one-codebeamer-rest-tracker:3253");
      assert.equal(createdResources[0]?.request.resourceType, "data-connection-source");
      assert.equal(createdResources[0]?.request.status, "active");
      const metadata = createdResources[0]?.request.metadata as JsonObject | undefined;
      const dataConnection = metadata?.dataConnection as JsonObject | undefined;
      assert.equal(dataConnection?.objectRef, "tracker:3253");
      assert.equal(dataConnection?.sourceId, "source-codebeamer-rest");
      assert.deepEqual(dataConnection?.syncIds, ["sync-codebeamer-tracker-items"]);
    }, {
      dataConnection: dataConnectionService({ registryScopes }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { createdResources })
    });
  });

  it("creates a project source instance from the source type configuration contract", async () => {
    const createdResources: Array<{ projectId: string; request: Parameters<PlatformProjectService["createResource"]>[1] }> = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection/sources?projectId=project-one", {
        method: "POST",
        body: {
          sourceId: "source-00000000-0000-4000-8000-000000000001",
          sourceTypeId: "codebeamer-rest",
          name: "Engineering ALM",
          locationPath: "/Engineering/raw",
          connectionMode: "agent",
          egressPolicyId: "policy-codebeamer-agent",
          credentialMode: "basic",
          configuration: {
            endpoint: "https://alm.example.internal",
            scope: "project:2"
          }
        }
      });

      assert.equal(response.status, 201);
      assert.equal(response.body.kind, "data_connection_created_source");
      assert.equal((response.body.projectedSource as JsonObject).kind, "codebeamer-rest");
      assert.equal((response.body.projectedSource as JsonObject).status, "partial");
      assert.equal(((response.body.projectedSource as JsonObject).health as JsonObject).configured, false);
      assert.equal(
        ((response.body.projectedSource as JsonObject).health as JsonObject).summary,
        "Source configuration is saved; run a connection test to verify its project runtime."
      );
      assert.equal((response.body.projectedSource as JsonObject).endpoint, "https://alm.example.internal");
      assert.equal(createdResources[0]?.request.resourceId, "data-connection-project-one-source-00000000-0000-4000-8000-000000000001");
      const metadata = createdResources[0]?.request.metadata as JsonObject | undefined;
      const dataConnection = metadata?.dataConnection as JsonObject | undefined;
      assert.equal(dataConnection?.kind, "data_connection.configured_source");
      assert.equal(dataConnection?.credentialMode, "basic");
      assert.deepEqual(dataConnection?.configuration, {
        endpoint: "https://alm.example.internal",
        scope: "project:2"
      });
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { createdResources })
    });
  });

  it("rejects catalog-only source types without executable runtime evidence", async () => {
    const service = dataConnectionService();
    const baseRegistry = await service.registry({ projectId: "project-one" });
    service.registry = async () => ({
      ...baseRegistry,
      sourceTypes: [{
        ...(baseRegistry.sourceTypes?.[0] as NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number]),
        id: "catalog-only",
        name: "Catalog only",
        status: "generally_available",
        declaredStatus: "generally_available",
        runtimeAvailability: "configuration_only",
        creationAvailability: "unavailable",
        effectiveCapabilities: [],
        effectiveOperations: [],
        runtimeAdapterIds: [],
        runtimeDiagnostics: ["No loaded adapter exposes callable operations."]
      }]
    });

    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection/sources?projectId=project-one", {
        method: "POST",
        body: {
          sourceId: "source-catalog-only",
          sourceTypeId: "catalog-only",
          name: "Catalog only",
          locationPath: "/Test/raw",
          connectionMode: "direct",
          egressPolicyId: "policy-test-direct",
          credentialMode: "basic",
          configuration: {}
        }
      });

      assert.equal(response.status, 409);
      assert.match(String(response.body.error), /not executable through the source wizard/i);
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("saves an OCEANS-X REST source with dynamic path parameters before rotating its API key", async () => {
    const createdResources: Array<{ projectId: string; request: Parameters<PlatformProjectService["createResource"]>[1] }> = [];
    const credentialRequests: DataConnectionSourceCredentialRotateRequest[] = [];
    const service = dataConnectionService({ credentialRequests });
    const baseRegistry = await service.registry({ projectId: "project-one" });
    service.registry = async () => ({
      ...baseRegistry,
      sourceTypes: [{
        id: "rest-api",
        name: "REST API",
        family: "APIs and web services",
        protocol: "REST",
        status: "beta",
        description: "Governed REST API source",
        icon: "cloud-download",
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
        runtimeAdapterIds: ["platform.rest-api"],
        runtimeDiagnostics: ["Test fixture runtime is executable."],
        runtimeSummary: "Loaded test runtime capabilities.",
        workerSupport: ["foundry_worker"],
        setupRequirements: [],
        configuration: {
          version: "2",
          connectionModes: ["direct"],
          defaultConnectionMode: "direct",
          fields: [
            { key: "endpoint", label: "Base URL", type: "string", required: true },
            { key: "apiRoot", label: "API path", type: "string", required: false },
            { key: "pathParameters", label: "Path parameters (JSON)", type: "string", required: false },
            { key: "recordsPath", label: "Records path", type: "string", required: false },
            { key: "paginationMode", label: "Pagination mode", type: "select", required: false },
            { key: "pageSize", label: "Page size", type: "number", required: false },
            { key: "maxPages", label: "Maximum pages", type: "number", required: false },
            { key: "previewLimit", label: "Preview limit", type: "number", required: false },
            { key: "timeoutMs", label: "Request timeout", type: "number", required: false },
            { key: "apiKeyHeader", label: "API key header", type: "string", required: false }
          ],
          credentialModes: [{ id: "apiKey", label: "API key", fields: [] }]
        }
      }]
    });

    await withDataConnectionApi(async ({ request }) => {
      const source = await request("/api/data-connection/sources?projectId=project-one", {
        method: "POST",
        body: {
          sourceId: "source-oceansx-save-regression",
          sourceTypeId: "rest-api",
          name: "OCEANS-X vessel arrivals",
          locationPath: "/Singapore Maritime/raw",
          connectionMode: "direct",
          egressPolicyId: "policy-rest-api-direct",
          credentialMode: "apiKey",
          configuration: {
            endpoint: "https://oceans-x.mpa.gov.sg",
            apiRoot: "/api/v1/vessel/arrivals/1.0.0/date/{datetime}/hours/{hours}",
            pathParameters: JSON.stringify({
              datetime: {
                dynamic: "current_datetime",
                timeZone: "Asia/Singapore",
                format: "yyyy-MM-dd HH:mm:ss"
              },
              hours: 6
            }),
            recordsPath: "",
            paginationMode: "single",
            pageSize: "1000",
            maxPages: "1",
            previewLimit: "1000",
            timeoutMs: "30000",
            apiKeyHeader: "ApiKey"
          }
        }
      });

      assert.equal(source.status, 201);
      assert.equal(source.body.kind, "data_connection_created_source");
      const projectedSource = source.body.projectedSource as JsonObject;
      assert.equal(projectedSource.kind, "rest-api");
      assert.equal(projectedSource.status, "partial");
      assert.equal(createdResources.length, 1);

      const credential = await request("/api/data-connection/source-credentials/rotate?projectId=project-one", {
        method: "POST",
        body: {
          sourceId: String(projectedSource.id),
          values: { apiKey: "test-only-not-a-real-api-key" },
          label: "OCEANS-X vessel arrivals source credential"
        }
      });

      assert.equal(credential.status, 200);
      assert.equal(credential.body.kind, "data_connection_source_credential_rotate");
      assert.equal(credentialRequests.length, 1);
      assert.equal(credentialRequests[0]?.sourceId, projectedSource.id);
      assert.deepEqual(credentialRequests[0]?.values, { apiKey: "test-only-not-a-real-api-key" });

      const health = await request("/api/data-connection?projectId=project-one");
      assert.equal(health.status, 200);
      assert.equal(health.body.kind, "data_connection_registry");
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { createdResources })
    });
  });

  it("updates configured source display identity without replacing runtime binding metadata", async () => {
    const resourceId = "data-connection-project-one-source-postgres";
    const configuredResource = projectResource("project-one", {
      resourceId,
      name: "Project PostgreSQL",
      kind: "link",
      resourceType: "data-connection-source",
      status: "active",
      sourceUrl: `http://foundry.local/foundry/?section=dataConnection&projectId=project-one&sourceId=${resourceId}&sourceTab=overview`,
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "postgresql",
          connectionMode: "direct",
          egressPolicyId: "policy-postgres-direct",
          credentialMode: "username_password",
          configuration: { endpoint: "db.internal:5432", database: "operations" },
          locationPath: "/Project/raw",
          description: "Original description",
          savedAt: "2026-07-13T00:00:00.000Z"
        }
      }
    });
    const updatedResources: Array<{
      projectId: string;
      resourceId: string;
      request: Parameters<PlatformProjectService["updateResource"]>[2];
    }> = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(`/api/data-connection/sources/${resourceId}/identity?projectId=project-one`, {
        method: "PATCH",
        body: { name: "Renamed PostgreSQL", description: "Display-only update" }
      });

      assert.equal(response.status, 200);
      assert.equal((response.body.source as JsonObject).resourceId, resourceId);
      assert.equal((response.body.source as JsonObject).name, "Renamed PostgreSQL");
      assert.deepEqual((response.body.source as JsonObject).syncIds, [`${resourceId}:sync-postgresql-tables`]);
      assert.equal(
        updatedResources[0]?.request.sourceUrl,
        `http://foundry.local/foundry/?section=dataConnection&projectId=project-one&sourceId=${resourceId}&sourceTab=overview`
      );
      const metadata = updatedResources[0]?.request.metadata as JsonObject;
      const dataConnection = metadata.dataConnection as JsonObject;
      assert.equal(dataConnection.sourceTypeId, "postgresql");
      assert.equal(dataConnection.credentialMode, "username_password");
      assert.deepEqual(dataConnection.configuration, { endpoint: "db.internal:5432", database: "operations" });
      assert.equal(dataConnection.description, "Display-only update");
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { listedResources: [configuredResource], updatedResources })
    });
  });

  it("updates governed source connection configuration without touching its credential boundary", async () => {
    const resourceId = "data-connection-project-one-source-oceansx";
    const configuredResource = projectResource("project-one", {
      resourceId,
      name: "OCEANS-X vessel arrivals",
      kind: "link",
      resourceType: "data-connection-source",
      status: "active",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "rest-api",
          connectionMode: "direct",
          egressPolicyId: "policy-rest-api-direct",
          credentialMode: "apiKey",
          configuration: {
            endpoint: "https://sg-mdh-api.mpa.gov.sg",
            apiRoot: "/api/v1/vessel/arrivals/1.0.0/date/{datetime}/hours/{hours}",
            apiKeyHeader: "ApiKey"
          },
          locationPath: "/Singapore Maritime/raw",
          savedAt: "2026-07-21T12:00:00.000Z"
        }
      }
    });
    const updatedResources: Array<{
      projectId: string;
      resourceId: string;
      request: Parameters<PlatformProjectService["updateResource"]>[2];
    }> = [];
    const service = dataConnectionService();
    const baseRegistry = await service.registry({ projectId: "project-one" });
    service.registry = async () => ({
      ...baseRegistry,
      sourceTypes: [{
        id: "rest-api",
        name: "REST API",
        family: "APIs and web services",
        protocol: "REST",
        status: "beta",
        description: "Governed REST API source",
        icon: "cloud-download",
        capabilities: ["Batch syncs"],
        workerSupport: ["foundry_worker"],
        setupRequirements: [],
        configuration: {
          version: "2",
          connectionModes: ["direct"],
          defaultConnectionMode: "direct",
          fields: [
            { key: "endpoint", label: "Base URL", type: "string", required: true },
            { key: "apiRoot", label: "API path", type: "string", required: false },
            { key: "apiKeyHeader", label: "API key header", type: "string", required: false }
          ],
          credentialModes: [{ id: "apiKey", label: "API key", fields: [] }]
        }
      }]
    });

    await withDataConnectionApi(async ({ request }) => {
      const response = await request(`/api/data-connection/sources/${resourceId}/configuration?projectId=project-one`, {
        method: "PATCH",
        body: {
          configuration: {
            endpoint: "https://oceans-x.mpa.gov.sg",
            apiRoot: "/api/v1/vessel/arrivals/1.0.0/date/{datetime}/hours/{hours}",
            apiKeyHeader: "ApiKey"
          }
        }
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "data_connection_source_configuration_update");
      assert.equal((response.body.projectedSource as JsonObject).endpoint, "https://oceans-x.mpa.gov.sg");
      const metadata = updatedResources[0]?.request.metadata as JsonObject;
      const dataConnection = metadata.dataConnection as JsonObject;
      assert.equal(dataConnection.credentialMode, "apiKey");
      assert.deepEqual(dataConnection.configuration, {
        endpoint: "https://oceans-x.mpa.gov.sg",
        apiRoot: "/api/v1/vessel/arrivals/1.0.0/date/{datetime}/hours/{hours}",
        apiKeyHeader: "ApiKey"
      });
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { listedResources: [configuredResource], updatedResources })
    });
  });

  it("updates source markings only for principals allowed to manage the current policy", async () => {
    const resourceId = "data-connection-project-one-source-windchill";
    const configuredResource = projectResource("project-one", {
      resourceId,
      name: "Windchill",
      resourceType: "data-connection-source",
      status: "active",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "windchill-wrs",
          connectionMode: "direct",
          egressPolicyId: "policy-windchill-direct",
          credentialMode: "basic",
          configuration: { endpoint: "https://windchill.internal" },
          locationPath: "/Project/raw",
          savedAt: "2026-07-14T00:00:00.000Z",
          security: {
            policyId: "policy:windchill",
            markings: ["source:windchill"],
            manage: { actors: ["member_user"], groups: [] }
          }
        }
      }
    });
    const updatedResources: Array<{
      projectId: string;
      resourceId: string;
      request: Parameters<PlatformProjectService["updateResource"]>[2];
    }> = [];
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(`/api/data-connection/sources/${resourceId}/security?projectId=project-one`, {
        method: "PATCH",
        body: {
          security: {
            policyId: "policy:windchill-engineering",
            markings: ["export-controlled", "source:windchill"],
            read: { actors: [], groups: ["engineering-readers"] },
            operate: { actors: [], groups: ["engineering-operators"] },
            manage: { actors: ["member_user"], groups: [] }
          }
        }
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "data_connection_source_security_update");
      assert.deepEqual(response.body.security, {
        policyId: "policy:windchill-engineering",
        markings: ["export-controlled", "source:windchill"],
        read: { actors: [], groups: ["engineering-readers"] },
        operate: { actors: [], groups: ["engineering-operators"] },
        manage: { actors: ["member_user"], groups: [] }
      });
      const metadata = updatedResources[0]?.request.metadata as JsonObject;
      const dataConnection = metadata.dataConnection as JsonObject;
      assert.equal(dataConnection.sourceTypeId, "windchill-wrs");
      assert.deepEqual(dataConnection.configuration, { endpoint: "https://windchill.internal" });
      assert.deepEqual(dataConnection.security, response.body.security);
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { listedResources: [configuredResource], updatedResources })
    });

    const deniedResource = projectResource("project-one", {
      ...configuredResource,
      metadata: {
        ...(configuredResource.metadata as JsonObject),
        dataConnection: {
          ...((configuredResource.metadata as JsonObject).dataConnection as JsonObject),
          security: {
            markings: ["source:windchill"],
            manage: { actors: ["source-owner"], groups: [] }
          }
        }
      }
    });
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(`/api/data-connection/sources/${resourceId}/security?projectId=project-one`, {
        method: "PATCH",
        body: { security: { markings: [] } }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "data connection source access policy denied this operation");
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { listedResources: [deniedResource] })
    });
  });

  it("deletes a project source through the Data Connection lifecycle boundary", async () => {
    const resourceId = "data-connection-project-one-source-postgres";
    const sourceResource = projectResource("project-one", {
      resourceId,
      name: "Project PostgreSQL",
      resourceType: "data-connection-source",
      status: "active"
    });
    const deletedResources: Array<{
      projectId: string;
      resourceId: string;
      request: Parameters<NonNullable<PlatformProjectService["deleteResource"]>>[2];
    }> = [];
    const credentialDeletes: Array<{ sourceId: string; scope?: DataConnectionProjectScope }> = [];
    const scheduleDeletes: Array<{ sourceId: string; scope?: DataConnectionProjectScope }> = [];
    const service = dataConnectionService();
    service.deleteSourceCredential = async (sourceId, scope) => {
      credentialDeletes.push({ sourceId, scope });
      return true;
    };
    service.deleteSourceSyncSchedules = async (sourceId, scope) => {
      scheduleDeletes.push({ sourceId, scope });
      return 2;
    };

    await withDataConnectionApi(async ({ request }) => {
      const response = await request(`/api/data-connection/sources/${resourceId}?projectId=project-one`, { method: "DELETE", body: {} });

      assert.equal(response.status, 200);
      assert.equal((response.body.resource as JsonObject).status, "deleted");
      assert.deepEqual(response.body.dataConnectionCleanup, {
        credential: "deleted",
        syncConfigurations: "archived",
        mirrorHistory: "retained",
        auditHistory: "retained"
      });
      assert.equal(deletedResources[0]?.projectId, "project-one");
      assert.equal(deletedResources[0]?.resourceId, resourceId);
      assert.equal(deletedResources[0]?.request?.actor, "member_user");
      assert.deepEqual(credentialDeletes, [{
        sourceId: resourceId,
        scope: {
          actor: "member_user",
          organizationId: "platform",
          projectId: "project-one",
          spaceId: "platform-default",
          sourceAccessMode: "manage"
        }
      }]);
      assert.deepEqual(scheduleDeletes, [{
        sourceId: resourceId,
        scope: {
          actor: "member_user",
          organizationId: "platform",
          projectId: "project-one",
          spaceId: "platform-default",
          sourceAccessMode: "manage"
        }
      }]);
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { deletedResources, listedResources: [sourceResource] })
    });
  });

  it("preserves the source resource when credential cleanup fails", async () => {
    const resourceId = "data-connection-project-one-source-postgres-cleanup-failure";
    const sourceResource = projectResource("project-one", {
      resourceId,
      name: "Project PostgreSQL cleanup failure",
      resourceType: "data-connection-source",
      status: "active"
    });
    const deletedResources: Array<{
      projectId: string;
      resourceId: string;
      request: Parameters<NonNullable<PlatformProjectService["deleteResource"]>>[2];
    }> = [];
    let scheduleCleanupCalled = false;
    const service = dataConnectionService();
    service.deleteSourceCredential = async () => { throw new Error("secret store unavailable"); };
    service.deleteSourceSyncSchedules = async () => {
      scheduleCleanupCalled = true;
      return 0;
    };

    await withDataConnectionApi(async ({ request }) => {
      const response = await request(`/api/data-connection/sources/${resourceId}?projectId=project-one`, { method: "DELETE", body: {} });

      assert.equal(response.status, 503);
      assert.match(String(response.body.error), /credential cleanup failed: secret store unavailable/);
      assert.equal(scheduleCleanupCalled, false);
      assert.deepEqual(deletedResources, []);
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { deletedResources, listedResources: [sourceResource] })
    });
  });

  it("preserves the source resource when sync schedule cleanup fails", async () => {
    const resourceId = "data-connection-project-one-source-postgres-schedule-cleanup-failure";
    const sourceResource = projectResource("project-one", {
      resourceId,
      name: "Project PostgreSQL schedule cleanup failure",
      resourceType: "data-connection-source",
      status: "active"
    });
    const deletedResources: Array<{
      projectId: string;
      resourceId: string;
      request: Parameters<NonNullable<PlatformProjectService["deleteResource"]>>[2];
    }> = [];
    let credentialCleanupCalled = false;
    const service = dataConnectionService();
    service.deleteSourceCredential = async () => {
      credentialCleanupCalled = true;
      return false;
    };
    service.deleteSourceSyncSchedules = async () => { throw new Error("schedule store unavailable"); };

    await withDataConnectionApi(async ({ request }) => {
      const response = await request(`/api/data-connection/sources/${resourceId}?projectId=project-one`, { method: "DELETE", body: {} });

      assert.equal(response.status, 503);
      assert.match(String(response.body.error), /sync schedule cleanup failed: schedule store unavailable/);
      assert.equal(credentialCleanupCalled, true);
      assert.deepEqual(deletedResources, []);
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user", { deletedResources, listedResources: [sourceResource] })
    });
  });

  it("does not clean up source state before exact resource delete authorization succeeds", async () => {
    const resourceId = "data-connection-project-one-source-delete-denied";
    const sourceResource = projectResource("project-one", {
      resourceId,
      name: "Delete denied source",
      resourceType: "data-connection-source",
      status: "active"
    });
    let credentialCleanupCalled = false;
    let scheduleCleanupCalled = false;
    const service = dataConnectionService();
    service.deleteSourceCredential = async () => {
      credentialCleanupCalled = true;
      return true;
    };
    service.deleteSourceSyncSchedules = async () => {
      scheduleCleanupCalled = true;
      return 1;
    };
    const projects = projectService("member", "member_user", { listedResources: [sourceResource] });
    projects.authorizeResource = async () => {
      throw Object.assign(new Error("project resource delete is forbidden"), { status: 403 });
    };

    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        `/api/data-connection/sources/${resourceId}?projectId=project-one`,
        { method: "DELETE", body: {} }
      );

      assert.equal(response.status, 403);
      assert.equal(credentialCleanupCalled, false);
      assert.equal(scheduleCleanupCalled, false);
    }, {
      dataConnection: service,
      auth: authService("member_user"),
      projects
    });
  });

  it("rejects source configuration fields not declared by the source type", async () => {
    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection/sources?projectId=project-one", {
        method: "POST",
        body: {
          sourceId: "source-00000000-0000-4000-8000-000000000002",
          sourceTypeId: "codebeamer-rest",
          name: "Invalid ALM",
          locationPath: "/Engineering/raw",
          connectionMode: "direct",
          egressPolicyId: "policy-codebeamer-direct",
          credentialMode: "basic",
          configuration: { frontendOnlyField: "must not persist" }
        }
      });
      assert.equal(response.status, 400);
      assert.match(String(response.body.error), /unknown configuration field/);
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("updates legacy saved connector resources in the same project instead of creating colliding ids", async () => {
    const createdResources: Array<{ projectId: string; request: Parameters<PlatformProjectService["createResource"]>[1] }> = [];
    const updatedResources: Array<{ projectId: string; resourceId: string; request: Parameters<PlatformProjectService["updateResource"]>[2] }> = [];
    const legacyResource = projectResource("project-one", {
      resourceId: "data-connection-codebeamer-rest-tracker:3253",
      name: "Legacy System Requirements",
      kind: "link",
      resourceType: "data-connection-source",
      status: "active",
      metadata: {
        dataConnection: {
          kind: "data_connection.discovered_source",
          sourceTypeId: "codebeamer-rest",
          sourceId: "source-codebeamer-rest",
          objectRef: "tracker:3253",
          syncIds: ["sync-codebeamer-tracker-items"],
          savedAt: "2026-06-13T00:00:00.000Z"
        }
      }
    });

    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection/sources/save-discovered?projectId=project-one", {
        method: "POST",
        body: {
          sourceTypeId: "codebeamer-rest",
          objectRef: "tracker:3253",
          name: "System Requirements",
          type: "tracker"
        }
      });

      assert.equal(response.status, 200);
      assert.equal(createdResources.length, 0);
      assert.equal(updatedResources[0]?.projectId, "project-one");
      assert.equal(updatedResources[0]?.resourceId, "data-connection-codebeamer-rest-tracker:3253");
      assert.equal((response.body.source as JsonObject).sourceId, "data-connection-codebeamer-rest-tracker:3253");
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member_user"),
      projects: projectService("member", "member_user", {
        createdResources,
        listedResources: [legacyResource],
        updatedResources
      })
    });
  });

  it("routes connector object preview through project-scoped read access", async () => {
    const previewRequests: Array<{ objectRef: string; sourceTypeId: string; request: DataConnectionSourcePreviewRequest; scope?: DataConnectionProjectScope }> = [];
    await withDataConnectionApi(async ({ request }) => {
      const missingSourceType = await request("/api/data-connection/connector-objects/tracker%3A4322/preview?projectId=project-one", {
        method: "POST",
        body: { fieldNames: ["Item ID"], limit: 1 }
      });
      assert.equal(missingSourceType.status, 400);
      assert.equal(missingSourceType.body.error, "sourceTypeId is required");

      const response = await request("/api/data-connection/connector-objects/tracker%3A4322/preview?projectId=project-one&sourceTypeId=codebeamer-rest", {
        method: "POST",
        body: { fieldNames: ["Item ID"], limit: 1 }
      });
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "data_connection_source_preview");
      assert.equal(previewRequests[0]?.objectRef, "tracker:4322");
      assert.equal(previewRequests[0]?.sourceTypeId, "codebeamer-rest");
      assert.deepEqual(previewRequests[0]?.request, { fieldNames: ["Item ID"], limit: 1 });
      assert.equal(previewRequests[0]?.scope?.projectId, "project-one");
      assert.equal(previewRequests[0]?.scope?.actor, "viewer_user");

      const getResponse = await request(
        "/api/data-connection/connector-objects/tracker%3A4322/preview?projectId=project-one&sourceTypeId=codebeamer-rest&fields=Item%20ID,State,Item%20ID&limit=5"
      );
      assert.equal(getResponse.status, 200);
      assert.deepEqual(previewRequests[1]?.request, { fieldNames: ["Item ID", "State"], limit: 5 });

      const excessiveFields = Array.from({ length: 101 }, (_, index) => `Field ${index}`);
      const excessiveFieldsResponse = await request(
        "/api/data-connection/connector-objects/tracker%3A4322/preview?projectId=project-one&sourceTypeId=codebeamer-rest",
        { method: "POST", body: { fieldNames: excessiveFields, limit: 1 } }
      );
      assert.equal(excessiveFieldsResponse.status, 400);
      assert.equal(
        excessiveFieldsResponse.body.error,
        "invalid request body"
      );

      const excessiveLimitResponse = await request(
        "/api/data-connection/connector-objects/tracker%3A4322/preview?projectId=project-one&sourceTypeId=codebeamer-rest",
        { method: "POST", body: { fieldNames: ["Item ID"], limit: 51 } }
      );
      assert.equal(excessiveLimitResponse.status, 400);
      assert.equal(
        excessiveLimitResponse.body.error,
        "invalid request body"
      );
      assert.equal(previewRequests.length, 2);
    }, {
      dataConnection: dataConnectionService({ previewRequests }),
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("routes persisted sync preview through project-scoped read access", async () => {
    const previewRequests: Array<{
      syncId: string;
      request: DataConnectionSourcePreviewRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const service = dataConnectionService();
    service.syncPreview = async (syncId, request = {}, scope) => {
      previewRequests.push({ syncId, request, scope });
      return {
        ok: true,
        kind: "data_connection_source_preview",
        generatedAt: "2026-07-20T00:00:00.000Z",
        sourceId: "source-windchill-wrs-core",
        sourceName: "Windchill WRS",
        sampledAt: "2026-07-20T00:00:00.000Z",
        fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }],
        rows: [["WCAI-100"]],
        rowCount: 1,
        masked: true,
        provenance: {
          provider: "connector_snapshot",
          actionable: true,
          actionability: "actionable_snapshot",
          snapshotId: "snapshot-windchill-1",
          syncIds: [syncId],
          ontologyDataSources: [],
          diagnostics: []
        }
      };
    };

    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/syncs/sync%2Fwindchill-parts-bom/preview?projectId=project-one",
        { method: "POST", body: { fieldNames: ["Number"], limit: 1, transactionType: "snapshot" } }
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "data_connection_source_preview");
      assert.equal(previewRequests[0]?.syncId, "sync/windchill-parts-bom");
      assert.deepEqual(previewRequests[0]?.request, {
        fieldNames: ["Number"],
        limit: 1,
        transactionType: "snapshot"
      });
      assert.equal(previewRequests[0]?.scope?.projectId, "project-one");
      assert.equal(previewRequests[0]?.scope?.actor, "viewer_user");

      const getResponse = await request(
        "/api/data-connection/syncs/sync%2Fwindchill-parts-bom/preview?projectId=project-one&fields=Number,Name,Number&limit=5"
      );
      assert.equal(getResponse.status, 200);
      assert.deepEqual(previewRequests[1]?.request, { fieldNames: ["Number", "Name"], limit: 5 });
    }, {
      dataConnection: service,
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("routes connector agent registration and heartbeats through project-scoped write access", async () => {
    const agentListScopes: Array<{
      projectId?: string;
      actor?: string;
      limit?: number;
      cursor?: { agentId: string };
    }> = [];
    const registerRequests: Array<{
      request: DataConnectionConnectorAgentRegistrationRequest;
      scope?: DataConnectionProjectScope;
    }> = [];
    const heartbeatRequests: Array<{
      request: DataConnectionConnectorAgentHeartbeatRequest;
      scope?: DataConnectionProjectScope;
    }> = [];

    await withDataConnectionApi(async ({ request }) => {
      const listResponse = await request(
        "/api/data-connection/agents?projectId=project-one&limit=25&cursor=agent-00"
      );
      assert.equal(listResponse.status, 200);
      assert.equal(listResponse.body.kind, "data_connection_connector_agents");
      assert.equal(agentListScopes[0]?.projectId, "project-one");
      assert.equal(agentListScopes[0]?.actor, "member_user");
      assert.equal(agentListScopes[0]?.limit, 25);
      assert.deepEqual(agentListScopes[0]?.cursor, { agentId: "agent-00" });

      const registerResponse = await request("/api/data-connection/agents/register?projectId=project-one", {
        method: "POST",
        body: {
          kind: "data_connection_connector_agent_registration_request",
          agentId: "agent-1",
          displayName: "CATIA workstation",
          topologyMode: "local_agent",
          reachability: "platform_calls_agent",
          endpoint: "http://127.0.0.1:62100",
          connectorManifests: [],
          capabilities: [],
          generatedAt: "2026-06-13T00:00:00.000Z"
        }
      });
      assert.equal(registerResponse.status, 200);
      assert.equal(registerResponse.body.kind, "data_connection_connector_agent_registration_response");
      assert.equal(registerRequests[0]?.scope?.projectId, "project-one");
      assert.equal(registerRequests[0]?.scope?.actor, "member_user");

      const heartbeatResponse = await request("/api/data-connection/agents/heartbeat?projectId=project-one", {
        method: "POST",
        body: {
          kind: "data_connection_connector_agent_heartbeat_request",
          agentId: "agent-1",
          leaseId: "lease-1",
          generatedAt: "2026-06-13T00:01:00.000Z",
          status: "ready",
          connectorIds: ["dassault.3dexperience"],
          diagnostics: []
        }
      });
      assert.equal(heartbeatResponse.status, 200);
      assert.equal(heartbeatResponse.body.kind, "data_connection_connector_agent_heartbeat_response");
      assert.equal(heartbeatRequests[0]?.scope?.projectId, "project-one");
      assert.equal(heartbeatRequests[0]?.request.agentId, "agent-1");
    }, {
      dataConnection: dataConnectionService({ agentListScopes, registerRequests, heartbeatRequests }),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });
});
