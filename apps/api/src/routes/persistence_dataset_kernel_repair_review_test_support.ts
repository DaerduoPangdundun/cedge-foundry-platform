import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE
} from "../core/persistence/platform_dataset_kernel_repair_receipt.js";
import {
  platformDatasetKernelRepairReviewExternalReferenceRecord
} from "../core/persistence/platform_dataset_kernel_repair_review_external_reference.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type {
  PlatformMaterializationWorkerService
} from "../core/persistence/platform_materialization_worker.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import { handlePersistenceRoutes } from "./persistence.js";

export type JsonObject = Record<string, unknown>;

export const DATASET_KERNEL_REPAIR_REVIEW_ID =
  "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance";

export function manualReviewReceiptRecord() {
  return {
    namespace: "foundry-platform",
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
    recordId: "dataset-kernel-repair:dataset-kernel:global_search:global-search-repair:repair_governance:2026-06-24T12:20:00.000Z",
    createdAt: "2026-06-24T12:20:00.000Z",
    updatedAt: "2026-06-24T12:20:00.000Z",
    organizationId: "org-admin",
    spaceId: "space-admin",
    payload: {
      kind: "platform_dataset_kernel_repair_dispatch_receipt",
      dispatchId: "dataset-kernel-repair:dataset-kernel:global_search:global-search-repair:repair_governance",
      status: "manual_review",
      target: "governance",
      action: "repair_governance",
      provider: "global_search",
      datasetId: "global-search",
      transactionId: "global-search-repair",
      ledgerTransactionId: "dataset-kernel:global_search:global-search-repair",
      priority: "high",
      governedStatus: "missing_schema_governance",
      readPlanFailedProofStep: "schema_governance",
      attentionReasons: ["governed_missing_schema_governance"],
      reason: "schema or lineage governance repair requires review"
    }
  };
}

export function decidedExternalReviewReferenceRecord() {
  return platformDatasetKernelRepairReviewExternalReferenceRecord({
    kind: "platform_dataset_kernel_repair_review_external_reference_record",
    reviewId: DATASET_KERNEL_REPAIR_REVIEW_ID,
    externalSystem: "data_connection",
    externalReferenceKind: "mirror_schema_review",
    externalReferenceId: "mirror-schema-review-route",
    externalStatus: "approved",
    recordedAt: "2026-06-24T12:21:00.000Z",
    evidence: ["route contract decided external owner"]
  }, {
    namespace: "foundry-platform",
    organizationId: "org-admin",
    spaceId: "space-admin"
  });
}

export function pendingExternalReviewReferenceRecord() {
  return platformDatasetKernelRepairReviewExternalReferenceRecord({
    kind: "platform_dataset_kernel_repair_review_external_reference_record",
    reviewId: DATASET_KERNEL_REPAIR_REVIEW_ID,
    externalSystem: "data_connection",
    externalReferenceKind: "mirror_schema_review",
    externalReferenceId: "mirror-schema-review-route",
    externalStatus: "pending",
    recordedAt: "2026-06-24T12:21:00.000Z",
    evidence: ["route contract pending external owner"]
  }, {
    namespace: "foundry-platform",
    organizationId: "org-admin",
    spaceId: "space-admin"
  });
}

export async function withDatasetKernelRepairReviewApi(
  persistence: PlatformPersistenceService,
  task: (client: { request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }> }) => Promise<void>,
  options: { materializationWorker?: PlatformMaterializationWorkerService } = {}
): Promise<void> {
  const server = createServer(async (request, response) => {
    try {
      const handled = await handlePersistenceRoutes(request, response, new URL(request.url ?? "/", "http://localhost"), {
        persistence,
        materializationWorker: options.materializationWorker,
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN], {
          organizationId: "org-admin",
          defaultSpaceId: "space-admin"
        }))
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
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    await task({
      request: async (path, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: options.body === undefined ? undefined : { "content-type": "application/json" },
          body: options.body === undefined ? undefined : JSON.stringify(options.body)
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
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
