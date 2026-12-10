import type {
  DataConnectionOperationRequest,
  DataConnectionOperationResponse,
  DataConnectionOperationsResponse,
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../connectors/adapter.js";
import type { DataConnectionConnectorExecutionBudget } from "../connectors/execution_budget.js";
import type { PlatformRateLimitService } from "../../core/limits/platform_rate_limit.js";
import { executeConnectorBackedDataConnectionOperation } from "../connectors/operation_executor.js";
import type { DataConnectionOperationListScope } from "../scope/project_scope.js";
import { scopeDataConnectionOperations } from "../scope/scope.js";
import type { DataConnectionOperationStore } from "../storage/operation_store.js";
import { planDataConnectionOperationForRegistry } from "./operation_planner.js";

export interface DataConnectionOperationExecutionOptions {
  authorize?: () => Promise<void>;
  authorizeWebhookDispatch?: () => Promise<void>;
  adapters?: DataConnectionConnectorAdapter[];
  signal?: AbortSignal;
  budget?: DataConnectionConnectorExecutionBudget;
  rateLimits?: PlatformRateLimitService;
}

function boundedLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value ?? 30) : 30, 200));
}

export async function listDataConnectionOperations(
  store: DataConnectionOperationStore,
  limit = 30,
  filters: DataConnectionOperationListScope = {}
): Promise<DataConnectionOperationsResponse> {
  const operationLimit = boundedLimit(limit);
  const { cursor, ...scope } = filters;
  const page = await store.listPage({
    ...scope,
    limit: operationLimit,
    ...(cursor ? { cursor } : {})
  });
  const scopedOperations = scopeDataConnectionOperations(page.operations, scope);
  scopedOperations.sort((left, right) =>
    right.finishedAt.localeCompare(left.finishedAt) || right.operationId.localeCompare(left.operationId)
  );
  return {
    ok: true,
    kind: "data_connection_operations",
    generatedAt: new Date().toISOString(),
    root: store.root,
    items: scopedOperations,
    page: { limit: operationLimit, nextCursor: page.nextCursor ?? null }
};
}

export async function executeDataConnectionOperationForRegistry(
  store: DataConnectionOperationStore,
  registry: DataConnectionRegistryResponse,
  request: DataConnectionOperationRequest & DataConnectionOperationListScope,
  options: DataConnectionOperationExecutionOptions = {}
): Promise<DataConnectionOperationResponse> {
  await options.authorize?.();
  const operation = await executeConnectorBackedDataConnectionOperation(registry, options.adapters ?? [], request, {
    signal: options.signal,
    budget: options.budget,
    rateLimits: options.rateLimits,
    authorizeWebhookDispatch: async () => {
      await options.authorize?.();
      await options.authorizeWebhookDispatch?.();
    }
  }) ?? planDataConnectionOperationForRegistry(registry, request);
  await options.authorize?.();
  await store.write(operation, request);
  return {
    ok: operation.status !== "blocked",
    kind: "data_connection_operation",
    generatedAt: new Date().toISOString(),
    root: store.root,
    operation
  };
}
