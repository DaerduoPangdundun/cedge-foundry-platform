import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export type PlatformExecutionScope = "platform" | "project" | "mixed";
export type PlatformExecutionLifecycle = "run" | "job" | "task";

export interface PlatformExecutionKindDefinition extends PlatformTenantScope {
  namespace: string;
  kindId: string;
  displayName: string;
  description?: string;
  scope: PlatformExecutionScope;
  lifecycle: PlatformExecutionLifecycle;
  allowedStatuses: string[];
  terminalStatuses: string[];
  defaultMaxAttempts: number;
  jsonSchema?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  updatedAt?: string;
}

export interface PlatformExecutionUpsert<T = unknown> extends PlatformTenantScope {
  namespace: string;
  executionId: string;
  kindId: string;
  parentExecutionId?: string;
  projectId?: string;
  resourceId?: string;
  correlationId?: string;
  status: string;
  attempt: number;
  maxAttempts?: number;
  priority?: number;
  queuedAt: string;
  startedAt: string;
  finishedAt?: string;
  body: T;
  attemptBody?: T;
  metadata?: Record<string, unknown>;
  changedAt: string;
  changedBy?: string;
}

export interface PlatformExecutionRecord<T = unknown> extends PlatformTenantScope {
  namespace: string;
  executionId: string;
  kindId: string;
  parentExecutionId?: string;
  projectId?: string;
  resourceId?: string;
  correlationId?: string;
  status: string;
  currentAttempt: number;
  maxAttempts: number;
  priority: number;
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  body: T;
  metadata: Record<string, unknown>;
  revision: number;
  createdAt: string;
  createdBy?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface PlatformExecutionAttemptRecord<T = unknown> extends PlatformTenantScope {
  namespace: string;
  executionId: string;
  attempt: number;
  kindId: string;
  status: string;
  startedAt: string;
  finishedAt?: string;
  body: T;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface PlatformExecutionCursor {
  updatedAt: string;
  executionId: string;
}

export interface PlatformExecutionListOptions extends PlatformTenantScope {
  namespace: string;
  kindId?: string;
  projectId?: string;
  resourceId?: string;
  correlationId?: string;
  parentExecutionId?: string;
  status?: string;
  statuses?: readonly string[];
  bodyContains?: Record<string, unknown>;
  updatedAtOrAfter?: string;
  order?: "newest" | "oldest";
  limit?: number;
  cursor?: PlatformExecutionCursor;
}

export interface PlatformExecutionPage<T = unknown> {
  executions: PlatformExecutionRecord<T>[];
  nextCursor?: PlatformExecutionCursor;
}

/** Finite, ordered fresh reads. No raw persistence client or mutable scope escapes. */
export interface PlatformExecutionReadPair {
  readonly readFirst: <T = unknown>() => Promise<PlatformExecutionRecord<T> | null>;
  readonly readSecond: <T = unknown>(executionId: string) => Promise<PlatformExecutionRecord<T> | null>;
}

export interface PlatformExecutionKernelPersistence {
  registerKind(definition: PlatformExecutionKindDefinition): Promise<void>;
  getKind(
    namespace: string,
    kindId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformExecutionKindDefinition | null>;
  upsertExecution<T>(execution: PlatformExecutionUpsert<T>): Promise<PlatformExecutionRecord<T>>;
  /** Atomic create (null) or revision-matched update. Never fall back to upsert. */
  compareAndSetExecution?<T>(execution: PlatformExecutionUpsert<T>, expectedRevision: number | null): Promise<PlatformExecutionRecord<T> | null>;
  upsertExecutions<T>(executions: PlatformExecutionUpsert<T>[]): Promise<void>;
  getExecution<T>(
    namespace: string,
    executionId: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformExecutionRecord<T> | null>;
  /** Optional native capability: two autocommit reads sharing only a finite physical client. */
  withExecutionReadPair?<T>(namespace: string, firstExecutionId: string, tenant: PlatformTenantScope,
    work: (reader: PlatformExecutionReadPair) => Promise<T>): Promise<T>;
  listExecutions<T>(options: PlatformExecutionListOptions): Promise<PlatformExecutionPage<T>>;
  getAttempt<T>(
    namespace: string,
    executionId: string,
    attempt: number,
    tenant?: PlatformTenantScope
  ): Promise<PlatformExecutionAttemptRecord<T> | null>;
}

const EXECUTION_KIND_ID_PATTERN = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;
export function assertPlatformExecutionExpectedRevision(value: number | null): void {
  if (value !== null && (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER)) throw new Error("platform execution expected revision must be null or a positive safe integer");
}

export function assertPlatformExecutionKindDefinition(
  definition: PlatformExecutionKindDefinition
): PlatformExecutionKindDefinition {
  if (!EXECUTION_KIND_ID_PATTERN.test(definition.kindId)) {
    throw new Error(`invalid platform execution kind id: ${definition.kindId}`);
  }
  if (!definition.namespace.trim()) throw new Error("platform execution kind namespace is required");
  if (!definition.displayName.trim()) throw new Error("platform execution kind display name is required");
  if (!definition.allowedStatuses.length || definition.allowedStatuses.some((status) => !status.trim())) {
    throw new Error("platform execution kind allowed statuses are required");
  }
  const allowed = new Set(definition.allowedStatuses);
  if (allowed.size !== definition.allowedStatuses.length) {
    throw new Error("platform execution kind allowed statuses must be unique");
  }
  if (!definition.terminalStatuses.length || definition.terminalStatuses.some((status) => !allowed.has(status))) {
    throw new Error("platform execution kind terminal statuses must be a non-empty subset of allowed statuses");
  }
  if (!Number.isInteger(definition.defaultMaxAttempts) || definition.defaultMaxAttempts < 1) {
    throw new Error("platform execution kind default max attempts must be a positive integer");
  }
  return definition;
}

export function assertPlatformExecutionUpsert<T>(
  execution: PlatformExecutionUpsert<T>
): PlatformExecutionUpsert<T> {
  if (!execution.namespace.trim()) throw new Error("platform execution namespace is required");
  if (!execution.executionId.trim()) throw new Error("platform execution id is required");
  if (!EXECUTION_KIND_ID_PATTERN.test(execution.kindId)) {
    throw new Error(`invalid platform execution kind id: ${execution.kindId}`);
  }
  if (!execution.status.trim()) throw new Error("platform execution status is required");
  if (!Number.isInteger(execution.attempt) || execution.attempt < 1) {
    throw new Error("platform execution attempt must be a positive integer");
  }
  if (execution.maxAttempts !== undefined && (!Number.isInteger(execution.maxAttempts) || execution.maxAttempts < execution.attempt)) {
    throw new Error("platform execution max attempts cannot be lower than the current attempt");
  }
  for (const [field, value] of [
    ["queuedAt", execution.queuedAt],
    ["startedAt", execution.startedAt],
    ["changedAt", execution.changedAt],
    ["finishedAt", execution.finishedAt]
  ] as const) {
    if (value !== undefined && !Number.isFinite(Date.parse(value))) {
      throw new Error(`platform execution ${field} must be an ISO timestamp`);
    }
  }
  if (execution.finishedAt && Date.parse(execution.finishedAt) < Date.parse(execution.startedAt)) {
    throw new Error("platform execution finishedAt cannot precede startedAt");
  }
  if (execution.body === undefined) throw new Error("platform execution body is required");
  return execution;
}
