import type pg from "pg";
import type { SimulationRun, SimulationRunId } from "#shared/simulation";
import {
  registerPostgresPlatformExecutionKind,
  upsertPostgresPlatformExecution
} from "../../../core/persistence/postgres/domains/platform_persistence_postgres_execution_kernel.js";
import type { PlatformExecutionUpsert } from "../../executions/platform_execution_kernel.js";

export const SIMULATION_RUN_EXECUTION_KIND = "platform.simulation.run";
export const SIMULATION_RUN_EXECUTION_PREFIX = "simulation/run/";

export function simulationRunExecutionId(runId: SimulationRunId): string {
  return `${SIMULATION_RUN_EXECUTION_PREFIX}${runId}`;
}

export async function registerPostgresSimulationRunKind(
  client: pg.PoolClient,
  namespace: string,
  tenant: { organizationId: string; spaceId: string }
): Promise<void> {
  await registerPostgresPlatformExecutionKind(client, {
    ...tenant,
    namespace,
    kindId: SIMULATION_RUN_EXECUTION_KIND,
    displayName: "Simulation run",
    description: "Canonical simulation lifecycle; tick progress is fenced by the simulation run cursor projection.",
    scope: "mixed",
    lifecycle: "run",
    allowedStatuses: ["created", "running", "completed", "failed", "cancelled"],
    terminalStatuses: ["completed", "failed", "cancelled"],
    defaultMaxAttempts: 1,
    jsonSchema: {
      type: "object",
      required: ["runId", "scenarioId", "status", "clockMode", "currentTick", "createdAt", "updatedAt"]
    },
    metadata: {
      owner: "simulation",
      projection: "platform_simulation_run_cursors"
    }
  });
}

export function simulationRunExecutionInput(
  run: SimulationRun,
  namespace: string
): PlatformExecutionUpsert<SimulationRun> {
  return {
    organizationId: run.organizationId,
    spaceId: run.spaceId,
    namespace,
    executionId: simulationRunExecutionId(run.runId),
    kindId: SIMULATION_RUN_EXECUTION_KIND,
    projectId: run.projectId,
    resourceId: run.resourceId,
    correlationId: run.scenarioId,
    status: run.status,
    attempt: 1,
    maxAttempts: 1,
    queuedAt: run.createdAt,
    startedAt: run.startedAt ?? run.createdAt,
    finishedAt: run.completedAt,
    body: run,
    metadata: {
      scenarioId: run.scenarioId,
      clockMode: run.clockMode,
      currentTick: run.currentTick,
      ...(run.resourceType ? { resourceType: run.resourceType } : {})
    },
    changedAt: run.updatedAt,
    changedBy: run.createdBy
  };
}

export async function upsertPostgresSimulationRunExecution(
  client: pg.PoolClient,
  run: SimulationRun,
  namespace: string
): Promise<void> {
  await upsertPostgresPlatformExecution(client, simulationRunExecutionInput(run, namespace));
}
