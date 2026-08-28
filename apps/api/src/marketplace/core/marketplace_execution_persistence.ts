import type {
  PlatformExecutionLifecycle,
  PlatformExecutionScope
} from "../../platform/executions/platform_execution_kernel.js";
import type {
  PlatformPersistenceService
} from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";

export interface MarketplaceExecutionState {
  status: string;
  startedAt: string;
  updatedAt: string;
  attempt?: number;
  maxAttempts?: number;
}

interface MarketplaceExecutionKind {
  kindId: string;
  displayName: string;
  description: string;
  scope: PlatformExecutionScope;
  lifecycle: PlatformExecutionLifecycle;
  allowedStatuses: readonly string[];
  terminalStatuses: readonly string[];
  defaultMaxAttempts: number;
}

export async function getMarketplaceExecution<T>(
  persistence: PlatformPersistenceService,
  namespace: string,
  kindId: string,
  executionId: string,
  tenant: PlatformTenantScope
): Promise<T | null> {
  const executions = requireExecutionKernel(persistence);
  const record = await executions.getExecution<T>(namespace, executionId, tenant);
  return record?.kindId === kindId ? record.body : null;
}

export async function writeMarketplaceExecution<T>(
  persistence: PlatformPersistenceService,
  definition: MarketplaceExecutionKind,
  namespace: string,
  executionId: string,
  projectId: string,
  actor: string,
  body: T,
  state: MarketplaceExecutionState,
  tenant: PlatformTenantScope
): Promise<void> {
  const executions = requireExecutionKernel(persistence);
  await executions.registerKind({
    namespace,
    ...tenant,
    ...definition,
    allowedStatuses: [...definition.allowedStatuses],
    terminalStatuses: [...definition.terminalStatuses]
  });
  const terminal = definition.terminalStatuses.includes(state.status);
  await executions.upsertExecution({
    namespace,
    ...tenant,
    executionId,
    kindId: definition.kindId,
    projectId,
    status: state.status,
    attempt: state.attempt ?? 1,
    maxAttempts: state.maxAttempts ?? definition.defaultMaxAttempts,
    queuedAt: state.startedAt,
    startedAt: state.startedAt,
    ...(terminal ? { finishedAt: state.updatedAt } : {}),
    body,
    changedAt: state.updatedAt,
    changedBy: actor
  });
}

export async function listMarketplaceExecutions<T>(
  persistence: PlatformPersistenceService,
  namespace: string,
  kindId: string,
  tenant: PlatformTenantScope,
  limit: number,
  status?: string
): Promise<T[]> {
  const page = await requireExecutionKernel(persistence).listExecutions<T>({
    namespace,
    kindId,
    ...tenant,
    ...(status ? { status } : {}),
    limit: Math.max(1, Math.min(limit, 500))
  });
  return page.executions.map((execution) => execution.body);
}

export function marketplaceExecutionProjectId(
  value: string | undefined
): string {
  const projectId = value?.trim();
  if (!projectId) throw new Error("Marketplace execution projectId is required");
  return projectId;
}

export function marketplaceExecutionActor(value: string | undefined): string {
  const actor = value?.trim();
  if (!actor) throw new Error("Marketplace execution actor is required");
  return actor;
}

function requireExecutionKernel(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["executions"]> {
  if (!persistence.executions) {
    throw new Error("Marketplace requires the platform execution persistence kernel");
  }
  return persistence.executions;
}
