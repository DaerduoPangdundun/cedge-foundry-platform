import pg from "pg";
import type { PlatformAgentHarnessRunRecord, PlatformAgentRunRecord } from "#shared/agents";
import type {
  PlatformAgentHarnessRunUpsertOperation,
  PlatformAgentRunUpsertOperation
} from "../../../../platform/agents/support/platform_agent_persistence.js";
import type { PlatformExecutionUpsert } from "../../../../platform/executions/platform_execution_kernel.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";

import { registerPostgresPlatformExecutionKind } from "./platform_persistence_postgres_execution_kernel.js";

export const AGENT_RUN_EXECUTION_KIND = "platform.agent.run";
export const AGENT_HARNESS_RUN_EXECUTION_KIND = "platform.agent.harness-run";

export function agentRunExecutionId(runId: string): string {
  return `agent/run/${runId}`;
}

export function agentHarnessRunExecutionId(harnessRunId: string): string {
  return `agent/harness-run/${harnessRunId}`;
}

export function agentRunExecutionInput(
  operation: PlatformAgentRunUpsertOperation
): PlatformExecutionUpsert<PlatformAgentRunRecord> {
  const run = operation.run;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    executionId: agentRunExecutionId(run.runId),
    kindId: AGENT_RUN_EXECUTION_KIND,
    projectId: run.projectId,
    resourceId: run.resourceId,
    correlationId: run.agentId,
    status: run.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: run.createdAt,
    startedAt: run.generatedAt,
    finishedAt: run.generatedAt,
    body: run,
    metadata: {
      owner: "agent",
      resourceType: run.resourceType,
      actor: run.audit.actor,
      ...(run.feedback?.createdAt ? { feedbackCreatedAt: run.feedback.createdAt } : {})
    },
    changedAt: run.feedback?.createdAt ?? run.generatedAt,
    changedBy: run.audit.actor
  };
}

export function agentHarnessRunExecutionInput(
  operation: PlatformAgentHarnessRunUpsertOperation
): PlatformExecutionUpsert<PlatformAgentHarnessRunRecord> {
  const run = operation.run;
  return {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    executionId: agentHarnessRunExecutionId(run.harnessRunId),
    kindId: AGENT_HARNESS_RUN_EXECUTION_KIND,
    projectId: run.projectId,
    resourceId: run.resourceId,
    correlationId: run.agentId,
    status: run.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: run.createdAt,
    startedAt: run.generatedAt,
    finishedAt: run.generatedAt,
    body: run,
    metadata: {
      owner: "agent",
      resourceType: run.resourceType,
      actor: run.actor,
      total: run.total,
      passed: run.passed,
      failed: run.failed
    },
    changedAt: run.generatedAt,
    changedBy: run.actor
  };
}

export async function registerAgentExecutionKind(
  client: pg.PoolClient,
  operation: { namespace: string } & PlatformTenantScope,
  kindId: typeof AGENT_RUN_EXECUTION_KIND | typeof AGENT_HARNESS_RUN_EXECUTION_KIND,
  updatedAt: string
): Promise<void> {
  const harnessRun = kindId === AGENT_HARNESS_RUN_EXECUTION_KIND;
  await registerPostgresPlatformExecutionKind(client, {
    ...platformTenantScope(operation),
    namespace: operation.namespace,
    kindId,
    displayName: harnessRun ? "Agent harness run" : "Agent run",
    description: harnessRun
      ? "Canonical Agent evaluation-harness execution with immutable terminal evidence."
      : "Canonical Agent response execution with an immutable terminal attempt and mutable feedback head.",
    scope: "project",
    lifecycle: "run",
    allowedStatuses: harnessRun ? ["passed", "failed"] : ["completed", "failed", "incomplete"],
    terminalStatuses: harnessRun ? ["passed", "failed"] : ["completed", "failed", "incomplete"],
    defaultMaxAttempts: 1,
    jsonSchema: {
      type: "object",
      required: harnessRun
        ? ["harnessRunId", "agentId", "projectId", "resourceId", "status", "generatedAt"]
        : ["runId", "agentId", "projectId", "resourceId", "status", "generatedAt"]
    },
    metadata: { owner: "agent", correlation: "agentId" },
    updatedAt
  });
}

export async function registerAgentExecutionKindsForOperations(
  client: pg.PoolClient,
  operations: Array<PlatformAgentRunUpsertOperation | PlatformAgentHarnessRunUpsertOperation>,
  kindId: typeof AGENT_RUN_EXECUTION_KIND | typeof AGENT_HARNESS_RUN_EXECUTION_KIND
): Promise<void> {
  const scopes = new Map<string, PlatformAgentRunUpsertOperation | PlatformAgentHarnessRunUpsertOperation>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    scopes.set(`${tenant.organizationId}\u0000${tenant.spaceId}\u0000${operation.namespace}`, operation);
  }
  for (const operation of scopes.values()) {
    await registerAgentExecutionKind(client, operation, kindId, operation.run.generatedAt);
  }
}
