import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformDatasetKernelRepairReviewLifecycleAction
} from "../../core/persistence/platform_dataset_kernel_repair_review_lifecycle.js";
import {
  dispatchPlatformDatasetKernelRepairIntents,
  platformDatasetKernelRepairDispatchPlan
} from "../../core/persistence/platform_dataset_kernel_repair_dispatcher.js";
import {
  readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory
} from "../../core/persistence/platform_dataset_kernel_governed_inventory_reader.js";
import {
  readPlatformDatasetKernelRepairDispatchReceiptInventory
} from "../../core/persistence/platform_dataset_kernel_repair_inventory.js";
import {
  writePlatformDatasetKernelRepairReviewLifecycle
} from "../../core/persistence/platform_dataset_kernel_repair_review_lifecycle.js";
import {
  writePlatformDatasetKernelRepairReviewExternalReference
} from "../../core/persistence/platform_dataset_kernel_repair_review_external_reference.js";
import {
  platformDatasetKernelRepairReviewLifecycleTransitionPolicy
} from "../../core/persistence/platform_dataset_kernel_repair_review_lifecycle_policy.js";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, readJsonBodyWithSchema } from "../../http/route_helpers.js";
import {
  enumValue,
  objectBody,
  optionalBoundedLimit,
  optionalText,
  requiredStringList,
  requiredText,
  requirePersistenceAdminContext,
  type PersistenceRouteContext
} from "./persistence_route_common.js";
import {
  datasetKernelRepairDispatchRequestBodySchema,
  datasetKernelRepairReviewExternalReferenceRequestBodySchema,
  datasetKernelRepairReviewLifecycleRequestBodySchema
} from "./persistence_request_schemas.js";

const DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_ACTIONS = ["claim", "close", "reopen"] as const;
const DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_STATUSES = ["pending", "approved", "rejected"] as const;
type DatasetKernelRepairReviewExternalStatus = typeof DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_STATUSES[number];

interface DatasetKernelRepairDispatchRequest {
  namespace: string;
  primitiveLimit: number;
  activeViewLimit: number;
  publishLimit: number;
  repairReceiptLimit: number;
}

interface DatasetKernelRepairReviewLifecycleRequest {
  namespace: string;
  reviewId: string;
  action: PlatformDatasetKernelRepairReviewLifecycleAction;
  reason?: string;
  repairReceiptLimit: number;
}

interface DatasetKernelRepairReviewExternalReferenceRequest {
  namespace: string;
  reviewId: string;
  externalSystem: string;
  externalReferenceKind: string;
  externalReferenceId: string;
  externalStatus: DatasetKernelRepairReviewExternalStatus;
  evidence: string[];
  repairReceiptLimit: number;
}

export async function handlePersistenceDatasetKernelRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PersistenceRouteContext
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/runtime/persistence/dataset-kernel") {
    const { tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence DatasetKernel inventory requires platform admin permission"
    );
    const generatedAt = new Date().toISOString();
    const namespace = optionalSearchParam(url, "namespace") ?? "foundry";
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(context.persistence, datasetKernelInventoryQuery({
      namespace,
      primitiveLimit: boundedLimit(url.searchParams.get("primitiveLimit"), 100, 500),
      activeViewLimit: boundedLimit(url.searchParams.get("activeViewLimit"), 20, 200),
      publishLimit: boundedLimit(url.searchParams.get("publishLimit"), 20, 200),
      repairReceiptLimit: boundedLimit(url.searchParams.get("repairReceiptLimit"), 20, 200)
    }, tenant));
    const repairDispatchPlan = platformDatasetKernelRepairDispatchPlan(inventory.publishInventory.repairIntents, {
      namespace,
      ...tenant,
      generatedAt
    });
    const repairReceiptInventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(context.persistence, {
      namespace,
      ...tenant,
      limit: boundedLimit(url.searchParams.get("repairReceiptLimit"), 20, 200)
    });
    sendJson(response, {
      ok: true,
      kind: "platform_dataset_kernel_runtime_inventory",
      generatedAt,
      namespace,
      tenant,
      repairDispatchPlan,
      repairReceiptInventory,
      ...inventory
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/persistence/dataset-kernel/repairs/dispatch") {
    const { user, tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence DatasetKernel repair dispatch requires platform admin permission"
    );
    if (!context.persistence.materializations) {
      throw new HttpRouteError("materialization persistence is not available", 503);
    }
    const generatedAt = new Date().toISOString();
    const body = readDatasetKernelRepairDispatchRequest(await readJsonBodyWithSchema(request, datasetKernelRepairDispatchRequestBodySchema));
    const inventory = await readPlatformDatasetKernelGovernedPrimitiveRuntimeInventory(
      context.persistence,
      datasetKernelInventoryQuery(body, tenant)
    );
    const repairDispatchPlan = await dispatchPlatformDatasetKernelRepairIntents(inventory.publishInventory.repairIntents, {
      namespace: body.namespace,
      ...tenant,
      generatedAt,
      actor: user.userId || user.username,
      materializations: context.persistence.materializations,
      receiptStore: context.persistence
    });
    const repairReceiptInventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(context.persistence, {
      namespace: body.namespace,
      ...tenant,
      limit: body.repairReceiptLimit
    });
    sendJson(response, {
      ok: true,
      kind: "platform_dataset_kernel_repair_dispatch_result",
      generatedAt,
      namespace: body.namespace,
      tenant,
      repairDispatchPlan,
      repairReceiptInventory
    }, 202);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/persistence/dataset-kernel/repairs/reviews/lifecycle") {
    const { user, tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence DatasetKernel repair review lifecycle requires platform admin permission"
    );
    const generatedAt = new Date().toISOString();
    const body = readDatasetKernelRepairReviewLifecycleRequest(await readJsonBodyWithSchema(request, datasetKernelRepairReviewLifecycleRequestBodySchema));
    const currentRepairReceiptInventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(context.persistence, {
      namespace: body.namespace,
      ...tenant,
      limit: body.repairReceiptLimit
    });
    const transitionPolicy = platformDatasetKernelRepairReviewLifecycleTransitionPolicy(
      currentRepairReceiptInventory.reviewBacklog,
      body.action,
      body.reviewId
    );
    if (!transitionPolicy.allowed) {
      throw new HttpRouteError(transitionPolicy.reason ?? "DatasetKernel repair review lifecycle transition is not allowed", transitionPolicy.statusCode ?? 409);
    }
    const lifecycleRecord = {
      kind: "platform_dataset_kernel_repair_review_lifecycle_record" as const,
      reviewId: body.reviewId,
      action: body.action,
      actor: user.userId || user.username,
      recordedAt: generatedAt,
      routingStatus: transitionPolicy.routingStatus,
      routingOwner: transitionPolicy.routingOwner,
      controlAction: transitionPolicy.controlAction,
      ...(body.reason ? { reason: body.reason } : {})
    };
    await writePlatformDatasetKernelRepairReviewLifecycle(context.persistence, lifecycleRecord, {
      namespace: body.namespace,
      ...tenant
    });
    const repairReceiptInventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(context.persistence, {
      namespace: body.namespace,
      ...tenant,
      limit: body.repairReceiptLimit
    });
    sendJson(response, {
      ok: true,
      kind: "platform_dataset_kernel_repair_review_lifecycle_result",
      generatedAt,
      namespace: body.namespace,
      tenant,
      transitionPolicy,
      lifecycleRecord,
      repairReceiptInventory
    }, 202);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference") {
    const { tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence DatasetKernel repair review external reference requires platform admin permission"
    );
    const generatedAt = new Date().toISOString();
    const body = readDatasetKernelRepairReviewExternalReferenceRequest(await readJsonBodyWithSchema(request, datasetKernelRepairReviewExternalReferenceRequestBodySchema));
    const currentRepairReceiptInventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(context.persistence, {
      namespace: body.namespace,
      ...tenant,
      limit: body.repairReceiptLimit
    });
    if (!currentRepairReceiptInventory.manualReviewDocket.openReviewIds.includes(body.reviewId)) {
      throw new HttpRouteError("DatasetKernel repair review id is not present in the manual-review docket", 404);
    }
    const externalReferenceRecord = {
      kind: "platform_dataset_kernel_repair_review_external_reference_record" as const,
      reviewId: body.reviewId,
      externalSystem: body.externalSystem,
      externalReferenceKind: body.externalReferenceKind,
      externalReferenceId: body.externalReferenceId,
      externalStatus: body.externalStatus,
      recordedAt: generatedAt,
      evidence: body.evidence
    };
    await writePlatformDatasetKernelRepairReviewExternalReference(context.persistence, externalReferenceRecord, {
      namespace: body.namespace,
      ...tenant
    });
    const repairReceiptInventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(context.persistence, {
      namespace: body.namespace,
      ...tenant,
      limit: body.repairReceiptLimit
    });
    sendJson(response, {
      ok: true,
      kind: "platform_dataset_kernel_repair_review_external_reference_result",
      generatedAt,
      namespace: body.namespace,
      tenant,
      externalReferenceRecord,
      repairReceiptInventory
    }, 202);
    return true;
  }

  return false;
}

