import type {
  PlatformExecutionKernelPersistence,
  PlatformExecutionKindDefinition,
  PlatformExecutionListOptions,
  PlatformExecutionRecord,
  PlatformExecutionUpsert
} from "../../platform/executions/platform_execution_kernel.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";

export function createMemoryPlatformExecutionKernel():
PlatformExecutionKernelPersistence {
  const kinds = new Map<string, PlatformExecutionKindDefinition>();
  const executions = new Map<string, PlatformExecutionRecord>();
  const kernel: PlatformExecutionKernelPersistence = {
    registerKind: async (definition) => {
      const tenant = platformTenantScope(definition);
      kinds.set(kindKey(definition.namespace, definition.kindId, tenant), {
        ...structuredClone(definition),
        ...tenant
      });
    },
    getKind: async (namespace, kindId, tenant = {}) =>
      clone(kinds.get(kindKey(namespace, kindId, platformTenantScope(tenant)))),
    upsertExecution: async <T>(input: PlatformExecutionUpsert<T>) => {
      const tenant = platformTenantScope(input);
      if (!kinds.has(kindKey(input.namespace, input.kindId, tenant))) {
        throw new Error(`platform execution kind is not registered: ${input.kindId}`);
      }
      const key = executionKey(input.namespace, input.executionId, tenant);
      const existing = executions.get(key);
      const saved: PlatformExecutionRecord<T> = {
        namespace: input.namespace,
        executionId: input.executionId,
        kindId: input.kindId,
        ...tenant,
        ...(input.projectId ? { projectId: input.projectId } : {}),
        ...(input.resourceId ? { resourceId: input.resourceId } : {}),
        ...(input.correlationId ? { correlationId: input.correlationId } : {}),
        status: input.status,
        currentAttempt: input.attempt,
        maxAttempts: input.maxAttempts ?? 1,
        priority: input.priority ?? 0,
        queuedAt: input.queuedAt,
        startedAt: input.startedAt,
        ...(input.finishedAt ? { finishedAt: input.finishedAt } : {}),
        body: structuredClone(input.body),
        metadata: structuredClone(input.metadata ?? {}),
        revision: (existing?.revision ?? 0) + 1,
        createdAt: existing?.createdAt ?? input.changedAt,
        ...(existing?.createdBy || input.changedBy
          ? { createdBy: existing?.createdBy ?? input.changedBy }
          : {}),
        updatedAt: input.changedAt,
        ...(input.changedBy ? { updatedBy: input.changedBy } : {})
      };
      executions.set(key, saved as PlatformExecutionRecord);
      return structuredClone(saved);
    },
    upsertExecutions: async (inputs) => {
      for (const input of inputs) await kernel.upsertExecution(input);
    },
    getExecution: async <T>(
      namespace: string,
      executionId: string,
      tenant: PlatformTenantScope = {}
    ) =>
      clone(executions.get(executionKey(
        namespace,
        executionId,
        platformTenantScope(tenant)
      ))) as PlatformExecutionRecord<T> | null,
    listExecutions: async <T>(options: PlatformExecutionListOptions) => {
      const tenant = platformTenantScope(options);
      const limit = Math.max(1, Math.min(options.limit ?? 100, 500));
      const rows = [...executions.values()]
        .filter((record) =>
          record.namespace === options.namespace
          && record.organizationId === tenant.organizationId
          && record.spaceId === tenant.spaceId
          && (!options.kindId || record.kindId === options.kindId)
          && (!options.projectId || record.projectId === options.projectId)
          && (!options.status || record.status === options.status)
        )
        .sort((left, right) =>
          right.updatedAt.localeCompare(left.updatedAt)
          || right.executionId.localeCompare(left.executionId)
        )
        .slice(0, limit);
      return { executions: structuredClone(rows) as PlatformExecutionRecord<T>[] };
    },
    getAttempt: async () => null
  };
  return kernel;
}

function kindKey(
  namespace: string,
  kindId: string,
  tenant: Required<PlatformTenantScope>
): string {
  return [tenant.organizationId, tenant.spaceId, namespace, kindId].join(":");
}

function executionKey(
  namespace: string,
  executionId: string,
  tenant: Required<PlatformTenantScope>
): string {
  return [tenant.organizationId, tenant.spaceId, namespace, executionId].join(":");
}

function clone<T>(value: T | undefined): T | null {
  return value === undefined ? null : structuredClone(value);
}
