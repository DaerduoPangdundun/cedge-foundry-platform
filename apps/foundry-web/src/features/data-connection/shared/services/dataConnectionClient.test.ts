import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  approveGovernedWriteProposal,
  createDataConnectionSource,
  createOpenApplyActionDrafts,
  deleteDataConnectionSyncSchedule,
  decideDataConnectionMirrorSchemaReview,
  decideDataConnectionWriteBackProposal,
  drainGovernedWriteExecutionOutbox,
  dryRunGovernedWriteProposal,
  drainDataConnectionWriteBackProjectionWorker,
  drainDataConnectionSourceMirrorCheckpoints,
  drainDataConnectionWriteBackProposals,
  executeGovernedWriteProposal,
  executeDataConnectionWriteBackProposal,
  loadDataConnectionProjectResources,
  loadDataConnectionSourceAccesses,
  loadGovernedWriteExecutionOutbox,
  loadGovernedWriteProposals,
  loadDataConnectionWriteBackProposals,
  reconcileDataConnectionWriteBackProposalRevision,
  revertGovernedWriteExecutionOutbox,
  loadDataConnectionSourcePreview,
  loadDataConnectionSourceSchema,
  loadDataConnectionSyncPreview,
  loadDataConnectionSourceMirrorCheckpoints,
  loadAllDataConnectionSourceMirrorCheckpoints,
  loadDataConnectionSourceMirrorGovernance,
  loadDataConnectionSourceMirrorHealth,
  loadDataConnectionSourceMirrorRuns,
  loadAllDataConnectionSourceMirrorRuns,
  loadDataConnectionMirrorSchemaReviews,
  loadAllDataConnectionMirrorSchemaReviews,
  loadDataConnectionMirroredDatasetRows,
  loadAllDataConnectionMirroredDatasetRows,
  loadDataConnectionSourceCredentials,
  loadDataConnectionConnectorObjectPreview,
  loadDataConnectionConnectorObjectSchema,
  loadDataConnectionSyncSchedules,
  loadDataConnectionStreams,
  loadDataConnectionStreamAlerts,
  loadDataConnectionStreamArchives,
  loadDataConnectionStreamHealth,
  loadDataConnectionStreamMetrics,
  loadDataConnectionStreamRecords,
  preflightOpenApplyActionDrafts,
  controlDataConnectionStream,
  createDataConnectionStream,
  upsertDataConnectionStreamAlertSubscription,
  requestDataConnectionWriteBackPlan,
  recordDataConnectionSourceAccess,
  requestDataConnectionSyncPlan,
  requestDataConnectionSyncRun,
  rotateDataConnectionSourceCredential,
  drainDataConnectionSyncSchedules,
  retryGovernedWriteExecutionOutbox,
  saveDiscoveredDataConnectionSource,
  updateDataConnectionSourceConfiguration,
  updateDataConnectionSourceResource,
  updateDataConnectionSourceSecurity,
  upsertDataConnectionSyncSchedule
} from "./dataConnectionClient";

const apiGetMock = vi.hoisted(() => vi.fn());
const apiDeleteMock = vi.hoisted(() => vi.fn());
const apiPatchMock = vi.hoisted(() => vi.fn());
const apiPostMock = vi.hoisted(() => vi.fn());
const apiPutMock = vi.hoisted(() => vi.fn());

vi.mock("../../../../shared/api", () => ({
  apiDelete: apiDeleteMock,
  apiGet: apiGetMock,
  apiPatch: apiPatchMock,
  apiPost: apiPostMock,
  apiPut: apiPutMock
}));