function readDatasetKernelRepairDispatchRequest(input: unknown): DatasetKernelRepairDispatchRequest {
  const body = objectBody(input);
  return {
    namespace: optionalText(body.namespace) ?? "foundry",
    primitiveLimit: optionalBoundedLimit(body.primitiveLimit, 100, 500),
    activeViewLimit: optionalBoundedLimit(body.activeViewLimit, 20, 200),
    publishLimit: optionalBoundedLimit(body.publishLimit, 20, 200),
    repairReceiptLimit: optionalBoundedLimit(body.repairReceiptLimit, 20, 200)
  };
}

function readDatasetKernelRepairReviewLifecycleRequest(input: unknown): DatasetKernelRepairReviewLifecycleRequest {
  const body = objectBody(input);
  return {
    namespace: optionalText(body.namespace) ?? "foundry",
    reviewId: requiredText(body.reviewId, "reviewId is required"),
    action: enumValue(
      body.action,
      DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_ACTIONS,
      "action must be claim, close, or reopen"
    ),
    reason: optionalText(body.reason),
    repairReceiptLimit: optionalBoundedLimit(body.repairReceiptLimit, 20, 200)
  };
}

function readDatasetKernelRepairReviewExternalReferenceRequest(input: unknown): DatasetKernelRepairReviewExternalReferenceRequest {
  const body = objectBody(input);
  return {
    namespace: optionalText(body.namespace) ?? "foundry",
    reviewId: requiredText(body.reviewId, "reviewId is required"),
    externalSystem: requiredText(body.externalSystem, "externalSystem is required"),
    externalReferenceKind: requiredText(body.externalReferenceKind, "externalReferenceKind is required"),
    externalReferenceId: requiredText(body.externalReferenceId, "externalReferenceId is required"),
    externalStatus: enumValue(
      body.externalStatus,
      DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_STATUSES,
      "externalStatus must be pending, approved, or rejected"
    ),
    evidence: requiredStringList(body.evidence, "evidence"),
    repairReceiptLimit: optionalBoundedLimit(body.repairReceiptLimit, 20, 200)
  };
}

function datasetKernelInventoryQuery(
  request: DatasetKernelRepairDispatchRequest,
  tenant: { organizationId: string; spaceId: string }
) {
  return {
    namespace: request.namespace,
    ...tenant,
    primitiveLimit: request.primitiveLimit,
    activeViewLimit: request.activeViewLimit,
    publishLimit: request.publishLimit
  };
}

function optionalSearchParam(url: URL, name: string): string | undefined {
  return url.searchParams.get(name) || undefined;
}

function boundedLimit(raw: string | null, defaultLimit: number, maxLimit: number): number {
  if (raw === null || raw.trim() === "") return defaultLimit;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return defaultLimit;
  return Math.max(1, Math.min(Math.floor(parsed), maxLimit));
}
