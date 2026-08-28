import type pg from "pg";
import type { AiScenarioRunRecord } from "#shared/ai";
import type { PlatformExecutionUpsert } from "../../../../platform/executions/platform_execution_kernel.js";
import type { PlatformScenarioRunUpsertOperation } from "../../../../platform/scenarios/platform_scenario_run_persistence.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { mappedPostgresValues } from "../platform_persistence_postgres_jsonb_batches.js";
import {
  registerPostgresPlatformExecutionKind,
  upsertPostgresPlatformExecution,
  upsertPostgresPlatformExecutions
} from "./platform_persistence_postgres_execution_kernel.js";

export const AI_SCENARIO_RUN_EXECUTION_KIND = "platform.ai.scenario-run";
export const AI_SCENARIO_RUN_EXECUTION_PREFIX = "ai/scenario-run/";

export function aiScenarioRunExecutionId(runId: string): string {
  return `${AI_SCENARIO_RUN_EXECUTION_PREFIX}${runId}`;
}

export async function registerPostgresAiScenarioRunKind(
  client: pg.PoolClient,
  operation: PlatformScenarioRunUpsertOperation
): Promise<void> {
  const tenant = platformTenantScope(operation);
  await registerPostgresPlatformExecutionKind(client, {
    ...tenant,
    namespace: operation.namespace,
    kindId: AI_SCENARIO_RUN_EXECUTION_KIND,
    displayName: "AI scenario run",
    description: "Canonical governed AI scenario execution result.",
    scope: "mixed",
    lifecycle: "run",
    allowedStatuses: ["completed", "partial", "blocked"],
    terminalStatuses: ["completed", "partial", "blocked"],
    defaultMaxAttempts: 1,
    jsonSchema: {
      type: "object",
      required: ["runId", "scenarioId", "status", "createdAt", "completedAt"]
    },
    metadata: { owner: "ai-scenarios" }
  });
}

export function aiScenarioRunExecutionInput(
  operation: PlatformScenarioRunUpsertOperation
): PlatformExecutionUpsert<AiScenarioRunRecord> {
  const tenant = platformTenantScope(operation);
  const run = operation.run;
  return {
    ...tenant,
    namespace: operation.namespace,
    executionId: aiScenarioRunExecutionId(run.runId),
    kindId: AI_SCENARIO_RUN_EXECUTION_KIND,
    projectId: run.projectId,
    resourceId: run.resourceId,
    correlationId: run.scenarioId,
    status: run.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: run.createdAt,
    startedAt: run.createdAt,
    finishedAt: run.completedAt,
    body: run,
    metadata: {
      scenarioId: run.scenarioId,
      riskLevel: run.riskLevel,
      targetKind: run.executionTarget?.kind,
      stepCount: run.steps.length,
      ...(run.resourceType ? { resourceType: run.resourceType } : {})
    },
    changedAt: run.completedAt,
    changedBy: run.requestedBy
  };
}

export async function upsertPostgresAiScenarioRunExecution(
  client: pg.PoolClient,
  operation: PlatformScenarioRunUpsertOperation
): Promise<void> {
  await registerPostgresAiScenarioRunKind(client, operation);
  await upsertPostgresPlatformExecution(client, aiScenarioRunExecutionInput(operation));
}

export async function upsertPostgresAiScenarioRunExecutions(
  client: pg.PoolClient,
  operations: PlatformScenarioRunUpsertOperation[]
): Promise<void> {
  const kindScopes = new Map<string, PlatformScenarioRunUpsertOperation>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    kindScopes.set(`${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`, operation);
  }
  for (const operation of kindScopes.values()) {
    await registerPostgresAiScenarioRunKind(client, operation);
  }
  await upsertPostgresPlatformExecutions(client, mappedPostgresValues(operations, aiScenarioRunExecutionInput));
}
