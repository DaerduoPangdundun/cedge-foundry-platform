import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { PlatformAssetGraphResponse } from "#shared/asset-graph";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { PlatformPrincipalResponse } from "#shared/identity";
import type {
  PlatformSearchDiagnosticsResponse,
  PlatformSearchResponse,
  PlatformSystemSummaryResponse,
  RuntimePluginsResponse
} from "#shared/runtime";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import type { PlatformMaterializationJobRecord } from "../core/persistence/platform_materialization_persistence.js";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import { PLATFORM_SERVICE_CAPABILITIES } from "../core/runtime/runtime_capabilities.js";
import type {
  PlatformAssetGraphService,
  PlatformIdentityService,
  PlatformSystemService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type {
  PlatformPersistenceRecordQuery,
  PlatformPersistenceTransactionQuery
} from "../core/persistence/platform_persistence_primitives.js";
import {
  appendPlatformDatasetKernelProjectionTestEntry
} from "../core/persistence/platform_dataset_kernel_projection_test_support.js";
import {
  platformDatasetKernelProjectionLedgerWriteOperations
} from "../core/persistence/platform_dataset_kernel_projection_write_operations.js";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE
} from "../core/persistence/platform_dataset_kernel_repair_receipt.js";
import {
  createMemoryPlatformPersistence
} from "../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformMaterializationWorkerService } from "../core/persistence/platform_materialization_worker.js";
import type { PlatformProjectionScheduler } from "../core/persistence/platform_projection_scheduler.js";
import type { PlatformProjectionWorkerService } from "../core/persistence/platform_projection_workers.js";
import type { PlatformAgentJobScheduler } from "../platform/agents/platform_agent_job_scheduler.js";
import type {
  PlatformAgentSessionCleanupScheduler
} from "../platform/agents/platform_agent_session_cleanup_scheduler.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import type { PlatformActorLike } from "../platform/identity/platform_principal.js";
import type {
  PlatformProjectRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import { handleAssetGraphRoutes } from "./asset_graph.js";
import { handleIdentityRoutes } from "./identity.js";
import { handlePersistenceRoutes } from "./persistence.js";
import { handleProjectionRoutes } from "./projections.js";
import { handleAgentJobSchedulerRoutes } from "./agent_job_scheduler.js";
import { handleAgentSessionCleanupSchedulerRoutes } from "./agent_session_cleanup_scheduler.js";
import { handleRuntimeRoutes } from "./runtime.js";
import { handleSystemRoutes } from "./system.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

describe("internal platform route security", () => {
  it("keeps only health public and protects system summary/search diagnostics/sessions", async () => {
    const searchScopes: unknown[] = [];
    const system = systemService((scope) => searchScopes.push(scope));

    await withApi(
      (request, response, url) => handleSystemRoutes(request, response, url, { system }),
      async ({ request }) => {
        const health = await request("/api/health");
        assert.equal(health.status, 200);

        const summary = await request("/api/summary");
        assert.equal(summary.status, 401);
        assert.equal(summary.body.error, "authentication required");
      }
    );

    await withApi(
      (request, response, url) => handleSystemRoutes(request, response, url, {
        system,
        auth: authService(authUser("reader")),
        projects: projectService("reader")
      }),
      async ({ request }) => {
        let search = await request("/api/search?q=project");
        assert.equal(search.status, 400);
        assert.equal(search.body.error, "system search access requires projectId");

        search = await request("/api/search?q=project&projectId=project-one");
        assert.equal(search.status, 200);

        const diagnostics = await request("/api/search/diagnostics?q=project");
        assert.equal(diagnostics.status, 403);
        assert.equal(diagnostics.body.error, "search diagnostics requires platform admin permission");

        const lifecycle = await request("/api/runtime/lifecycle-events");
        assert.equal(lifecycle.status, 403);
        assert.equal(lifecycle.body.error, "runtime lifecycle history requires platform admin permission");

        const runtimeDiagnostics = await request("/api/runtime/diagnostics");
        assert.equal(runtimeDiagnostics.status, 403);
        assert.equal(runtimeDiagnostics.body.error, "runtime diagnostics requires platform admin permission");

        const diagnosticAlerts = await request("/api/runtime/diagnostic-alerts");
        assert.equal(diagnosticAlerts.status, 403);
        assert.equal(diagnosticAlerts.body.error, "runtime diagnostic alert history requires platform admin permission");

        const dependencies = await request("/api/runtime/dependencies");
        assert.equal(dependencies.status, 403);
        assert.equal(dependencies.body.error, "runtime dependency health requires platform admin permission");

        const dependencyMonitor = await request("/api/runtime/dependency-monitor");
        assert.equal(dependencyMonitor.status, 403);
        assert.equal(dependencyMonitor.body.error, "runtime dependency monitor status requires platform admin permission");

        const dependencyAlerts = await request("/api/runtime/dependency-alerts");
        assert.equal(dependencyAlerts.status, 403);
        assert.equal(dependencyAlerts.body.error, "runtime dependency alert history requires platform admin permission");
      }
    );

    await withApi(
      (request, response, url) => handleSystemRoutes(request, response, url, {
        system,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN])),
        projects: projectService("admin")
      }),
      async ({ request }) => {
        let diagnostics = await request("/api/search/diagnostics?q=project");
        assert.equal(diagnostics.status, 400);
        assert.equal(diagnostics.body.error, "system search diagnostics access requires projectId");

        diagnostics = await request("/api/search/diagnostics?q=project&projectId=project-one");
        assert.equal(diagnostics.status, 200);

        const sessions = await request("/api/sessions");
        assert.equal(sessions.status, 200);

        const lifecycle = await request("/api/runtime/lifecycle-events?limit=10");
        assert.equal(lifecycle.status, 200);
        assert.equal(lifecycle.body.kind, "platform_runtime_lifecycle_events");

        const runtimeDiagnostics = await request("/api/runtime/diagnostics?limit=10");
        assert.equal(runtimeDiagnostics.status, 200);
        assert.equal(runtimeDiagnostics.body.kind, "platform_runtime_diagnostics");

        const diagnosticAlerts = await request("/api/runtime/diagnostic-alerts?limit=10");
        assert.equal(diagnosticAlerts.status, 200);
        assert.equal(diagnosticAlerts.body.kind, "platform_runtime_diagnostic_alert_events");

        const dependencies = await request("/api/runtime/dependencies");
        assert.equal(dependencies.status, 200);
        assert.equal(dependencies.body.kind, "platform_runtime_dependency_health");

        const dependencyMonitor = await request("/api/runtime/dependency-monitor");
        assert.equal(dependencyMonitor.status, 200);
        assert.equal(dependencyMonitor.body.kind, "platform_runtime_dependency_monitor_status");

        const dependencyAlerts = await request("/api/runtime/dependency-alerts?limit=10");
        assert.equal(dependencyAlerts.status, 200);
        assert.equal(dependencyAlerts.body.kind, "platform_runtime_dependency_alert_events");
      }
    );
    assert.deepEqual(searchScopes.map((scope) => (scope as JsonObject).projectId), ["project-one", "project-one"]);
    assert.deepEqual(searchScopes.map((scope) => (scope as JsonObject).actor), ["reader", "admin"]);
  });

  it("requires verified sessions for runtime metadata", async () => {
    await withApi(
      (request, response, url) => handleRuntimeRoutes(request, response, url, runtimeContext()),
      async ({ request }) => {
        const runtime = await request("/api/runtime");
        assert.equal(runtime.status, 401);
        assert.equal(runtime.body.error, "authentication required");
      }
    );

    await withApi(
      (request, response, url) => handleRuntimeRoutes(request, response, url, runtimeContext(authService(authUser("reader")))),
      async ({ request }) => {
        const runtime = await request("/api/runtime");
        assert.equal(runtime.status, 200);
        assert.equal(runtime.body.kind, "platform_runtime");

        let response = await request("/api/runtime/presets");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "runtime presets require platform admin permission");

        response = await request("/api/runtime/plugins");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "runtime plugins require platform admin permission");
      }
    );

    await withApi(
      (request, response, url) => handleRuntimeRoutes(
        request,
        response,
        url,
        runtimeContext(authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN])))
      ),
      async ({ request }) => {
        let response = await request("/api/runtime/presets");
        assert.equal(response.status, 200);
        assert.equal(response.body.ok, true);

        response = await request("/api/runtime/plugins");
        assert.equal(response.status, 200);
        assert.equal(response.body.ok, true);
        const pluginsBody = response.body as unknown as RuntimePluginsResponse;
        assert.equal(pluginsBody.storage?.readSurface?.surfaceId, "runtime.plugins");
        assert.equal(pluginsBody.storage?.readSurface?.readerId, "platform-runtime.plugins");
        assert.equal(pluginsBody.storage?.registrySource, "test");
        assert.equal(pluginsBody.storage?.configuredPluginCount, 0);
        assert.equal(pluginsBody.storage?.loadedPluginCount, 0);

        response = await request("/api/runtime/capabilities");
        assert.equal(response.status, 200);
        assert.equal(response.body.ok, true);
        assert.equal(response.body.businessCapabilityValidation, undefined);
      }
    );
  });

  it("requires project scope for runtime capability validation", async () => {
    const dataConnectionScopes: unknown[] = [];
    await withApi(
      (request, response, url) => handleRuntimeRoutes(
        request,
        response,
        url,
        runtimeContext(authService(authUser("reader")), {
          projects: projectService("reader"),
          dataConnectionScopes,
          capabilities: PLATFORM_SERVICE_CAPABILITIES
        })
      ),
      async ({ request }) => {
        let response = await request("/api/runtime/capabilities");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "platform runtime capabilities require platform admin permission");

        response = await request("/api/runtime/capabilities?projectId=project-one");
        assert.equal(response.status, 200);
        const agentsCapability = (response.body.capabilities as Array<{
          id: string;
          readiness?: { status?: string; domains?: Array<{ id: string; status?: string }> };
        }>).find((capability) => capability.id === "core.agents");
        assert.equal(agentsCapability?.readiness?.status, "partial");
        assert.equal(agentsCapability?.readiness?.domains?.some((domain) =>
          domain.id === "ontology_native" && domain.status === "ready"
        ), true);
        assert.equal(agentsCapability?.readiness?.domains?.some((domain) =>
          domain.id === "high_intensity_runtime" && domain.status === "partial"
        ), true);
        assert.equal(response.body.businessCapabilityValidation, undefined);
        assert.deepEqual(dataConnectionScopes, []);

        response = await request("/api/runtime/capabilities?projectId=project-one&includeValidation=true");
        assert.equal(response.status, 200);
        assert.equal(typeof (response.body as {
          businessCapabilityValidation?: { generatedAt?: unknown };
        }).businessCapabilityValidation?.generatedAt, "string");
        assert.deepEqual(dataConnectionScopes.map((scope) => (scope as JsonObject).projectId), ["project-one"]);
        assert.deepEqual(dataConnectionScopes.map((scope) => (scope as JsonObject).actor), ["reader"]);

        response = await request("/api/runtime/business-capabilities/validation");
        assert.equal(response.status, 400);
        assert.equal(response.body.error, "runtime capability validation access requires projectId");
      }
    );
  });


  it("requires platform admin before exposing persistence internals", async () => {
    const materializationWrites: Array<{
      namespace: string;
      job: PlatformMaterializationJobRecord;
      tenant?: PlatformTenantScope;
    }> = [];
    const datasetKernelQueries: Array<{ kind: "records" | "transactions"; query: JsonObject }> = [];
    const projectionHealthQueries: JsonObject[] = [];
    const persistence = persistenceService(materializationWrites, datasetKernelQueries, projectionHealthQueries);
    const materializationWorker = materializationWorkerService();
    const scaleEvidenceOutputDir = await mkdtemp(join(tmpdir(), "foundry-scale-evidence-route-"));
    const scaleSnapshotOutputDir = await mkdtemp(join(tmpdir(), "foundry-scale-snapshot-route-"));
    await writeFile(join(scaleEvidenceOutputDir, "latest.json"), JSON.stringify({
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T01:00:00.000Z",
      runManifest: { profile: "multi-hour" },
      summary: {
        status: "ok",
        queryPlanOkSnapshots: 36,
        queryPlanAttentionSnapshots: 0,
        queryPlanCriticalSnapshots: 0,
        benchmarkOkSnapshots: 36,
        benchmarkAttentionSnapshots: 0,
        benchmarkCriticalSnapshots: 0,
        archiveProbeFamilies: 15,
        archiveProbeExportedRows: 75000,
        archiveProbeResidualRows: 0
      }
    }));
    await writeFile(join(scaleSnapshotOutputDir, "latest.json"), JSON.stringify({
      checkedAt: "2026-06-20T01:30:00.000Z",
      summary: {
        status: "ok",
        plannedChecks: 12,
        attentionChecks: 0,
        criticalChecks: 0
      }
    }));

    try {
      await withApi(
        (request, response, url) => handlePersistenceRoutes(request, response, url, { persistence }),
        async ({ request }) => {
          let response = await request("/api/runtime/persistence");
          assert.equal(response.status, 401);
          assert.equal(response.body.error, "authentication required");

          response = await request("/api/runtime/persistence/dataset-kernel");
          assert.equal(response.status, 401);
          assert.equal(response.body.error, "authentication required");
        }
      );

      await withApi(
        (request, response, url) => handlePersistenceRoutes(request, response, url, {
          persistence,
          materializationWorker,
          auth: authService(authUser("reader"))
        }),
        async ({ request }) => {
        let response = await request("/api/runtime/persistence/summary");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence summary requires platform admin permission");

        response = await request("/api/runtime/persistence/projections");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence projection health requires platform admin permission");

        response = await request("/api/runtime/persistence/dataset-kernel");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence DatasetKernel inventory requires platform admin permission");

        response = await request("/api/runtime/persistence/dataset-kernel/repairs/dispatch", {
          method: "POST",
          body: {}
        });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence DatasetKernel repair dispatch requires platform admin permission");

        response = await request("/api/runtime/persistence/dataset-kernel/repairs/reviews/lifecycle", {
          method: "POST",
          body: { reviewId: "dataset-kernel-review:one", action: "claim" }
        });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence DatasetKernel repair review lifecycle requires platform admin permission");

        response = await request("/api/runtime/persistence/materializations");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence materialization jobs require platform admin permission");

        response = await request("/api/runtime/persistence/projections/rebuild", {
          method: "POST",
          body: { projectionId: "object-index" }
        });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence projection rebuild requires platform admin permission");

        response = await request("/api/runtime/persistence/projections/compact", {
          method: "POST",
          body: { projectionId: "workflow-lineage" }
        });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence projection compact requires platform admin permission");

        response = await request("/api/runtime/persistence/project-resources/compact", {
          method: "POST",
          body: { projectId: "project-one", resourceId: "resource-one" }
        });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence project resource compaction requires platform admin permission");

        response = await request("/api/runtime/persistence/materializations/worker/run", {
          method: "POST",
          body: {}
        });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "persistence materialization worker run requires platform admin permission");
        }
      );

      await withApi(
        (request, response, url) => handlePersistenceRoutes(request, response, url, {
          persistence,
          materializationWorker,
          auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN], {
            organizationId: "org-admin",
            defaultSpaceId: "space-admin"
          })),
          scaleEvidenceOutputDir,
          scaleSnapshotOutputDir,
          scaleEvidenceNow: "2026-06-20T02:00:00.000Z"
        }),
        async ({ request }) => {
        let response = await request("/api/runtime/persistence/summary");
        assert.equal(response.status, 200);
        assert.equal(response.body.ok, true);
        const scaleEvidence = response.body.scaleEvidence as JsonObject;
        assert.equal(scaleEvidence.kind, "platform_persistence_scale_evidence_status");
        assert.equal(scaleEvidence.status, "ok");
        assert.equal(scaleEvidence.requiredCompletedFreshnessStatus, "fresh");
        assert.equal(scaleEvidence.requiredCompletedRunProfile, "multi-hour");
        assert.equal(scaleEvidence.requiredCompletedRunStatus, "ok");
        assert.equal(scaleEvidence.requiredCompletedProfileContractStatus, "ok");
        assert.equal(scaleEvidence.requiredCompletedActualEvidenceContractStatus, "ok");
        assert.equal((scaleEvidence.latest as JsonObject).queryPlanOkSnapshots, 36);

        response = await request("/api/runtime/persistence/projections?namespace=foundry&area=config&stream=workspace&projectionId=projection-one&limit=25");
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "platform_persistence_projection_health");
        assert.deepEqual(projectionHealthQueries[0], {
          namespace: "foundry",
          area: "config",
          stream: "workspace",
          projectionId: "projection-one",
          limit: 25
        });

        response = await request("/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&publishLimit=5");
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "platform_dataset_kernel_runtime_inventory");
        assert.equal(response.body.namespace, "foundry-platform");
        assert.deepEqual(response.body.tenant, { organizationId: "org-admin", spaceId: "space-admin" });
        assert.equal((response.body.publishInventory as JsonObject).status, "empty");
        assert.equal(((response.body.repairReceiptInventory as JsonObject).reviewLifecycleInventory as JsonObject).kind, "platform_dataset_kernel_repair_review_lifecycle_inventory");
        assert.deepEqual(datasetKernelQueries.map(({ kind, query }) => [
          kind,
          query.namespace,
          query.area,
          query.recordType ?? query.stream,
          query.limit,
          query.organizationId,
          query.spaceId
        ]), [
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.primitive.dataset_transaction", 100, "org-admin", "space-admin"],
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.primitive.row_event", 100, "org-admin", "space-admin"],
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.primitive.active_view", 100, "org-admin", "space-admin"],
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.primitive.schema_governance", 100, "org-admin", "space-admin"],
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.primitive.lineage_contract", 100, "org-admin", "space-admin"],
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.primitive.active_view", 20, "org-admin", "space-admin"],
          ["transactions", "foundry-platform", "dataset-kernel", "write-projections", 5, "org-admin", "space-admin"],
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.repair_dispatch_receipt", 500, "org-admin", "space-admin"],
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.repair_review_lifecycle", 500, "org-admin", "space-admin"],
          ["records", "foundry-platform", "dataset-kernel", "platform_storage_kernel.repair_review_external_reference", 500, "org-admin", "space-admin"]
        ]);

        response = await request("/api/runtime/persistence/materializations");
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "platform_materialization_jobs");

        response = await request("/api/runtime/persistence/projections/rebuild", {
          method: "POST",
          body: {
            projectionId: "workflow-lineage",
            projectId: "project-one",
            priority: 7,
            reason: "manual rebuild from persistence console"
          }
        });
        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_projection_rebuild_job");
        assert.equal(materializationWrites.length, 1);
        assert.equal(materializationWrites[0]?.namespace, "foundry");
        assert.equal(materializationWrites[0]?.job.kind, "workflow_lineage_rebuild");
        assert.equal(materializationWrites[0]?.job.target.projectId, "project-one");
        assert.equal(materializationWrites[0]?.job.priority, 7);

        response = await request("/api/runtime/persistence/projections/rebuild", {
          method: "POST",
          body: {
            projectionId: "resource-summary",
            priority: 6,
            reason: "manual resource summary rebuild from persistence console"
          }
        });
        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_projection_rebuild_job");
        assert.equal(materializationWrites.length, 2);
        assert.equal(materializationWrites[1]?.namespace, "foundry");
        assert.equal(materializationWrites[1]?.job.kind, "resource_summary_rebuild");
        assert.equal(materializationWrites[1]?.job.target.kind, "resource_summary");
        assert.equal(materializationWrites[1]?.job.target.projectionId, "resource-summary");
        assert.equal(materializationWrites[1]?.job.priority, 6);

        response = await request("/api/runtime/persistence/projections/rebuild", {
          method: "POST",
          body: {
            projectionId: "global-search",
            priority: 5,
            reason: "manual global search rebuild from persistence console"
          }
        });
        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_projection_rebuild_job");
        assert.equal(materializationWrites.length, 3);
        assert.equal(materializationWrites[2]?.namespace, "foundry");
        assert.equal(materializationWrites[2]?.job.kind, "global_search_rebuild");
        assert.equal(materializationWrites[2]?.job.target.kind, "global_search");
        assert.equal(materializationWrites[2]?.job.target.projectionId, "global-search");
        assert.equal(materializationWrites[2]?.job.priority, 5);

        response = await request("/api/runtime/persistence/projections/rebuild", {
          method: "POST",
          body: {
            projectionId: "global-search",
            projectId: "project-one"
          }
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.error, "global-search projection rebuild does not accept project or runtime scope");
        assert.equal(materializationWrites.length, 3);

        response = await request("/api/runtime/persistence/projections/compact", {
          method: "POST",
          body: {
            projectionId: "object-index",
            priority: 4,
            reason: "manual object index compact from persistence console"
          }
        });
        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_projection_compaction_job");
        assert.equal(materializationWrites.length, 4);
        assert.equal(materializationWrites[3]?.namespace, "foundry");
        assert.equal(materializationWrites[3]?.job.kind, "object_index_compaction");
        assert.equal(materializationWrites[3]?.job.target.kind, "projection");
        assert.equal(materializationWrites[3]?.job.target.projectionId, "object-index");
        assert.equal(materializationWrites[3]?.job.target.projectId, undefined);
        assert.equal(materializationWrites[3]?.job.priority, 4);

        response = await request("/api/runtime/persistence/projections/compact", {
          method: "POST",
          body: {
            projectionId: "object-index",
            projectId: "project-one"
          }
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.error, "object-index projection compaction does not accept project or resource scope");
        assert.equal(materializationWrites.length, 4);

        response = await request("/api/runtime/persistence/projections/compact", {
          method: "POST",
          body: {
            projectionId: "resource-summary",
            priority: 3,
            reason: "manual resource summary compact from persistence console"
          }
        });
        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_projection_compaction_job");
        assert.equal(materializationWrites.length, 5);
        assert.equal(materializationWrites[4]?.namespace, "foundry");
        assert.equal(materializationWrites[4]?.job.kind, "resource_summary_compaction");
        assert.equal(materializationWrites[4]?.job.target.kind, "resource_summary");
        assert.equal(materializationWrites[4]?.job.target.projectionId, "resource-summary");
        assert.equal(materializationWrites[4]?.job.priority, 3);

        response = await request("/api/runtime/persistence/projections/compact", {
          method: "POST",
          body: {
            projectionId: "resource-summary",
            projectId: "project-one"
          }
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.error, "resource-summary projection compaction does not accept project or resource scope");
        assert.equal(materializationWrites.length, 5);

        response = await request("/api/runtime/persistence/projections/compact", {
          method: "POST",
          body: {
            projectionId: "global-search",
            priority: 2,
            reason: "manual global search compact from persistence console"
          }
        });
        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_projection_compaction_job");
        assert.equal(materializationWrites.length, 6);
        assert.equal(materializationWrites[5]?.namespace, "foundry");
        assert.equal(materializationWrites[5]?.job.kind, "global_search_compaction");
        assert.equal(materializationWrites[5]?.job.target.kind, "global_search");
        assert.equal(materializationWrites[5]?.job.target.projectionId, "global-search");
        assert.equal(materializationWrites[5]?.job.priority, 2);

        response = await request("/api/runtime/persistence/projections/compact", {
          method: "POST",
          body: {
            projectionId: "global-search",
            projectId: "project-one"
          }
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.error, "global-search projection compaction does not accept project or resource scope");
        assert.equal(materializationWrites.length, 6);

        response = await request("/api/runtime/persistence/projections/compact", {
          method: "POST",
          body: {
            projectionId: "workflow-lineage",
            projectId: "project-one",
            priority: 1,
            reason: "manual compact from persistence console"
          }
        });
        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_projection_compaction_job");
        assert.equal(materializationWrites.length, 7);
        assert.equal(materializationWrites[6]?.namespace, "foundry");
        assert.equal(materializationWrites[6]?.job.kind, "workflow_lineage_compaction");
        assert.equal(materializationWrites[6]?.job.target.projectId, "project-one");
        assert.equal(materializationWrites[6]?.job.priority, 1);

        response = await request("/api/runtime/persistence/project-resources/compact", {
          method: "POST",
          body: {
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "dataset",
            priority: 0,
            reason: "manual project resource file compact from persistence console"
          }
        });
        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_project_resource_compaction_job");
        assert.equal(materializationWrites.length, 8);
        assert.equal(materializationWrites[7]?.namespace, "foundry");
        assert.equal(materializationWrites[7]?.job.kind, "project_resource_compaction");
        assert.equal(materializationWrites[7]?.job.target.kind, "project_resource");
        assert.equal(materializationWrites[7]?.job.target.projectId, "project-one");
        assert.equal(materializationWrites[7]?.job.target.resourceId, "resource-one");
        assert.equal(materializationWrites[7]?.job.target.resourceType, "dataset");
        assert.equal(materializationWrites[7]?.job.priority, 0);

        response = await request("/api/runtime/persistence/project-resources/compact", {
          method: "POST",
          body: {
            projectId: "project-one"
          }
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.error, "invalid request body");
        assert.equal(materializationWrites.length, 8);

        response = await request("/api/runtime/persistence/materializations?status=queued");
        assert.equal(response.status, 200);
        assert.equal((response.body.summary as JsonObject).jobs, 8);

        response = await request("/api/runtime/persistence/materializations/worker/run", {
          method: "POST",
          body: { namespace: "foundry", workerId: "route-worker" }
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "platform_materialization_worker_run");
        assert.equal(response.body.status, "empty");
        }
      );
    } finally {
      await rm(scaleEvidenceOutputDir, { recursive: true, force: true });
      await rm(scaleSnapshotOutputDir, { recursive: true, force: true });
    }
  });

  it("keeps DatasetKernel runtime inventory isolated to the admin tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "foundry-platform";
    const adminProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-admin",
      generatedAt: "2026-06-23T02:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "admin-doc",
      id: "admin-doc",
      kind: "resource",
      title: "Admin document",
      context: "Admin tenant",
      text: "Admin document"
    }], {
      generatedAt: "2026-06-23T02:00:01.000Z"
    });
    const otherProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-other",
      generatedAt: "2026-06-23T02:05:00.000Z",
      documentCount: 2
    }, [{
      documentId: "other-doc-one",
      id: "other-doc-one",
      kind: "resource",
      title: "Other document one",
      context: "Other tenant",
      text: "Other document one"
    }, {
      documentId: "other-doc-two",
      id: "other-doc-two",
      kind: "resource",
      title: "Other document two",
      context: "Other tenant",
      text: "Other document two"
    }], {
      generatedAt: "2026-06-23T02:05:01.000Z"
    });

    await appendPlatformDatasetKernelProjectionTestEntry(persistence, adminProjection, {
      namespace,
      actor: "admin-worker",
      createdAt: "2026-06-23T02:00:02.000Z",
      organizationId: "org-admin",
      spaceId: "space-admin"
    });
    await appendPlatformDatasetKernelProjectionTestEntry(persistence, otherProjection, {
      namespace,
      actor: "other-worker",
      createdAt: "2026-06-23T02:05:02.000Z",
      organizationId: "org-other",
      spaceId: "space-other"
    });

    await withApi(
      (request, response, url) => handlePersistenceRoutes(request, response, url, {
        persistence,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN], {
          organizationId: "org-admin",
          defaultSpaceId: "space-admin"
        }))
      }),
      async ({ request }) => {
        const response = await request(
          "/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&primitiveLimit=20&activeViewLimit=5&publishLimit=5"
        );
        const primitiveCounts = response.body.primitiveCounts as JsonObject;
        const activeViews = response.body.activeViews as JsonObject[];
        const publishInventory = response.body.publishInventory as JsonObject;
        const repairReceiptInventory = response.body.repairReceiptInventory as JsonObject;
        const publishItems = publishInventory.items as JsonObject[];

        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "platform_dataset_kernel_runtime_inventory");
        assert.deepEqual(response.body.tenant, { organizationId: "org-admin", spaceId: "space-admin" });
        assert.deepEqual(primitiveCounts, {
          dataset_transaction: 1,
          row_event: 1,
          active_view: 1,
          schema_governance: 1,
          lineage_contract: 1
        });
        assert.equal(response.body.activeViewCount, 1);
        assert.equal(activeViews.length, 1);
        assert.equal(activeViews[0]?.datasetId, "global-search");
        assert.equal(activeViews[0]?.transactionId, "global-search-admin");
        assert.equal(activeViews[0]?.rowCount, 1);
        assert.equal(publishInventory.status, "ready");
        assert.equal(publishInventory.itemCount, 1);
        assert.deepEqual(publishInventory.providerCounts, { global_search: 1 });
        assert.equal(publishItems[0]?.transactionId, "global-search-admin");
        assert.equal(publishItems[0]?.governedStatus, "ready");
        assert.equal(publishItems[0]?.rowEventCount, 1);
        assert.equal(repairReceiptInventory.kind, "platform_dataset_kernel_repair_dispatch_receipt_inventory");
        assert.equal(repairReceiptInventory.receiptCount, 0);
      }
    );
  });

  it("dispatches tenant-scoped DatasetKernel repair intents into materialization jobs", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "foundry-platform";
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-dispatch",
      generatedAt: "2026-06-23T03:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "global-search-dispatch-doc",
      id: "global-search-dispatch-doc",
      kind: "resource",
      title: "Dispatch document",
      context: "Storage repair",
      text: "Dispatch document Storage repair"
    }], {
      generatedAt: "2026-06-23T03:00:01.000Z"
    });
    assert.ok(writeProjection);
    await persistence.writeBatch(
      platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
        namespace,
        actor: "admin-worker",
        createdAt: "2026-06-23T03:00:02.000Z",
        organizationId: "org-admin",
        spaceId: "space-admin"
      }).filter((operation) =>
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.active_view"
      )
    );

    await withApi(
      (request, response, url) => handlePersistenceRoutes(request, response, url, {
        persistence,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN], {
          organizationId: "org-admin",
          defaultSpaceId: "space-admin"
        }))
      }),
      async ({ request }) => {
        const response = await request("/api/runtime/persistence/dataset-kernel/repairs/dispatch", {
          method: "POST",
          body: {
            namespace,
            publishLimit: 5
          }
        });
        const repairDispatchPlan = response.body.repairDispatchPlan as JsonObject;
        const repairReceiptInventory = response.body.repairReceiptInventory as JsonObject;
        const repairDispatchManualReviewDocket = repairDispatchPlan.manualReviewDocket as JsonObject;
        const dispatches = repairDispatchPlan.dispatches as JsonObject[];
        const execution = repairDispatchPlan.execution as JsonObject;
        const receipts = execution.receipts as JsonObject[];
        const materializations = persistence.materializations;
        assert.ok(materializations);
        const jobs = await materializations.listMaterializationJobs(namespace, {
          organizationId: "org-admin",
          spaceId: "space-admin"
        });
        const receiptRecords = await persistence.listRecords({
          namespace,
          area: "dataset-kernel",
          recordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
          organizationId: "org-admin",
          spaceId: "space-admin",
          limit: 10
        });

        assert.equal(response.status, 202);
        assert.equal(response.body.kind, "platform_dataset_kernel_repair_dispatch_result");
        assert.deepEqual(response.body.tenant, { organizationId: "org-admin", spaceId: "space-admin" });
        assert.equal(repairDispatchPlan.queuedCount, 1);
        assert.equal(repairDispatchPlan.manualReviewCount, 0);
        assert.equal(repairDispatchManualReviewDocket.kind, "platform_dataset_kernel_repair_dispatch_manual_review_docket");
        assert.equal(repairDispatchManualReviewDocket.itemCount, 0);
        assert.equal(execution.kind, "platform_dataset_kernel_repair_dispatch_execution_receipt");
        assert.equal(execution.materializationQueuedCount, 1);
        assert.equal(receipts[0]?.status, "materialization_queued");
        assert.equal(dispatches[0]?.status, "queued");
        assert.equal(dispatches[0]?.action, "refresh_materialization");
        assert.equal(jobs[0]?.kind, "global_search_rebuild");
        assert.equal(jobs[0]?.inputSnapshotId, "global-search-dispatch");
        assert.equal(jobs[0]?.target.kind, "global_search");
        assert.equal(receiptRecords.length, 1);
        assert.equal((receiptRecords[0]?.payload as JsonObject).status, "materialization_queued");
        assert.equal(repairReceiptInventory.kind, "platform_dataset_kernel_repair_dispatch_receipt_inventory");
        assert.equal(repairReceiptInventory.receiptCount, 1);
        assert.equal(repairReceiptInventory.materializationQueuedCount, 1);

        const inventoryResponse = await request(
          "/api/runtime/persistence/dataset-kernel?namespace=foundry-platform&publishLimit=5&repairReceiptLimit=5"
        );
        const persistedReceiptInventory = inventoryResponse.body.repairReceiptInventory as JsonObject;
        const persistedReceipts = persistedReceiptInventory.receipts as JsonObject[];

        assert.equal(inventoryResponse.status, 200);
        assert.equal(persistedReceiptInventory.receiptCount, 1);
        assert.equal(persistedReceiptInventory.materializationQueuedCount, 1);
        assert.equal(persistedReceipts[0]?.status, "materialization_queued");
      }
    );
  });

  it("requires platform admin before operating projection workers", async () => {
    const calls: string[] = [];
    const projections = projectionWorkerService(calls);
    const scheduler = projectionScheduler(calls);

    await withApi(
      (request, response, url) => handleProjectionRoutes(request, response, url, { projections }),
      async ({ request }) => {
        const response = await request("/api/runtime/projections");
        assert.equal(response.status, 401);
        assert.equal(response.body.error, "authentication required");
      }
    );

    await withApi(
      (request, response, url) => handleProjectionRoutes(request, response, url, {
        projections,
        scheduler,
        auth: authService(authUser("reader"))
      }),
      async ({ request }) => {
        const response = await request("/api/runtime/projections/drain", { method: "POST", body: {} });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "projection worker drain requires platform admin permission");

        const schedulerResponse = await request("/api/runtime/projections/scheduler/start", { method: "POST", body: {} });
        assert.equal(schedulerResponse.status, 403);
        assert.equal(schedulerResponse.body.error, "projection scheduler start requires platform admin permission");
      }
    );

    await withApi(
      (request, response, url) => handleProjectionRoutes(request, response, url, {
        projections,
        scheduler,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]))
      }),
      async ({ request }) => {
        let response = await request("/api/runtime/projections");
        assert.equal(response.status, 200);
        assert.equal(response.body.ok, true);
        assert.equal((response.body.workers as unknown[]).length, 1);

        response = await request("/api/runtime/projections/foundry-config-worker/run", { method: "POST", body: {} });
        assert.equal(response.status, 200);
        assert.equal(response.body.status, "completed");

        response = await request("/api/runtime/projections/drain", {
          method: "POST",
          body: { maxBatchesPerWorker: 3 }
        });
        assert.equal(response.status, 200);
        assert.equal((response.body.summary as JsonObject).transactions, 2);

        response = await request("/api/runtime/projections/scheduler");
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, false);

        response = await request("/api/runtime/projections/scheduler/start", { method: "POST", body: {} });
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, true);

        response = await request("/api/runtime/projections/scheduler/run", { method: "POST", body: {} });
        assert.equal(response.status, 200);
        assert.equal(((response.body.result as JsonObject).drain as JsonObject).ok, true);

        response = await request("/api/runtime/projections/scheduler/stop", { method: "POST", body: {} });
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, false);
      }
    );

    assert.deepEqual(calls, [
      "list",
      "run:foundry-config-worker",
      "drain:3",
      "scheduler:status",
      "scheduler:start",
      "scheduler:status",
      "scheduler:runOnce",
      "scheduler:status",
      "scheduler:stop",
      "scheduler:status"
    ]);
  });

  it("requires platform admin before operating the agent job scheduler", async () => {
    const calls: string[] = [];
    const scheduler = agentJobScheduler(calls);

    await withApi(
      (request, response, url) => handleAgentJobSchedulerRoutes(request, response, url, { scheduler }),
      async ({ request }) => {
        const response = await request("/api/runtime/agents/jobs/scheduler");
        assert.equal(response.status, 401);
        assert.equal(response.body.error, "authentication required");
      }
    );

    await withApi(
      (request, response, url) => handleAgentJobSchedulerRoutes(request, response, url, {
        scheduler,
        auth: authService(authUser("reader"))
      }),
      async ({ request }) => {
        const response = await request("/api/runtime/agents/jobs/scheduler/start", { method: "POST", body: {} });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "agent job scheduler start requires platform admin permission");
      }
    );

    await withApi(
      (request, response, url) => handleAgentJobSchedulerRoutes(request, response, url, {
        scheduler,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]))
      }),
      async ({ request }) => {
        let response = await request("/api/runtime/agents/jobs/scheduler");
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, false);

        response = await request("/api/runtime/agents/jobs/scheduler/start", { method: "POST", body: {} });
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, true);

        response = await request("/api/runtime/agents/jobs/scheduler/run", { method: "POST", body: {} });
        assert.equal(response.status, 200);
        assert.equal((response.body.result as JsonObject).status, "completed");

        response = await request("/api/runtime/agents/jobs/scheduler/stop", { method: "POST", body: {} });
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, false);
      }
    );

    assert.deepEqual(calls, [
      "agent-scheduler:status",
      "agent-scheduler:start",
      "agent-scheduler:status",
      "agent-scheduler:runOnce",
      "agent-scheduler:status",
      "agent-scheduler:stop",
      "agent-scheduler:status"
    ]);
  });

  it("requires platform admin before operating the agent session cleanup scheduler", async () => {
    const calls: string[] = [];
    const scheduler = agentSessionCleanupScheduler(calls);

    await withApi(
      (request, response, url) => handleAgentSessionCleanupSchedulerRoutes(request, response, url, { scheduler }),
      async ({ request }) => {
        const response = await request("/api/runtime/agents/sessions/cleanup-scheduler");
        assert.equal(response.status, 401);
        assert.equal(response.body.error, "authentication required");
      }
    );

    await withApi(
      (request, response, url) => handleAgentSessionCleanupSchedulerRoutes(request, response, url, {
        scheduler,
        auth: authService(authUser("reader"))
      }),
      async ({ request }) => {
        const response = await request("/api/runtime/agents/sessions/cleanup-scheduler/start", {
          method: "POST",
          body: {}
        });
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "agent session cleanup scheduler start requires platform admin permission");
      }
    );

    await withApi(
      (request, response, url) => handleAgentSessionCleanupSchedulerRoutes(request, response, url, {
        scheduler,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]))
      }),
      async ({ request }) => {
        let response = await request("/api/runtime/agents/sessions/cleanup-scheduler");
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, false);

        response = await request("/api/runtime/agents/sessions/cleanup-scheduler/start", {
          method: "POST",
          body: {}
        });
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, true);

        response = await request("/api/runtime/agents/sessions/cleanup-scheduler/run", {
          method: "POST",
          body: {}
        });
        assert.equal(response.status, 200);
        assert.equal((response.body.result as JsonObject).status, "completed");

        response = await request("/api/runtime/agents/sessions/cleanup-scheduler/stop", {
          method: "POST",
          body: {}
        });
        assert.equal(response.status, 200);
        assert.equal((response.body.scheduler as JsonObject).started, false);
      }
    );

    assert.deepEqual(calls, [
      "session-cleanup-scheduler:status",
      "session-cleanup-scheduler:start",
      "session-cleanup-scheduler:status",
      "session-cleanup-scheduler:runOnce",
      "session-cleanup-scheduler:status",
      "session-cleanup-scheduler:stop",
      "session-cleanup-scheduler:status"
    ]);
  });

  it("protects identity diagnostics and resolves principals from the verified user", async () => {
    let capturedActor: PlatformActorLike | undefined;
    const identity = identityService((actor) => {
      capturedActor = actor;
    });

    await withApi(
      (request, response, url) => handleIdentityRoutes(request, response, url, { identity }),
      async ({ request }) => {
        const response = await request("/api/runtime/identity");
        assert.equal(response.status, 401);
        assert.equal(response.body.error, "authentication required");
      }
    );

    await withApi(
      (request, response, url) => handleIdentityRoutes(request, response, url, {
        identity,
        auth: authService(authUser("reader"))
      }),
      async ({ request }) => {
        let response = await request("/api/runtime/identity");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "identity status requires platform admin permission");

        response = await request("/api/runtime/principal");
        assert.equal(response.status, 403);
        assert.equal(response.body.error, "principal resolution requires platform admin permission");
      }
    );

    await withApi(
      (request, response, url) => handleIdentityRoutes(request, response, url, {
        identity,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]))
      }),
      async ({ request }) => {
        let response = await request("/api/runtime/identity");
        assert.equal(response.status, 200);
        assert.equal(response.body.kind, "platform_identity_status");

        response = await request("/api/runtime/principal?actor=query-actor", {
          headers: { "X-Platform-Principal": "header-actor" }
        });
        assert.equal(response.status, 200);
        assert.equal(capturedActor?.id, "admin");
        assert.equal(response.body.authenticated, true);
      }
    );
  });

  it("uses the verified session principal for asset graph visibility", async () => {
    let capturedGraphRequest: JsonObject | undefined;
    const assetGraph = assetGraphService((request) => {
      capturedGraphRequest = request as JsonObject;
    });

    await withApi(
      (request, response, url) => handleAssetGraphRoutes(request, response, url, { assetGraph }),
      async ({ request }) => {
        const response = await request("/api/assets/graph");
        assert.equal(response.status, 401);
        assert.equal(response.body.error, "authentication required");
      }
    );

    await withApi(
      (request, response, url) => handleAssetGraphRoutes(request, response, url, {
        assetGraph,
        auth: authService(authUser("asset-user")),
        projects: projectService("asset-user")
      }),
      async ({ request }) => {
        let response = await request("/api/assets/graph?visibility=internal", {
          headers: { "X-Platform-Principal": "header-actor" }
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.error, "asset graph access requires projectId");

        response = await request("/api/assets/graph?projectId=project-one&visibility=internal", {
          headers: { "X-Platform-Principal": "header-actor" }
        });
        assert.equal(response.status, 200);
        const visibility = capturedGraphRequest?.visibility as JsonObject | undefined;
        const principal = visibility?.principal as JsonObject | undefined;
        assert.equal(principal?.id, "asset-user");
        assert.equal(principal?.source, "verified_session");
        const projectScope = capturedGraphRequest?.projectScope as JsonObject | undefined;
        assert.equal(projectScope?.projectId, "project-one");
        assert.equal(projectScope?.actor, "asset-user");
      }
    );
  });
});

