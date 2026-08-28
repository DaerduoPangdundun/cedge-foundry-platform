import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo, Server } from "node:net";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../apps/api/src/core/persistence/platform_dataset_kernel_projection_test_support.js";
import {
  platformDatasetKernelProjectionLedgerWriteOperations
} from "../../apps/api/src/core/persistence/platform_dataset_kernel_projection_write_operations.js";
import {
  createPlatformMaterializationWorkerService
} from "../../apps/api/src/core/persistence/platform_materialization_worker.js";
import { createMemoryPlatformPersistence } from "../../apps/api/src/core/persistence/platform_persistence_memory.test_support.js";
import { routeErrorBody, routeErrorStatus } from "../../apps/api/src/http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../../apps/api/src/platform/identity/platform_auth.js";
import { handlePersistenceRoutes } from "../../apps/api/src/routes/persistence.js";

type JsonObject = Record<string, unknown>;

const TENANT = { organizationId: "org-admin", spaceId: "space-admin" };
const NAMESPACE = "foundry-platform";

async function main() {
  const persistence = createMemoryPlatformPersistence();
  const staleSnapshotId = "harness-missing-active-view";
  const repairedSnapshotId = "harness-repaired-active-view";
  const staleProjection = globalSearchProjection(staleSnapshotId);
  await persistence.writeBatch(
    platformDatasetKernelProjectionLedgerWriteOperations(staleProjection, {
      namespace: NAMESPACE,
      actor: "storage-runtime-harness",
      ...TENANT
    }).filter((operation) =>
      operation.kind !== "record.upsert" ||
      operation.record.recordType !== PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view
    )
  );

  const repairedProjection = globalSearchProjection(repairedSnapshotId);
  const materializationWorker = createPlatformMaterializationWorkerService(persistence, {
    global_search_rebuild: async (job) => ({
      output: { kind: "projection", snapshotId: repairedSnapshotId },
      writeProjection: repairedProjection,
      inputSnapshotId: job.inputSnapshotId,
      progress: { phase: "succeeded", current: 1, total: 1 }
    })
  });

  await withPersistenceRuntimeApi(materializationWorker, persistence, async ({ request }) => {
    const dispatchResponse = await request("/api/v1/runtime/persistence/dataset-kernel/repairs/dispatch", {
      method: "POST",
      body: {
        namespace: NAMESPACE,
        publishLimit: 5,
        repairReceiptLimit: 5
      }
    });
    const dispatchPlan = dispatchResponse.body.repairDispatchPlan as JsonObject;
    const dispatches = dispatchPlan.dispatches as JsonObject[];
    const materializationJob = dispatches[0]?.materializationJob as JsonObject;
    const dispatchInventory = dispatchResponse.body.repairReceiptInventory as JsonObject;

    assert.equal(dispatchResponse.status, 202);
    assert.equal(dispatchPlan.queuedCount, 1);
    assert.equal(dispatchInventory.receiptCount, 1);
    assert.equal(dispatchInventory.materializationQueuedCount, 1);
    assert.equal(materializationJob.inputSnapshotId, staleSnapshotId);

    const workerResponse = await request("/api/v1/runtime/persistence/materializations/worker/run", {
      method: "POST",
      body: {
        namespace: NAMESPACE,
        workerId: "storage-runtime-harness-worker",
        kinds: ["global_search_rebuild"]
      }
    });
    const workerJob = workerResponse.body.job as JsonObject;
    const publishReceipt = workerResponse.body.publishReceipt as JsonObject;
    const kernelRead = workerResponse.body.kernelRead as JsonObject;
    const inventoryResponse = await request(
      "/api/v1/runtime/persistence/dataset-kernel?namespace=foundry-platform&publishLimit=5&repairReceiptLimit=5"
    );
    const repairReceiptInventory = inventoryResponse.body.repairReceiptInventory as JsonObject;
    const projectionEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: NAMESPACE,
      ...TENANT
    });
    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: NAMESPACE,
      datasetId: "global-search",
      limit: 10,
      ...TENANT
    });

    assert.equal(workerResponse.status, 200);
    assert.equal(workerJob.jobId, materializationJob.jobId);
    assert.equal(workerJob.status, "succeeded");
    assert.equal(publishReceipt.status, "published");
    assert.equal(publishReceipt.transactionId, repairedSnapshotId);
    assert.deepEqual([kernelRead.status, kernelRead.recommendedAction], ["ready", "serve_current_view"]);
    assert.equal(repairReceiptInventory.receiptCount, 1);
    assert.equal(repairReceiptInventory.materializationQueuedCount, 1);
    assert.deepEqual(projectionEntries.map((entry) => entry.transactionId).sort(), [
      `dataset-kernel:global_search:${staleSnapshotId}`,
      `dataset-kernel:global_search:${repairedSnapshotId}`
    ]);
    assert.deepEqual(activeViews.map((record) => record.payload.transactionId), [
      repairedSnapshotId
    ]);

    const secondWorkerResponse = await request("/api/v1/runtime/persistence/materializations/worker/run", {
      method: "POST",
      body: {
        namespace: NAMESPACE,
        workerId: "storage-runtime-harness-worker",
        kinds: ["global_search_rebuild"]
      }
    });
    const secondProjectionEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: NAMESPACE,
      ...TENANT
    });
    const secondActiveViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: NAMESPACE,
      datasetId: "global-search",
      limit: 10,
      ...TENANT
    });

    assert.equal(secondWorkerResponse.status, 200);
    assert.equal(secondWorkerResponse.body.status, "empty");
    assert.deepEqual(secondProjectionEntries.map((entry) => entry.transactionId).sort(), [
      `dataset-kernel:global_search:${staleSnapshotId}`,
      `dataset-kernel:global_search:${repairedSnapshotId}`
    ]);
    assert.deepEqual(secondActiveViews.map((record) => record.payload.transactionId), [
      repairedSnapshotId
    ]);

    console.log(JSON.stringify({
      ok: true,
      kind: "storage_runtime_harness",
      namespace: NAMESPACE,
      dispatch: {
        status: dispatchResponse.status,
        queuedCount: dispatchPlan.queuedCount,
        receiptCount: dispatchInventory.receiptCount,
        materializationQueuedCount: dispatchInventory.materializationQueuedCount
      },
      worker: {
        status: workerResponse.status,
        jobStatus: workerJob.status,
        publishStatus: publishReceipt.status,
        kernelReadStatus: kernelRead.status,
        recommendedAction: kernelRead.recommendedAction
      },
      secondWorker: {
        status: secondWorkerResponse.status,
        workerStatus: secondWorkerResponse.body.status
      },
      readback: {
        receiptCount: repairReceiptInventory.receiptCount,
        materializationQueuedCount: repairReceiptInventory.materializationQueuedCount,
        projectionTransactions: secondProjectionEntries.map((entry) => entry.transactionId).sort(),
        activeViewTransactions: secondActiveViews.map((record) => record.payload.transactionId)
      }
    }, null, 2));
  });
}

