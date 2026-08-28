import type pg from "pg";
import type { ModelStudioTrainingJobRecord } from "#shared";
import type { PlatformExecutionUpsert } from "../../../../platform/executions/platform_execution_kernel.js";
import type { ModelStudioTrainingJobUpsertOperation } from "../../../../platform/models/platform_model_studio_persistence.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { mappedPostgresValues } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  registerPostgresPlatformExecutionKind,
  upsertPostgresPlatformExecution,
  upsertPostgresPlatformExecutions
} from "./platform_persistence_postgres_execution_kernel.js";

export const MODEL_TRAINING_EXECUTION_KIND = "platform.model-studio.training-job";
export const MODEL_TRAINING_EXECUTION_PREFIX = "model-studio/training-job/";

export function modelTrainingExecutionId(jobId: string): string {
  return `${MODEL_TRAINING_EXECUTION_PREFIX}${jobId}`;
}

function modelTrainingFinishedAt(job: ModelStudioTrainingJobRecord): string | undefined {
  return ["succeeded", "failed", "canceled"].includes(job.status) ? job.updatedAt : undefined;
}

async function registerModelTrainingKind(client: pg.PoolClient, operation: ModelStudioTrainingJobUpsertOperation): Promise<void> {
  const tenant = platformTenantScope(operation);
  await registerPostgresPlatformExecutionKind(client, {
    ...tenant,
    namespace: operation.namespace,
    kindId: MODEL_TRAINING_EXECUTION_KIND,
    displayName: "Model Studio training job",
    description: "Canonical local lifecycle mirror for an external Model Studio training job.",
    scope: "mixed",
    lifecycle: "job",
    allowedStatuses: ["draft", "queued", "running", "succeeded", "failed", "canceled"],
    terminalStatuses: ["succeeded", "failed", "canceled"],
    defaultMaxAttempts: 1,
    jsonSchema: { type: "object", required: ["jobId", "name", "status", "createdAt", "updatedAt"] },
    metadata: { owner: "model-studio", runtimeAuthority: "external_worker" }
  });
}

export function modelTrainingExecutionInput(operation: ModelStudioTrainingJobUpsertOperation): PlatformExecutionUpsert<ModelStudioTrainingJobRecord> {
  const tenant = platformTenantScope(operation);
  const job = operation.trainingJob;
  return {
    ...tenant,
    namespace: operation.namespace,
    executionId: modelTrainingExecutionId(job.jobId),
    kindId: MODEL_TRAINING_EXECUTION_KIND,
    projectId: job.projectBinding?.projectId,
    resourceId: job.projectBinding?.resourceId,
    correlationId: job.runtimeJobRef,
    status: job.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: job.createdAt,
    startedAt: job.createdAt,
    finishedAt: modelTrainingFinishedAt(job),
    body: job,
    metadata: {
      taskType: job.taskType,
      framework: job.framework,
      runtimeJobRef: job.runtimeJobRef,
      outputModelId: job.outputModelId,
      outputVersionId: job.outputVersionId,
      ...(job.projectBinding?.resourceType ? { resourceType: job.projectBinding.resourceType } : {})
    },
    changedAt: job.updatedAt,
    changedBy: job.createdBy
  };
}

export async function upsertPostgresModelTrainingExecution(client: pg.PoolClient, operation: ModelStudioTrainingJobUpsertOperation): Promise<void> {
  await registerModelTrainingKind(client, operation);
  await upsertPostgresPlatformExecution(client, modelTrainingExecutionInput(operation));
}

export async function upsertPostgresModelTrainingExecutions(client: pg.PoolClient, operations: ModelStudioTrainingJobUpsertOperation[]): Promise<void> {
  const scopes = new Map<string, ModelStudioTrainingJobUpsertOperation>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    scopes.set(`${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`, operation);
  }
  for (const operation of scopes.values()) await registerModelTrainingKind(client, operation);
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, modelTrainingExecutionInput));
}