async function withApi(
  handler: (request: Parameters<typeof handleSystemRoutes>[0], response: Parameters<typeof handleSystemRoutes>[1], url: URL) => Promise<boolean>,
  run: (context: {
    request: (path: string, options?: { method?: string; body?: unknown; headers?: Record<string, string> }) => Promise<ApiResponse>;
  }) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handler(request, response, new URL(request.url ?? "/", "http://127.0.0.1"));
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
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
          headers: {
            ...(hasBody ? { "Content-Type": "application/json" } : {}),
            ...(options.headers ?? {})
          },
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return { status: response.status, body: await response.json() as JsonObject };
      }
    });
  } finally {
    await close(server);
  }
}

function systemService(onSearchScope?: (scope: unknown) => void): PlatformSystemService {
  return {
    health: () => ({ ok: true, runtime: "test" }),
    runtimeLifecycleEvents: async () => ({
      ok: true,
      kind: "platform_runtime_lifecycle_events",
      generatedAt: "2026-07-15T12:00:00.000Z",
      currentRuntimeInstanceId: "test-instance",
      events: []
    }),
    runtimeDiagnostics: async () => ({
      ok: true,
      kind: "platform_runtime_diagnostics",
      generatedAt: "2026-07-15T12:00:00.000Z",
      status: "healthy",
      sampleIntervalMs: 5_000,
      thresholds: {
        rssWarningBytes: 536_870_912,
        rssCriticalBytes: 805_306_368,
        heapWarningRatio: 0.75,
        heapCriticalRatio: 0.9,
        eventLoopLagWarningMs: 200,
        eventLoopLagCriticalMs: 1_000
      },
      current: {
        sampledAt: "2026-07-15T12:00:00.000Z",
        processId: 42,
        uptimeSeconds: 60,
        rssBytes: 100_000_000,
        heapUsedBytes: 40_000_000,
        heapTotalBytes: 80_000_000,
        heapLimitBytes: 4_000_000_000,
        heapUtilization: 0.5,
        externalBytes: 1_000_000,
        arrayBuffersBytes: 500_000,
        eventLoopLagMs: 5
      },
      samples: [],
      issues: []
    }),
    runtimeDiagnosticAlerts: async () => ({
      ok: true,
      kind: "platform_runtime_diagnostic_alert_events",
      generatedAt: "2026-07-15T12:00:00.000Z",
      currentRuntimeInstanceId: "test-instance",
      events: []
    }),
    runtimeDependencyHealth: async () => ({
      ok: true,
      kind: "platform_runtime_dependency_health",
      generatedAt: "2026-07-15T12:00:00.000Z",
      status: "healthy",
      timeoutMs: 2_500,
      summary: { total: 0, ready: 0, degraded: 0, unavailable: 0, disabled: 0 },
      dependencies: []
    }),
    runtimeDependencyMonitorStatus: () => ({
      ok: true,
      kind: "platform_runtime_dependency_monitor_status",
      generatedAt: "2026-07-15T12:00:00.000Z",
      status: "healthy",
      intervalMs: 30_000,
      staleAfterMs: 90_000,
      consecutiveFailures: 0,
      lastAttemptAt: "2026-07-15T12:00:00.000Z",
      lastSuccessAt: "2026-07-15T12:00:00.000Z",
      lastSnapshotGeneratedAt: "2026-07-15T12:00:00.000Z"
    }),
    runtimeDependencyAlerts: async () => ({
      ok: true,
      kind: "platform_runtime_dependency_alert_events",
      generatedAt: "2026-07-15T12:00:00.000Z",
      currentRuntimeInstanceId: "test-instance",
      events: []
    }),
    summary: (): PlatformSystemSummaryResponse => ({ ok: true, kind: "platform_system_summary" }),
    search: (query, limit, _kind, scope): PlatformSearchResponse => {
      onSearchScope?.(scope);
      return { ok: true, query, limit, results: [] };
    },
    searchDiagnostics: (query, limit, _kind, scope): PlatformSearchDiagnosticsResponse => {
      onSearchScope?.(scope);
      return {
        ok: true,
        query,
        limit,
        normalizedQuery: query,
        results: [],
        diagnostics: []
      } as unknown as PlatformSearchDiagnosticsResponse;
    },
    listSessions: async () => []
  };
}