describe("data connection client", () => {
  beforeEach(() => {
    apiDeleteMock.mockReset();
    apiGetMock.mockReset();
    apiPatchMock.mockReset();
    apiPostMock.mockReset();
    apiPutMock.mockReset();
  });

  it("submits OpenApply Action draft authoring with explicit project source scope", async () => {
    apiPostMock
      .mockResolvedValueOnce({ ok: true, kind: "openapply_action_preflight", status: "ready", actions: [] })
      .mockResolvedValueOnce({ ok: true, kind: "openapply_action_drafts", drafts: [] });

    await preflightOpenApplyActionDrafts({
      projectId: "project-hk-school",
      sourceResourceId: "data-connection-project-hk-school-openapply"
    });

    await createOpenApplyActionDrafts({
      projectId: "project-hk-school",
      sourceResourceId: "data-connection-project-hk-school-openapply"
    });

    expect(apiPostMock).toHaveBeenNthCalledWith(
      1,
      "/api/foundry-config/drafts/openapply-actions/preflight",
      {
        projectId: "project-hk-school",
        sourceResourceId: "data-connection-project-hk-school-openapply"
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      2,
      "/api/foundry-config/drafts/openapply-actions",
      {
        projectId: "project-hk-school",
        sourceResourceId: "data-connection-project-hk-school-openapply"
      }
    );
  });

  it("routes Stream discovery, metrics, control, and records through project scope", async () => {
    apiGetMock
      .mockResolvedValueOnce({ streams: [] })
      .mockResolvedValueOnce({ status: "running" })
      .mockResolvedValueOnce({ health: { status: "healthy" } })
      .mockResolvedValueOnce({ alerts: [] })
      .mockResolvedValueOnce({ records: [] })
      .mockResolvedValueOnce({ archives: [] });
    apiPostMock.mockResolvedValueOnce({ status: "paused" });
    apiPutMock.mockResolvedValueOnce({ subscription: { enabled: true } });

    await loadDataConnectionStreams("project-one", {
      sourceId: "source-redis-local",
      syncId: "orders-sync"
    });
    await loadDataConnectionStreamMetrics("project-one", "stream/one");
    await loadDataConnectionStreamHealth("project-one", "stream/one");
    await loadDataConnectionStreamAlerts("project-one", "stream/one");
    await upsertDataConnectionStreamAlertSubscription(
      "project-one",
      "stream/one",
      { enabled: true }
    );
    await controlDataConnectionStream("project-one", "stream/one", "pause");
    await loadDataConnectionStreamRecords("project-one", "stream/one", 25);
    await loadDataConnectionStreamArchives("project-one", "stream/one");

    expect(apiGetMock).toHaveBeenNthCalledWith(
      1,
      "/api/data-connection/streams?sourceId=source-redis-local&syncId=orders-sync&projectId=project-one"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      2,
      "/api/data-connection/streams/stream%2Fone/metrics?projectId=project-one"
    );
    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/streams/stream%2Fone/control?projectId=project-one",
      { action: "pause" }
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      3,
      "/api/data-connection/streams/stream%2Fone/health?projectId=project-one"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      4,
      "/api/data-connection/streams/stream%2Fone/alerts?projectId=project-one"
    );
    expect(apiPutMock).toHaveBeenCalledWith(
      "/api/data-connection/streams/stream%2Fone/alert-subscription?projectId=project-one",
      { enabled: true }
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      5,
      "/api/data-connection/streams/stream%2Fone/records?limit=25&projectId=project-one"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      6,
      "/api/data-connection/streams/stream%2Fone/archives?projectId=project-one"
    );
  });

  it("forwards cancellation through Stream discovery and runtime reads", async () => {
    apiGetMock.mockResolvedValue({});
    const controller = new AbortController();

    await loadDataConnectionStreams("project-one", {}, controller.signal);
    await loadDataConnectionStreamMetrics("project-one", "stream-one", controller.signal);
    await loadDataConnectionStreamHealth("project-one", "stream-one", controller.signal);
    await loadDataConnectionStreamAlerts("project-one", "stream-one", controller.signal);
    await loadDataConnectionStreamRecords("project-one", "stream-one", 5, controller.signal);
    await loadDataConnectionStreamArchives("project-one", "stream-one", controller.signal);

    for (const call of apiGetMock.mock.calls) {
      expect(call[1]).toEqual({ signal: controller.signal });
    }
  });

  it("creates a governed project Stream with explicit source and schema configuration", async () => {
    apiPostMock.mockResolvedValueOnce({ definition: { streamId: "stream-one" }, resource: {} });

    const request = {
      sourceId: "source-redis-local",
      syncId: "sync-redis-stream",
      sourceBinding: {
        kind: "redis_stream" as const,
        streamKey: "orders",
        consumerGroup: "foundry-orders"
      },
      name: "Orders stream",
      partitionCount: 1,
      compression: "none" as const,
      schemaMode: "explicit" as const,
      schema: [{ name: "orderId", type: "string", nullable: false }],
      hotRetentionSeconds: 3600
    };
    await createDataConnectionStream("project-one", request);

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/streams?projectId=project-one",
      request
    );
  });

  it("removes a sync schedule through the project-scoped delete endpoint", async () => {
    apiDeleteMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_sync_schedule_deleted" });
    await deleteDataConnectionSyncSchedule("demo-manufacturing-ops", "schedule/windchill");
    expect(apiDeleteMock).toHaveBeenCalledWith(
      "/api/data-connection/sync-schedules/schedule%2Fwindchill?projectId=demo-manufacturing-ops"
    );
  });

  it("routes source schema and preview through project-scoped Data Connection endpoints", async () => {
    apiGetMock.mockResolvedValueOnce({ ok: true, fields: [] });
    apiPostMock.mockResolvedValueOnce({ ok: true, rows: [] });

    await loadDataConnectionSourceSchema("source-windchill-wrs-core", "demo-manufacturing-ops");
    await loadDataConnectionSourcePreview({
      sourceId: "source-windchill-wrs-core",
      projectId: "demo-manufacturing-ops",
      fieldNames: ["Domain", "Entity Set"],
      limit: 5
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/sources/source-windchill-wrs-core/schema?projectId=demo-manufacturing-ops"
    );
    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/sources/source-windchill-wrs-core/preview?projectId=demo-manufacturing-ops",
      {
        fieldNames: ["Domain", "Entity Set"],
        limit: 5
      }
    );
  });

  it("routes sync artifact preview through an encoded project-scoped endpoint", async () => {
    apiPostMock.mockResolvedValueOnce({ ok: true, rows: [] });

    await loadDataConnectionSyncPreview({
      fieldNames: ["Number", "Name"],
      limit: 5,
      projectId: "demo-manufacturing-ops",
      syncId: "sync/windchill-parts-bom",
      transactionType: "snapshot"
    });

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/syncs/sync%2Fwindchill-parts-bom/preview?projectId=demo-manufacturing-ops",
      {
        fieldNames: ["Number", "Name"],
        limit: 5,
        transactionType: "snapshot"
      }
    );
  });

  it("loads and records project-scoped authoritative source access", async () => {
    apiGetMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_source_accesses", accesses: [] });
    apiPostMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_source_access" });

    await loadDataConnectionSourceAccesses("demo-manufacturing-ops", 8);
    await recordDataConnectionSourceAccess("demo-manufacturing-ops", "source:parts/one");

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/source-accesses?limit=8&projectId=demo-manufacturing-ops"
    );
    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/sources/source%3Aparts%2Fone/access?projectId=demo-manufacturing-ops",
      {}
    );
  });

  it("routes connector object schema and preview through encoded object refs", async () => {
    apiGetMock.mockResolvedValueOnce({ ok: true, fields: [] });
    apiPostMock.mockResolvedValueOnce({ ok: true, rows: [] });

    await loadDataConnectionConnectorObjectSchema({
      objectRef: "tracker:4322",
      projectId: "demo-manufacturing-ops",
      sourceTypeId: "codebeamer-rest"
    });
    await loadDataConnectionConnectorObjectPreview({
      fieldNames: ["Item ID", "Name"],
      limit: 7,
      objectRef: "tracker:4322",
      projectId: "demo-manufacturing-ops",
      sourceTypeId: "codebeamer-rest"
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/connector-objects/tracker%3A4322/schema?sourceTypeId=codebeamer-rest&projectId=demo-manufacturing-ops"
    );
    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/connector-objects/tracker%3A4322/preview?sourceTypeId=codebeamer-rest&projectId=demo-manufacturing-ops",
      {
        fieldNames: ["Item ID", "Name"],
        limit: 7
      }
    );
  });

  it("saves discovered connector objects as project-bound sources", async () => {
    apiPostMock.mockResolvedValueOnce({ ok: true });

    await saveDiscoveredDataConnectionSource({
      projectId: "demo-manufacturing-ops",
      sourceTypeId: "codebeamer-rest",
      source: {
        objectRef: "tracker:3253",
        name: "System Requirements",
        type: "tracker",
        path: "project:2 / System Requirements",
        childCount: 42,
        metadata: { trackerId: "3253" }
      }
    });

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/sources/save-discovered?projectId=demo-manufacturing-ops",
      {
        sourceTypeId: "codebeamer-rest",
        objectRef: "tracker:3253",
        name: "System Requirements",
        type: "tracker",
        path: "project:2 / System Requirements",
        childCount: 42,
        metadata: { trackerId: "3253" }
      }
    );
  });

  it("creates a source instance with the shared configuration contract", async () => {
    apiPostMock.mockResolvedValueOnce({ ok: true });
    const source = {
      sourceId: "source-00000000-0000-4000-8000-000000000001",
      sourceTypeId: "postgresql",
      name: "Factory database",
      locationPath: "/Factory/raw",
      connectionMode: "direct" as const,
      egressPolicyId: "policy-postgres-direct",
      credentialMode: "basic",
      configuration: { endpoint: "postgresql://db.internal:5432/factory", schema: "public" }
    };

    await createDataConnectionSource({ projectId: "demo-manufacturing-ops", source });

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/sources?projectId=demo-manufacturing-ops",
      source
    );
  });

  it("loads project resources through bounded typed pages", async () => {
    apiGetMock
      .mockResolvedValueOnce({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-06-27T00:00:00.000Z",
        page: { limit: 100, nextCursor: "folder-cursor-two" },
        items: [
          { projectId: "demo-manufacturing-ops", resourceId: "raw-folder", resourceType: "folder" }
        ]
      })
      .mockResolvedValueOnce({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-06-27T00:00:01.000Z",
        items: [
          { projectId: "demo-manufacturing-ops", resourceId: "raw-folder", resourceType: "folder" },
          { projectId: "demo-manufacturing-ops", resourceId: "pipeline-one", resourceType: "data-pipeline" }
        ], page: { limit: 100, nextCursor: null }
      })
      .mockResolvedValueOnce({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-06-27T00:00:02.000Z",
        items: [
          { projectId: "demo-manufacturing-ops", resourceId: "archive-folder", resourceType: "folder" }
        ], page: { limit: 100, nextCursor: null }
      });

    const response = await loadDataConnectionProjectResources("demo-manufacturing-ops", {
      limitPerType: 25,
      resourceTypes: ["folder", "data-pipeline"]
    });

    expect(apiGetMock).toHaveBeenNthCalledWith(
      1,
      "/api/projects/demo-manufacturing-ops/resources?limit=25&resourceType=folder"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/demo-manufacturing-ops/resources?limit=25&resourceType=data-pipeline"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      3,
      "/api/projects/demo-manufacturing-ops/resources?limit=25&resourceType=folder&cursor=folder-cursor-two"
    );
    expect(response.items.map((resource) => resource.resourceId)).toEqual(["raw-folder", "archive-folder", "pipeline-one"]);
  });

  it("updates saved source identity through the Data Connection semantic endpoint", async () => {
    apiPatchMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_source_identity_update" });

    await updateDataConnectionSourceResource({
      projectId: "demo-manufacturing-ops",
      resourceId: "data-connection-demo-manufacturing-ops-windchill-wrs-source-windchill-wrs-core",
      name: "Windchill engineering mirror",
      description: "Engineering-owned Windchill source"
    });

    expect(apiPatchMock).toHaveBeenCalledWith(
      "/api/data-connection/sources/data-connection-demo-manufacturing-ops-windchill-wrs-source-windchill-wrs-core/identity?projectId=demo-manufacturing-ops",
      {
        name: "Windchill engineering mirror",
        description: "Engineering-owned Windchill source"
      }
    );
    expect(apiGetMock).not.toHaveBeenCalledWith(expect.stringContaining("/api/projects/demo-manufacturing-ops/resources"));
  });

  it("updates source connector settings through the governed configuration endpoint", async () => {
    apiPatchMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_source_configuration_update" });

    await updateDataConnectionSourceConfiguration({
      projectId: "demo-manufacturing-ops",
      resourceId: "oceansx-source",
      configuration: {
        endpoint: "https://oceans-x.mpa.gov.sg",
        apiKeyHeader: "ApiKey"
      }
    });

    expect(apiPatchMock).toHaveBeenCalledWith(
      "/api/data-connection/sources/oceansx-source/configuration?projectId=demo-manufacturing-ops",
      {
        configuration: {
          endpoint: "https://oceans-x.mpa.gov.sg",
          apiKeyHeader: "ApiKey"
        }
      }
    );
  });

  it("updates source access policy and markings through the governed security endpoint", async () => {
    apiPatchMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_source_security_update" });

    await updateDataConnectionSourceSecurity({
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      security: {
        policyId: "policy:engineering",
        markings: ["export-controlled"],
        read: { actors: [], groups: ["engineering-readers"] },
        operate: { actors: [], groups: ["engineering-operators"] },
        manage: { actors: ["source-owner"], groups: [] }
      }
    });

    expect(apiPatchMock).toHaveBeenCalledWith(
      "/api/data-connection/sources/windchill-source/security?projectId=demo-manufacturing-ops",
      {
        security: {
          policyId: "policy:engineering",
          markings: ["export-controlled"],
          read: { actors: [], groups: ["engineering-readers"] },
          operate: { actors: [], groups: ["engineering-operators"] },
          manage: { actors: ["source-owner"], groups: [] }
        }
      }
    );
  });

  it("routes sync planning through the read-only plan endpoint", async () => {
    apiPostMock.mockResolvedValueOnce({ ok: true, operation: "planSync", plans: [] });

    await requestDataConnectionSyncPlan(
      ["sync-windchill-parts-bom"],
      "demo-manufacturing-ops",
      ["entityset:ProdMgmt/Parts"]
    );

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/syncs/plan?projectId=demo-manufacturing-ops",
      {
        dryRun: true,
        syncIds: ["sync-windchill-parts-bom"],
        objectRefs: ["entityset:ProdMgmt/Parts"]
      }
    );
  });

  it("does not accept client-authored incremental checkpoint cursors", async () => {
    apiPostMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_sync_run", runs: [] });

    await requestDataConnectionSyncRun(
      ["sync-windchill-documents-content"],
      "official-demo-project",
      ["entityset:DocMgmt/Documents"],
      "append",
      {
        dryRun: false
      }
    );

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/syncs/run?projectId=official-demo-project",
      {
        dryRun: false,
        syncIds: ["sync-windchill-documents-content"],
        transactionType: "append",
        objectRefs: ["entityset:DocMgmt/Documents"]
      }
    );
  });

  it("routes sync schedule list, upsert, and drain through project-scoped endpoints", async () => {
    apiGetMock.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_sync_schedules",
    items: [],
    page: { limit: 30, nextCursor: null }
});
    apiPostMock
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_sync_schedule" })
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_sync_schedule_drain" });

    await loadDataConnectionSyncSchedules("demo-manufacturing-ops", 12);
    await upsertDataConnectionSyncSchedule("demo-manufacturing-ops", {
      syncId: "sync-windchill-parts-bom",
      intervalMs: 3_600_000,
      nextRunAt: "2026-06-19T01:00:00.000Z",
      dryRun: true,
      objectRefs: ["entityset:ProdMgmt/Parts"]
    });
    await drainDataConnectionSyncSchedules({
      dryRun: true,
      limit: 2,
      now: "2026-06-19T01:00:00.000Z",
      projectId: "demo-manufacturing-ops",
      scheduleIds: ["schedule-windchill-parts"]
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/sync-schedules?limit=12&projectId=demo-manufacturing-ops"
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      1,
      "/api/data-connection/sync-schedules?projectId=demo-manufacturing-ops",
      {
        syncId: "sync-windchill-parts-bom",
        intervalMs: 3_600_000,
        nextRunAt: "2026-06-19T01:00:00.000Z",
        dryRun: true,
        objectRefs: ["entityset:ProdMgmt/Parts"]
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      2,
      "/api/data-connection/sync-schedules/drain?projectId=demo-manufacturing-ops",
      {
        limit: 2,
        dryRun: true,
        now: "2026-06-19T01:00:00.000Z",
        scheduleIds: ["schedule-windchill-parts"]
      }
    );
  });

  it("routes source mirror governance, checkpoints, and drains through project-scoped endpoints", async () => {
    apiGetMock
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_source_mirror_health" })
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_source_mirror_governance" })
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_source_mirror_checkpoints", items: [], page: { limit: 100, nextCursor: null } });
    apiPostMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_source_mirror_checkpoint_drain" });

    const query = {
      projectId: "demo-manufacturing-ops",
      resourceId: "source-resource",
      resourceType: "data-connection-source",
      mirrorId: "mirror-one",
      sourceId: "source-one",
      sourceInstanceId: "instance-one",
      status: "replay_required" as const,
      mode: "incremental" as const,
      targetDatasetId: "dataset-one",
      targetObjectTypeId: "SupportRequest",
      schemaDigest: "schema-one",
      staleAfterSeconds: 3600,
      limit: 4
    };

    await loadDataConnectionSourceMirrorHealth(query);
    await loadDataConnectionSourceMirrorGovernance(query);
    await loadDataConnectionSourceMirrorCheckpoints(query);
    await drainDataConnectionSourceMirrorCheckpoints({
      dryRun: true,
      limit: 2,
      now: "2026-06-22T00:00:00.000Z",
      projectId: "demo-manufacturing-ops",
      requestedBy: "operator"
    });

    expect(apiGetMock).toHaveBeenNthCalledWith(
      1,
      "/api/data-connection/source-mirror-health?resourceId=source-resource&resourceType=data-connection-source&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&status=replay_required&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&staleAfterSeconds=3600&limit=4&projectId=demo-manufacturing-ops"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      2,
      "/api/data-connection/source-mirror-governance?resourceId=source-resource&resourceType=data-connection-source&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&status=replay_required&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&staleAfterSeconds=3600&limit=4&projectId=demo-manufacturing-ops"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(
      3,
      "/api/data-connection/source-mirror-checkpoints?resourceId=source-resource&resourceType=data-connection-source&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&status=replay_required&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&staleAfterSeconds=3600&limit=4&projectId=demo-manufacturing-ops"
    );
    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/source-mirror-checkpoints/drain?projectId=demo-manufacturing-ops",
      {
        limit: 2,
        dryRun: true,
        now: "2026-06-22T00:00:00.000Z",
        requestedBy: "operator"
      }
    );
  });

  it("routes durable source mirror run history through project-scoped filters", async () => {
    apiGetMock.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_source_mirror_runs",
    items: [],
    page: { limit: 25, nextCursor: null },
    summary: {
        total: 0,
        running: 0,
        completed: 0,
        failed: 0,
        canceled: 0,
        rowsMirrored: 0,
        bytesMirrored: 0
    }
});

    await loadDataConnectionSourceMirrorRuns({
      projectId: "demo-manufacturing-ops",
      resourceId: "source-resource",
      resourceType: "data-connection-source",
      mirrorId: "mirror-one",
      sourceId: "source-one",
      sourceInstanceId: "instance-one",
      status: "completed",
      mode: "incremental",
      targetDatasetId: "dataset-one",
      targetObjectTypeId: "SupportRequest",
      schemaDigest: "schema-one",
      cursor: {
        startedAt: "2026-06-22T00:00:00.000Z",
        runId: "run-previous"
      },
      limit: 25
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/source-mirror-runs?resourceId=source-resource&resourceType=data-connection-source&mirrorId=mirror-one&sourceId=source-one&sourceInstanceId=instance-one&status=completed&mode=incremental&targetDatasetId=dataset-one&targetObjectTypeId=SupportRequest&schemaDigest=schema-one&cursorMirrorRunStartedAt=2026-06-22T00%3A00%3A00.000Z&cursorMirrorRunId=run-previous&limit=25&projectId=demo-manufacturing-ops"
    );
  });

  it("pages durable source mirror run history until the authoritative total is complete", async () => {
    apiGetMock
      .mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_source_mirror_runs",
    generatedAt: "2026-06-22T00:00:00.000Z",
    items: [{ runId: "run-a" }, { runId: "run-b" }],
    page: { limit: 1000, nextCursor: { startedAt: "2026-06-22T00:00:00.000Z", runId: "run-b" } },
    summary: { total: 3, running: 0, completed: 3, failed: 0, canceled: 0, rowsMirrored: 0, bytesMirrored: 0 }
})
      .mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_source_mirror_runs",
    generatedAt: "2026-06-22T00:00:00.000Z",
    items: [{ runId: "run-c" }],
    page: { limit: 1000, nextCursor: null },
    summary: { total: 3, running: 0, completed: 3, failed: 0, canceled: 0, rowsMirrored: 0, bytesMirrored: 0 }
});

    const response = await loadAllDataConnectionSourceMirrorRuns({
      projectId: "demo-manufacturing-ops",
      sourceId: "source-one"
    });

    expect(response.items.map((run) => run.runId)).toEqual(["run-a", "run-b", "run-c"]);
    expect(apiGetMock).toHaveBeenCalledTimes(2);
    expect(apiGetMock).toHaveBeenLastCalledWith(
      "/api/data-connection/source-mirror-runs?sourceId=source-one&cursorMirrorRunStartedAt=2026-06-22T00%3A00%3A00.000Z&cursorMirrorRunId=run-b&limit=1000&projectId=demo-manufacturing-ops"
    );
  });

  it("cancels a superseded mirror traversal before requesting another page", async () => {
    const controller = new AbortController();
    apiGetMock.mockImplementationOnce(async () => {
      controller.abort(new DOMException("superseded", "AbortError"));
      return {
        runs: [{ runId: "run-a" }],
        page: { limit: 1000, nextCursor: { startedAt: "2026-06-22T00:00:00.000Z", runId: "run-a" } },
        summary: { total: 2 }
      };
    });

    await expect(loadAllDataConnectionSourceMirrorRuns({
      projectId: "demo-manufacturing-ops",
      sourceId: "source-one"
    }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });

    expect(apiGetMock).toHaveBeenCalledTimes(1);
    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/source-mirror-runs?sourceId=source-one&limit=1000&projectId=demo-manufacturing-ops",
      { signal: controller.signal }
    );
  });

  it("routes mirrored dataset rows through project-scoped active row filters", async () => {
    apiGetMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_mirrored_dataset_rows", items: [], page: { limit: 100, nextCursor: null } });

    await loadDataConnectionMirroredDatasetRows({
      projectId: "demo-manufacturing-ops",
      sourceId: "source-windchill-wrs-core",
      targetDatasetId: "ontology/windchill",
      targetObjectTypeId: "WindchillPart",
      active: true,
      limit: 25
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/mirrored-dataset/rows?sourceId=source-windchill-wrs-core&targetDatasetId=ontology%2Fwindchill&targetObjectTypeId=WindchillPart&active=true&limit=25&projectId=demo-manufacturing-ops"
    );
  });

  it("routes mirror schema reviews through project-scoped governance filters", async () => {
    apiGetMock.mockResolvedValueOnce({
    ok: true,
    kind: "data_connection_mirror_schema_reviews",
    page: { limit: 20, nextCursor: null },
    items: []
});

    await loadDataConnectionMirrorSchemaReviews({
      projectId: "demo-manufacturing-ops",
      resourceId: "source-resource",
      resourceType: "data-connection-source",
      status: "pending",
      changeStatus: "changed",
      mirrorId: "mirror-one",
      sourceId: "source-windchill-wrs-core",
      sourceInstanceId: "source-instance:source-windchill-wrs-core",
      targetDatasetId: "ontology/windchill",
      targetObjectTypeId: "entityset:ProdMgmt/Parts",
      datasetKernelRepairReviewId: "repair-review-one",
      schemaDigest: "schema-one",
      fieldFingerprint: "field-one",
      cursor: {
        requestedAt: "2026-07-10T00:00:00.000Z",
        reviewId: "review-one"
      },
      limit: 20
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/mirror-schema-reviews?resourceId=source-resource&resourceType=data-connection-source&status=pending&changeStatus=changed&mirrorId=mirror-one&sourceId=source-windchill-wrs-core&sourceInstanceId=source-instance%3Asource-windchill-wrs-core&targetDatasetId=ontology%2Fwindchill&targetObjectTypeId=entityset%3AProdMgmt%2FParts&datasetKernelRepairReviewId=repair-review-one&schemaDigest=schema-one&fieldFingerprint=field-one&cursorReviewRequestedAt=2026-07-10T00%3A00%3A00.000Z&cursorReviewId=review-one&limit=20&projectId=demo-manufacturing-ops"
    );
  });

  it("loads mirror rows, checkpoints, and schema reviews through every cursor page", async () => {
    apiGetMock
      .mockResolvedValueOnce({
        items: [{ rowId: "row-one" }],
        page: { limit: 1000, nextCursor: { updatedAt: "2026-07-10T00:00:00.000Z", rowId: "row-one" } },
        summary: { total: 2, active: 2, deleted: 0 }
      })
      .mockResolvedValueOnce({
        items: [{ rowId: "row-two" }],
        page: { limit: 1000, nextCursor: null },
        summary: { total: 2, active: 2, deleted: 0 }
      })
      .mockResolvedValueOnce({
        items: [{ checkpointId: "checkpoint-one" }],
        page: { limit: 1000, nextCursor: { dueAt: "2026-07-10T01:00:00.000Z", checkpointId: "checkpoint-one" } },
        summary: { total: 2 }
      })
      .mockResolvedValueOnce({
        items: [{ checkpointId: "checkpoint-two" }],
        page: { limit: 1000, nextCursor: null },
        summary: { total: 2 }
      })
      .mockResolvedValueOnce({
        items: [{ reviewId: "review-one" }],
        page: { limit: 1000, nextCursor: { requestedAt: "2026-07-10T02:00:00.000Z", reviewId: "review-one" } },
        summary: { total: 2 }
      })
      .mockResolvedValueOnce({
        items: [{ reviewId: "review-two" }],
        page: { limit: 1000, nextCursor: null },
        summary: { total: 2 }
      });

    const rows = await loadAllDataConnectionMirroredDatasetRows({
      projectId: "project-one",
      sourceId: "source-one",
      active: true
    });
    const checkpoints = await loadAllDataConnectionSourceMirrorCheckpoints({
      projectId: "project-one",
      sourceId: "source-one"
    });
    const reviews = await loadAllDataConnectionMirrorSchemaReviews({
      projectId: "project-one",
      sourceId: "source-one"
    });

    expect(rows.items.map((row) => row.rowId)).toEqual(["row-one", "row-two"]);
    expect(checkpoints.items.map((checkpoint) => checkpoint.checkpointId)).toEqual(["checkpoint-one", "checkpoint-two"]);
    expect(reviews.items.map((review) => review.reviewId)).toEqual(["review-one", "review-two"]);
    expect(apiGetMock).toHaveBeenNthCalledWith(2,
      "/api/data-connection/mirrored-dataset/rows?sourceId=source-one&active=true&cursorUpdatedAt=2026-07-10T00%3A00%3A00.000Z&cursorRowId=row-one&limit=1000&projectId=project-one"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(4,
      "/api/data-connection/source-mirror-checkpoints?sourceId=source-one&cursorDueAt=2026-07-10T01%3A00%3A00.000Z&cursorCheckpointId=checkpoint-one&limit=1000&projectId=project-one"
    );
    expect(apiGetMock).toHaveBeenNthCalledWith(6,
      "/api/data-connection/mirror-schema-reviews?sourceId=source-one&cursorReviewRequestedAt=2026-07-10T02%3A00%3A00.000Z&cursorReviewId=review-one&limit=1000&projectId=project-one"
    );
  });

  it("rejects incomplete mirror evidence pagination instead of exposing partial UI data", async () => {
    apiGetMock.mockResolvedValueOnce({
      items: [{ rowId: "row-one" }],
      page: { limit: 1000, nextCursor: null },
      summary: { total: 2, active: 2, deleted: 0 }
    });

    await expect(loadAllDataConnectionMirroredDatasetRows({
      projectId: "project-one",
      sourceId: "source-one",
      active: true
    })).rejects.toThrow("loaded 1 of 2 rows");
  });

  it("routes mirror schema review decisions through the project-scoped decision endpoint", async () => {
    apiPostMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_mirror_schema_review" });

    await decideDataConnectionMirrorSchemaReview({
      projectId: "demo-manufacturing-ops",
      reviewId: "mirror-schema-review:parts changed",
      decision: "approved",
      reason: "schema accepted for publication"
    });

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/mirror-schema-reviews/mirror-schema-review%3Aparts%20changed/decision?projectId=demo-manufacturing-ops",
      {
        decision: "approved",
        reason: "schema accepted for publication"
      }
    );
  });

  it("routes source credential list and rotate through project-scoped endpoints", async () => {
    apiGetMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_source_credentials", credentials: [] });
    apiPostMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_source_credential_rotate" });

    await loadDataConnectionSourceCredentials("demo-manufacturing-ops");
    await rotateDataConnectionSourceCredential({
      projectId: "demo-manufacturing-ops",
      sourceId: "source-postgres",
      value: "secret-password",
      label: "PostgreSQL source credential",
      rotationIntervalDays: 60
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/source-credentials?projectId=demo-manufacturing-ops"
    );
    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/source-credentials/rotate?projectId=demo-manufacturing-ops",
      {
        sourceId: "source-postgres",
        value: "secret-password",
        label: "PostgreSQL source credential",
        rotationIntervalDays: 60
      }
    );
  });

  it("routes governed writeback planning through the project-scoped writeback endpoint", async () => {
    apiPostMock.mockResolvedValueOnce({ ok: true, kind: "data_connection_writeback" });

    await requestDataConnectionWriteBackPlan({
      currentValue: "Recovered requirement",
      fieldName: "Name",
      objectRef: "tracker:4322",
      projectId: "demo-manufacturing-ops",
      recordId: "1518",
      sourceTypeId: "codebeamer-rest",
      value: "Updated requirement",
      justification: "test dry-run"
    });

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/writeback?projectId=demo-manufacturing-ops",
      {
        sourceTypeId: "codebeamer-rest",
        objectRef: "tracker:4322",
        action: "update",
        dryRun: true,
        records: [{
          recordId: "1518",
          currentFields: {
            Name: "Recovered requirement"
          },
          fields: {
            Name: "Updated requirement"
          }
        }],
        justification: "test dry-run"
      }
    );
  });

  it("routes writeback proposal review and execution through project-scoped endpoints", async () => {
    apiGetMock.mockResolvedValueOnce({
      ok: true,
      kind: "data_connection_writeback_proposals",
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
    apiPostMock
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_writeback_proposal" })
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_writeback_proposal_execution" })
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_writeback_proposal" })
      .mockResolvedValueOnce({ ok: true, kind: "data_connection_writeback_proposal_drain" })
      .mockResolvedValueOnce({ ok: true, kind: "platform_projection_worker_drain" });

    await loadDataConnectionWriteBackProposals("demo-manufacturing-ops", 12);
    await decideDataConnectionWriteBackProposal({
      decision: "approve",
      projectId: "demo-manufacturing-ops",
      proposalId: "dcwb-operation-writeback",
      reason: "reviewed",
      changeTicket: "CHG-42"
    });
    await executeDataConnectionWriteBackProposal({
      projectId: "demo-manufacturing-ops",
      proposalId: "dcwb-operation-writeback",
      reason: "approved"
    });
    await reconcileDataConnectionWriteBackProposalRevision({
      fieldResolutions: [{
        recordId: "1518",
        field: "Name",
        action: "accept_current",
        currentValue: "Current title",
        proposedValue: "Proposed title"
      }],
      projectId: "demo-manufacturing-ops",
      proposalId: "dcwb-operation-writeback",
      reason: "accept current revision"
    });
    await drainDataConnectionWriteBackProposals({
      projectId: "demo-manufacturing-ops",
      limit: 5,
      reason: "scheduled drain"
    });
    await drainDataConnectionWriteBackProjectionWorker({
      maxBatchesPerWorker: 1
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/data-connection/writeback/proposals?limit=12&projectId=demo-manufacturing-ops"
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      1,
      "/api/data-connection/writeback/proposals/dcwb-operation-writeback/approve?projectId=demo-manufacturing-ops",
      {
        reason: "reviewed",
        changeTicket: "CHG-42"
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      2,
      "/api/data-connection/writeback/proposals/dcwb-operation-writeback/execute?projectId=demo-manufacturing-ops",
      { reason: "approved" }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      3,
      "/api/data-connection/writeback/proposals/dcwb-operation-writeback/reconcile?projectId=demo-manufacturing-ops",
      {
        reason: "accept current revision",
        fieldResolutions: [{
          recordId: "1518",
          field: "Name",
          action: "accept_current",
          currentValue: "Current title",
          proposedValue: "Proposed title"
        }]
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      4,
      "/api/data-connection/writeback/proposals/drain?projectId=demo-manufacturing-ops",
      {
        limit: 5,
        autoReconcileRevisionConflicts: true,
        reason: "scheduled drain"
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      5,
      "/api/runtime/projections/drain",
      { maxBatchesPerWorker: 1 }
    );
  });

  it("routes governed write proposals through project-scoped proposal endpoints", async () => {
    apiGetMock
      .mockResolvedValueOnce({ proposals: [] })
      .mockResolvedValueOnce({ ok: true, kind: "write_execution_outbox", outbox: [] });
    apiPostMock
      .mockResolvedValueOnce({ proposal: { proposalId: "proposal-windchill" } })
      .mockResolvedValueOnce({ proposalId: "proposal-windchill", ok: true })
      .mockResolvedValueOnce({ proposalId: "proposal-windchill", ok: false, executed: false })
      .mockResolvedValueOnce({ ok: true, kind: "write_execution_outbox_drain", outbox: [] })
      .mockResolvedValueOnce({ ok: true, kind: "write_execution_outbox_retry" })
      .mockResolvedValueOnce({ ok: true, kind: "write_execution_revert" });

    await loadGovernedWriteProposals("demo-manufacturing-ops", 9);
    await loadGovernedWriteExecutionOutbox("demo-manufacturing-ops", 7);
    await approveGovernedWriteProposal({
      projectId: "demo-manufacturing-ops",
      proposalId: "proposal-windchill",
      approvalSecret: "review-secret",
      comment: "approved by reviewer"
    });
    await dryRunGovernedWriteProposal({
      projectId: "demo-manufacturing-ops",
      proposalId: "proposal-windchill"
    });
    await executeGovernedWriteProposal({
      projectId: "demo-manufacturing-ops",
      proposalId: "proposal-windchill",
      approvalSecret: "review-secret",
      confirmRealWrite: true
    });
    await drainGovernedWriteExecutionOutbox({
      projectId: "demo-manufacturing-ops",
      limit: 5,
      force: true
    });
    await retryGovernedWriteExecutionOutbox({
      projectId: "demo-manufacturing-ops",
      outboxId: "outbox-windchill",
      reason: "reviewed",
      externalReviewConfirmed: true
    });
    await revertGovernedWriteExecutionOutbox({
      projectId: "demo-manufacturing-ops",
      outboxId: "outbox-windchill",
      reason: "submitted by mistake"
    });

    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/proposals?limit=9&projectId=demo-manufacturing-ops"
    );
    expect(apiGetMock).toHaveBeenCalledWith(
      "/api/proposals/execution-outbox?limit=7&projectId=demo-manufacturing-ops"
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      1,
      "/api/proposals/proposal-windchill/approve?projectId=demo-manufacturing-ops",
      {
        approvalSecret: "review-secret",
        comment: "approved by reviewer"
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      2,
      "/api/proposals/proposal-windchill/dry-run?projectId=demo-manufacturing-ops",
      {}
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      3,
      "/api/proposals/proposal-windchill/execute?projectId=demo-manufacturing-ops",
      {
        approvalSecret: "review-secret",
        confirmRealWrite: true
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      4,
      "/api/proposals/execution-outbox/drain?projectId=demo-manufacturing-ops",
      {
        force: true,
        limit: 5
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      5,
      "/api/proposals/execution-outbox/outbox-windchill/retry?projectId=demo-manufacturing-ops",
      {
        reason: "reviewed",
        externalReviewConfirmed: true
      }
    );
    expect(apiPostMock).toHaveBeenNthCalledWith(
      6,
      "/api/proposals/execution-outbox/outbox-windchill/revert?projectId=demo-manufacturing-ops",
      {
        attestation: "revert_as_current_principal",
        reason: "submitted by mistake"
      }
    );
  });
});