function globalSearchProjection(snapshotId: string) {
  return platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId,
    generatedAt: "2026-06-27T10:00:00.000Z",
    documentCount: 1
  }, [{
    documentId: `${snapshotId}-doc`,
    id: `${snapshotId}-doc`,
    kind: "resource",
    title: "Runtime harness document",
    context: "Platform storage",
    text: `Runtime harness document ${snapshotId}`
  }], {
    generatedAt: "2026-06-27T10:00:01.000Z"
  });
}

async function withPersistenceRuntimeApi(
  materializationWorker: Parameters<typeof handlePersistenceRoutes>[3]["materializationWorker"],
  persistence: Parameters<typeof handlePersistenceRoutes>[3]["persistence"],
  task: (client: {
    request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }>;
  }) => Promise<void>
): Promise<void> {
  const server = createServer(async (request, response) => {
    try {
      const handled = await handlePersistenceRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), {
        persistence,
        materializationWorker,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN], TENANT))
      });
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    } catch (error) {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    }
  });
  await listen(server);
  try {
    const { port } = server.address() as AddressInfo;
    await task({
      request: async (path, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
          body: options.body === undefined ? undefined : JSON.stringify(options.body)
        });
        return { status: response.status, body: await response.json() as JsonObject };
      }
    });
  } finally {
    await close(server);
  }
}

function authUser(
  userId: string,
  permissions: string[],
  tenant: { organizationId: string; spaceId: string }
): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    status: "active",
    roles: [],
    groups: [],
    permissions,
    organizationId: tenant.organizationId,
    defaultSpaceId: tenant.spaceId,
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

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