function runtimeContext(
  auth?: PlatformAuthService,
  options: {
    projects?: PlatformProjectService;
    dataConnectionScopes?: unknown[];
    capabilities?: PlatformRuntime["capabilities"]["list"] extends () => infer T ? T : never;
  } = {}
): Parameters<typeof handleRuntimeRoutes>[3] {
  const runtime = {
    id: "test-runtime",
    title: "Test runtime",
    services: {
      ...(options.dataConnectionScopes ? {
        dataConnection: {
          registry: async (scope: unknown) => {
            options.dataConnectionScopes?.push(scope);
            return dataConnectionRegistry();
          }
        }
      } : {})
    },
    capabilities: {
      list: () => options.capabilities ?? []
    },
    metadata: async () => ({
      ok: true,
      kind: "platform_runtime",
      generatedAt: "2026-06-06T00:00:00.000Z",
      id: "test-runtime",
      title: { en: "Test runtime" },
      preset: { id: "test", title: { en: "Test" } },
      shell: {
        workspaceName: { en: "Workspace" },
        searchPlaceholder: { en: "Search" },
        assistName: { en: "Assist" }
      },
      capabilities: [],
      sections: [],
      applications: [],
      homeActions: [],
      scenarioAssets: [],
      assetPacks: []
    }),
    rebuildIndexes: async () => undefined
  } as unknown as PlatformRuntime;

  return {
    runtime,
    presets: [],
    plugins: [],
    pluginDescriptors: [],
    pluginRegistry: {
      ok: true,
      kind: "platform_plugin_registry",
      version: "test",
      source: "test",
      loadedAt: "2026-06-06T00:00:00.000Z",
      configuredPluginIds: [],
      enabledPluginIds: [],
      loadedPluginIds: [],
      registeredRuntimePresetIds: [],
      diagnostics: []
    },
    auth,
    ...(options.projects ? { projects: options.projects } : {})
  };
}

function dataConnectionRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-06T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 0,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 0,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [],
    sourceInstances: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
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

function persistenceService(
  materializationWrites: Array<{
    namespace: string;
    job: PlatformMaterializationJobRecord;
    tenant?: PlatformTenantScope;
  }> = [],
  datasetKernelQueries: Array<{ kind: "records" | "transactions"; query: JsonObject }> = [],
  projectionHealthQueries: JsonObject[] = []
): PlatformPersistenceService {
  const status = { backend: "postgres", state: "ready" };
  return {
    status: () => status,
    ready: async () => undefined,
    ping: async () => ({ ok: true, status }),
    summary: async () => ({
      ok: true,
      generatedAt: "2026-06-06T00:00:00.000Z",
      status,
      totals: {
        records: 0,
        values: 0,
        events: 0,
        schemaBaselineModules: 0,
        assetGraphSnapshots: 0,
        assetGraphNodes: 0,
        assetGraphEdges: 0,
        workflowLineageRelationshipRows: 0,
        workflowLineageRemovedEdgeRows: 0,
        ontologyDefinitions: 0,
        projectResources: 0,
        logicDrafts: 0,
        projectResourceFiles: 0,
        projectResourceFileBytes: 0
      },
      records: [],
      values: [],
      events: [],
      assetGraphs: [],
      workflowLineage: [],
      ontologyDefinitions: [],
      projectResources: [],
      logicDrafts: [],
      projectResourceFiles: [],
      schemaBaseline: []
    }),
    projectionHealth: async (query = {}) => {
      projectionHealthQueries.push(query as JsonObject);
      return {
        ok: true,
        kind: "platform_persistence_projection_health",
        generatedAt: "2026-06-06T00:00:00.000Z",
        status,
        summary: {
          projections: 0,
          ready: 0,
          lagging: 0,
          leased: 0,
          staleLeases: 0,
          activeLeases: 0,
          pendingTransactions: 0,
          maxPendingTransactions: 0
        },
        projections: []
      };
    },
    materializations: {
      getMaterializationJob: async () => null,
      listMaterializationJobs: async () => materializationWrites.map((write) => write.job),
      upsertMaterializationJob: async (
        namespace: string,
        job: PlatformMaterializationJobRecord,
        tenant?: PlatformTenantScope
      ) => {
        materializationWrites.push({ namespace, job, tenant });
      },
      claimNextMaterializationJob: async () => null
    },
    getRecord: async () => null,
    listRecords: async (query: PlatformPersistenceRecordQuery) => {
      datasetKernelQueries.push({ kind: "records", query: query as unknown as JsonObject });
      return [];
    },
    listTransactions: async (query: PlatformPersistenceTransactionQuery) => {
      datasetKernelQueries.push({ kind: "transactions", query: query as unknown as JsonObject });
      return [];
    },
    upsertRecord: async () => undefined,
    getValue: async () => null,
    setValue: async () => undefined,
    appendEvent: async () => undefined,
    writeBatch: async () => undefined
  } as unknown as PlatformPersistenceService;
}

