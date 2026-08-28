import type pg from "pg";
import type { CodeBuildUpsertOperation } from "../../../../code/repositories/code_persistence.js";
import type { FoundryCodeBuildRecord } from "../../../../code/core/foundry_code_model.js";
import type { PlatformExecutionUpsert } from "../../../../platform/executions/platform_execution_kernel.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { mappedPostgresValues } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  registerPostgresPlatformExecutionKind,
  upsertPostgresPlatformExecution,
  upsertPostgresPlatformExecutions
} from "./platform_persistence_postgres_execution_kernel.js";

export const CODE_BUILD_EXECUTION_KIND = "platform.code.build";
export const CODE_BUILD_EXECUTION_PREFIX = "code/build/";

export function codeBuildExecutionId(buildId: string): string {
  return `${CODE_BUILD_EXECUTION_PREFIX}${buildId}`;
}

async function registerCodeBuildKind(client: pg.PoolClient, operation: CodeBuildUpsertOperation): Promise<void> {
  const tenant = platformTenantScope(operation);
  await registerPostgresPlatformExecutionKind(client, {
    ...tenant,
    namespace: operation.namespace,
    kindId: CODE_BUILD_EXECUTION_KIND,
    displayName: "Code build",
    description: "Canonical Code repository analysis build result.",
    scope: "platform",
    lifecycle: "job",
    allowedStatuses: ["queued", "running", "succeeded", "failed"],
    terminalStatuses: ["succeeded", "failed"],
    defaultMaxAttempts: 1,
    jsonSchema: { type: "object", required: ["buildId", "repoId", "status", "requestedAt", "completedAt"] },
    metadata: { owner: "code" }
  });
}

export function codeBuildExecutionInput(operation: CodeBuildUpsertOperation): PlatformExecutionUpsert<FoundryCodeBuildRecord> {
  const tenant = platformTenantScope(operation);
  const build = operation.build;
  return {
    ...tenant,
    namespace: operation.namespace,
    executionId: codeBuildExecutionId(build.buildId),
    kindId: CODE_BUILD_EXECUTION_KIND,
    correlationId: build.repoId,
    status: build.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: build.requestedAt,
    startedAt: build.requestedAt,
    finishedAt: build.completedAt,
    body: build,
    metadata: { repoId: build.repoId, branch: build.branch, summary: build.summary },
    changedAt: build.completedAt,
    changedBy: build.requestedBy
  };
}

export async function upsertPostgresCodeBuildExecution(client: pg.PoolClient, operation: CodeBuildUpsertOperation): Promise<void> {
  await registerCodeBuildKind(client, operation);
  await upsertPostgresPlatformExecution(client, codeBuildExecutionInput(operation));
}

export async function upsertPostgresCodeBuildExecutions(client: pg.PoolClient, operations: CodeBuildUpsertOperation[]): Promise<void> {
  const scopes = new Map<string, CodeBuildUpsertOperation>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    scopes.set(`${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`, operation);
  }
  for (const operation of scopes.values()) await registerCodeBuildKind(client, operation);
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, codeBuildExecutionInput));
}
