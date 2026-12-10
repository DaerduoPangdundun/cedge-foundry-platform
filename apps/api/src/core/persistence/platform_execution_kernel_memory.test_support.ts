import {PlatformPersistenceConflictError} from "./platform_persistence_helpers.js";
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
import { assertPlatformExecutionExpectedRevision, assertPlatformExecutionUpsert } from "../../platform/executions/platform_execution_kernel.js";

type AtomicSave = (input: PlatformExecutionUpsert, expected: number | null) => () => void;
const atomicSaves = new WeakMap<PlatformExecutionKernelPersistence, AtomicSave>();
/** Preparation and commit must run without an intervening await. */
export function prepareMemoryExecutionBatch(kernel: PlatformExecutionKernelPersistence | undefined, input: PlatformExecutionUpsert, expected: number | null): () => void {
  const prepare = kernel && atomicSaves.get(kernel);
  if (!prepare) throw new Error("Native memory execution transaction is unavailable");
  return prepare(input, expected);
}

export function createMemoryPlatformExecutionKernel():
PlatformExecutionKernelPersistence {
  const kinds = new Map<string, PlatformExecutionKindDefinition>();
  const executions = new Map<string, PlatformExecutionRecord>();
  const save = <T>(input: PlatformExecutionUpsert<T>): PlatformExecutionRecord<T> => {
      const tenant = platformTenantScope(input);
      if (!kinds.has(kindKey(input.namespace, input.kindId, tenant))) throw new Error(`platform execution kind is not registered: ${input.kindId}`);
      const key = executionKey(input.namespace, input.executionId, tenant), existing = executions.get(key);
      const saved: PlatformExecutionRecord<T> = {
        namespace: input.namespace, executionId: input.executionId, kindId: input.kindId, ...tenant,
        ...(input.projectId ? {projectId: input.projectId} : {}), ...(input.resourceId ? {resourceId: input.resourceId} : {}),
        ...(input.correlationId ? {correlationId: input.correlationId} : {}), status: input.status, currentAttempt: input.attempt,
        maxAttempts: input.maxAttempts ?? 1, priority: input.priority ?? 0, queuedAt: input.queuedAt, startedAt: input.startedAt,
        ...(input.finishedAt ? {finishedAt: input.finishedAt} : {}), body: structuredClone(input.body), metadata: structuredClone(input.metadata ?? {}),
        revision: (existing?.revision ?? 0) + 1, createdAt: existing?.createdAt ?? input.changedAt,
        ...(existing?.createdBy || input.changedBy ? {createdBy: existing?.createdBy ?? input.changedBy} : {}),
        updatedAt: input.changedAt, ...(input.changedBy ? {updatedBy: input.changedBy} : {})
      };
      executions.set(key, saved as PlatformExecutionRecord);
      return structuredClone(saved);
  };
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
    upsertExecution: async <T>(input: PlatformExecutionUpsert<T>) => save(input),
    upsertExecutions: async <T>(inputs: PlatformExecutionUpsert<T>[]) => {
      for (const input of inputs) await kernel.upsertExecution(input);
    },
    compareAndSetExecution: async <T>(input: PlatformExecutionUpsert<T>, expectedRevision: number | null) => {
      assertPlatformExecutionExpectedRevision(expectedRevision);
      assertPlatformExecutionUpsert(input);
      const tenant = platformTenantScope(input);
      const existing = executions.get(executionKey(input.namespace, input.executionId, tenant));
      const kind = kinds.get(kindKey(input.namespace, input.kindId, tenant));
      if (!kind || !kind.allowedStatuses.includes(input.status) || (input.maxAttempts ?? kind.defaultMaxAttempts) < input.attempt || (kind.scope === "project" && !input.projectId) || (kind.scope === "platform" && input.projectId) || (existing && input.attempt < existing.currentAttempt) || (expectedRevision === null ? Boolean(existing) : !existing || existing.revision !== expectedRevision || existing.kindId !== input.kindId || existing.projectId !== input.projectId)) return null;
      return kernel.upsertExecution({ ...input, maxAttempts: input.maxAttempts ?? kind.defaultMaxAttempts });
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
      const direction = options.order === "oldest" ? 1 : -1;
      const compare = (a: { updatedAt: string; executionId: string }, b: { updatedAt: string; executionId: string }) => {
        const timeOrder = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
        const idOrder = a.executionId === b.executionId ? 0 : a.executionId < b.executionId ? -1 : 1;
        return (timeOrder || idOrder) * direction;
      };
      const rows = [...executions.values()]
        .filter((record) =>
          record.namespace === options.namespace
          && record.organizationId === tenant.organizationId
          && record.spaceId === tenant.spaceId
          && (!options.kindId || record.kindId === options.kindId)
          && (!options.projectId || record.projectId === options.projectId)
          && (!options.correlationId || record.correlationId === options.correlationId)
          && (!options.status || record.status === options.status)
          && (options.statuses === undefined || options.statuses.includes(record.status))
          && (!options.bodyContains || containsJson(record.body, options.bodyContains))
          && (!options.updatedAtOrAfter || Date.parse(record.updatedAt) >= Date.parse(options.updatedAtOrAfter))
          && (!options.cursor || compare(record, options.cursor) > 0)
        )
        .sort(compare)
        .slice(0, limit + 1);
      const last = rows.length > limit ? rows[limit - 1] : undefined;
      return { executions: structuredClone(rows.slice(0, limit)) as PlatformExecutionRecord<T>[], ...(last ? { nextCursor: { updatedAt: last.updatedAt, executionId: last.executionId } } : {}) };
    },
    getAttempt: async () => null
  };
  atomicSaves.set(kernel, (input, expected) => {
    assertPlatformExecutionExpectedRevision(expected);
    assertPlatformExecutionUpsert(input);
    const detached = structuredClone(input), tenant = platformTenantScope(detached);
    const existing = executions.get(executionKey(input.namespace, input.executionId, tenant));
    const kind = kinds.get(kindKey(input.namespace, input.kindId, tenant));
    if (!kind || !kind.allowedStatuses.includes(input.status) || (input.maxAttempts ?? kind.defaultMaxAttempts) < input.attempt
      || (kind.scope === "project" && !input.projectId) || (kind.scope === "platform" && input.projectId)
      || (existing && input.attempt < existing.currentAttempt)
      || (expected === null ? Boolean(existing) : !existing || existing.revision !== expected || existing.kindId !== input.kindId || existing.projectId !== input.projectId))
      throw new PlatformPersistenceConflictError("Execution changed before atomic batch");
    detached.maxAttempts ??= kind.defaultMaxAttempts;
    return () => { save(detached); };
  });
  return kernel;
}

function containsJson(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.every(value => actual.some(candidate => containsJson(candidate, value)));
  if (expected && typeof expected === "object") return Boolean(actual && typeof actual === "object" && !Array.isArray(actual) && Object.entries(expected).every(([key, value]) => Object.hasOwn(actual, key) && containsJson((actual as Record<string, unknown>)[key], value)));
  return actual === expected;
}

function kindKey(
  namespace: string,
  kindId: string,
  tenant: Required<PlatformTenantScope>
): string {
  return JSON.stringify([tenant.organizationId, tenant.spaceId, namespace, kindId]);
}

function executionKey(
  namespace: string,
  executionId: string,
  tenant: Required<PlatformTenantScope>
): string {
  return JSON.stringify([tenant.organizationId, tenant.spaceId, namespace, executionId]);
}

function clone<T>(value: T | undefined): T | null {
  return value === undefined ? null : structuredClone(value);
}