function materializationWorkerService(): PlatformMaterializationWorkerService {
  return {
    runOnce: async (options = {}) => ({
      ok: true,
      kind: "platform_materialization_worker_run",
      generatedAt: "2026-06-20T00:00:00.000Z",
      namespace: options.namespace ?? "foundry",
      workerId: options.workerId ?? "route-worker",
      status: "empty"
    })
  };
}

function projectionWorkerService(calls: string[]): PlatformProjectionWorkerService {
  return {
    listWorkers: () => {
      calls.push("list");
      return [{
        workerId: "foundry-config-worker",
        label: "Foundry Config worker",
        namespace: "test-runtime",
        area: "foundry-config",
        stream: "foundry-config",
        projectionId: "foundry-config.ontology-definitions"
      }];
    },
    runWorker: async (workerId) => {
      calls.push(`run:${workerId}`);
      return {
        workerId,
        status: "completed",
        transactionCount: 1,
        checkpointSeq: 7
      };
    },
    drain: async (options = {}) => {
      calls.push(`drain:${options.maxBatchesPerWorker ?? "default"}`);
      return {
        ok: true,
        generatedAt: "2026-06-13T00:00:00.000Z",
        maxBatchesPerWorker: options.maxBatchesPerWorker ?? 10,
        workers: [{
          workerId: "foundry-config-worker",
          status: "completed",
          transactionCount: 2,
          checkpointSeq: 8
        }],
        summary: {
          workers: 1,
          batches: 1,
          completed: 1,
          empty: 0,
          notAcquired: 0,
          lostLease: 0,
          errors: 0,
          transactions: 2
        }
      };
    }
  };
}

function projectionScheduler(calls: string[]): PlatformProjectionScheduler {
  let started = false;
  return {
    start: () => {
      calls.push("scheduler:start");
      started = true;
    },
    stop: () => {
      calls.push("scheduler:stop");
      started = false;
    },
    runOnce: async () => {
      calls.push("scheduler:runOnce");
      return {
        ok: true,
        status: "completed",
        startedAt: "2026-06-13T00:00:00.000Z",
        finishedAt: "2026-06-13T00:00:00.001Z",
        drain: {
          ok: true,
          generatedAt: "2026-06-13T00:00:00.000Z",
          maxBatchesPerWorker: 10,
          workers: [],
          summary: {
            workers: 0,
            batches: 0,
            completed: 0,
            empty: 0,
            notAcquired: 0,
            lostLease: 0,
            errors: 0,
            transactions: 0
          }
        }
      };
    },
    status: () => {
      calls.push("scheduler:status");
      return {
        running: false,
        started,
        intervalMs: 5000,
        maxBatchesPerWorker: 10,
        ticks: 0,
        skippedTicks: 0,
        failures: 0
      };
    }
  };
}

function agentJobScheduler(calls: string[]): PlatformAgentJobScheduler {
  let started = false;
  return {
    start: () => {
      calls.push("agent-scheduler:start");
      started = true;
    },
    stop: () => {
      calls.push("agent-scheduler:stop");
      started = false;
    },
    runOnce: async () => {
      calls.push("agent-scheduler:runOnce");
      return {
        ok: true,
        status: "completed",
        startedAt: "2026-06-15T00:00:00.000Z",
        finishedAt: "2026-06-15T00:00:00.001Z",
        summary: {
          attempted: 0,
          completed: 0,
          failed: 0,
          requeued: 0,
          canceled: 0,
          runtimeContinuations: 0,
          runtimeContinuationDispatches: {
            modelTurn: 0,
            toolBatch: 0,
            toolCall: 0,
            none: 0,
            unknown: 0
          },
          runtimeContinuationWorkItems: {
            modelTurn: 0,
            toolBatch: 0,
            toolCall: 0
          },
          runtimeDynamicSubplans: {
            jobs: 0,
            dynamicNodes: 0,
            modelTurnNodes: 0,
            toolBatchNodes: 0,
            toolCallNodes: 0,
            executableCandidates: 0,
            executableWorkItems: 0,
            latestClaims: 0,
            claimedNodes: 0,
            claimedWorkItems: 0,
            claimedModelTurnWorkItems: 0,
            claimedToolBatchWorkItems: 0,
            claimedToolCallWorkItems: 0,
            queueItems: 0,
            executableQueueItems: 0,
            standaloneEligibleQueueItems: 0,
            expiredRunningQueueItems: 0,
            payloadMissingQueueItems: 0,
            standaloneExecutedWorkItems: 0,
            standaloneExecutedToolBatchWorkItems: 0,
            standaloneExecutedToolCallWorkItems: 0,
            claimedQueueItems: 0,
            runnableNodes: 0,
            runningNodes: 0,
            completedNodes: 0,
            failedNodes: 0,
            latestMerges: 0
          },
          idle: true
        },
        executions: []
      };
    },
    status: () => {
      calls.push("agent-scheduler:status");
      return {
        running: false,
        started,
        workerId: "agent-scheduler",
        intervalMs: 5000,
        leaseMs: 30000,
        maxJobsPerTick: 5,
        maxConcurrency: 1,
        preferRuntimeContinuations: true,
        preferRuntimeDynamicSubplans: true,
        ticks: 0,
        skippedTicks: 0,
        failures: 0,
        fairness: {
          strategy: "recent_project_window",
          shared: false,
          historySize: 50,
          recentProjectIds: [],
          recentProjectCount: 0,
          excludedClaimAttempts: 0,
          fallbackClaimAttempts: 0
        }
      };
    }
  };
}

function agentSessionCleanupScheduler(calls: string[]): PlatformAgentSessionCleanupScheduler {
  let started = false;
  return {
    start: () => {
      calls.push("session-cleanup-scheduler:start");
      started = true;
    },
    stop: () => {
      calls.push("session-cleanup-scheduler:stop");
      started = false;
    },
    runOnce: async () => {
      calls.push("session-cleanup-scheduler:runOnce");
      return {
        ok: true,
        status: "completed",
        startedAt: "2026-07-07T00:00:00.000Z",
        finishedAt: "2026-07-07T00:00:00.001Z",
        result: {
          ok: true,
          kind: "agent_session_cleanup",
          generatedAt: "2026-07-07T00:00:00.001Z",
          total: 1,
          cleaned: 1,
          failed: 0,
          sessions: []
        }
      };
    },
    status: () => {
      calls.push("session-cleanup-scheduler:status");
      return {
        running: false,
        started,
        intervalMs: 60000,
        limit: 100,
        ticks: 0,
        completedTicks: 0,
        emptyTicks: 0,
        skippedTicks: 0,
        failedTicks: 0,
        scope: {}
      };
    }
  };
}

function identityService(onResolve?: (actor: PlatformActorLike | undefined) => void): PlatformIdentityService {
  return {
    status: () => ({
      ok: true,
      kind: "platform_identity_status",
      generatedAt: "2026-06-06T00:00:00.000Z",
      mode: "verified_session",
      productionReady: true,
      acceptedRequestHeaders: [],
      verifiedSession: {
        enabled: true,
        credentialSources: ["cookie"],
        requireVerifiedPrincipal: true,
        acceptsUnverifiedRequestContext: false
      },
      notes: [],
      nextActions: []
    }),
    resolvePrincipal: (input) => ({
      ok: true,
      kind: "platform_principal",
      mode: "verified_session",
      authenticated: true,
      principal: input.principal
    } as PlatformPrincipalResponse),
    resolveRequestPrincipal: (_request, _url, actor) => {
      onResolve?.(actor);
      return {
        ok: true,
        kind: "platform_principal",
        mode: "verified_session",
        authenticated: true,
        principal: {
          id: actor?.id,
          displayName: actor?.user,
          roles: actor?.roles,
          permissions: actor?.permissions,
          source: "verified_session"
        }
      } as PlatformPrincipalResponse;
    }
  };
}

function assetGraphService(onMaterialize: (request: unknown) => void): PlatformAssetGraphService {
  const graph = (): PlatformAssetGraphResponse => ({
    ok: true,
    kind: "platform_asset_graph",
    generatedAt: "2026-06-06T00:00:00.000Z",
    runtimeId: "test-runtime",
    nodes: [],
    edges: [],
    summary: {
      nodes: 0,
      edges: 0,
      byKind: {}
    }
  } as unknown as PlatformAssetGraphResponse);

  return {
    hasPersistedAssetGraph: () => false,
    schema: () => ({ ok: true, kind: "platform_asset_graph_schema", nodeKinds: [], edgeKinds: [] } as never),
    materialize: async (request) => {
      onMaterialize(request);
      return graph();
    },
    latestSnapshot: async () => ({ ok: false, status: 404, body: { error: "not found" } }),
    validate: async () => ({ ok: true, generatedAt: "2026-06-06T00:00:00.000Z", issues: [] } as never),
    query: async () => ({ ok: true, kind: "platform_asset_graph_query", generatedAt: "2026-06-06T00:00:00.000Z", nodes: [], edges: [] } as never),
    lineage: async () => ({ ok: true, kind: "platform_asset_graph_lineage", generatedAt: "2026-06-06T00:00:00.000Z", root: null, nodes: [], edges: [] } as never),
    impact: async () => ({ ok: true, kind: "platform_asset_graph_impact", generatedAt: "2026-06-06T00:00:00.000Z", root: null, impacted: [] } as never)
  };
}

function projectService(memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-06T00:00:00.000Z",
      project: options.actor === memberUserId || options.unrestricted ? projectRecord(projectId, memberUserId) : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectRecord(projectId: string, memberUserId: string): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-06T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-06T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role: "member",
      addedAt: "2026-06-06T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

function authUser(
  userId: string,
  permissions: string[] = [],
  options: { organizationId?: string; defaultSpaceId?: string } = {}
): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    status: "active",
    roles: [],
    groups: [],
    permissions,
    ...options,
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  };
}

function authService(user?: PlatformAuthUser): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: Boolean(user),
      user,
      session: user ? {
        organizationId: user.organizationId ?? "platform",
        spaceId: user.defaultSpaceId ?? "platform-default",
        assurance: "multi_factor"
      } : undefined,
      principal: user ? {
        id: user.userId,
        displayName: user.displayName,
        roles: user.roles,
        groups: user.groups,
        permissions: user.permissions,
        source: "verified_session"
      } : undefined
    })
  } as unknown as PlatformAuthService;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
