import type {
  SimulationWorkerPendingCommitRecoveryBatchOutcome,
  SimulationWorkerPendingCommitRecoveryWorkExecutor
} from "./simulation_worker_pending_commit_batch_executor.js";
import {
  executeSimulationWorkerPendingCommitRecoveryBatch
} from "./simulation_worker_pending_commit_batch_executor.js";
import {
  buildSimulationWorkerPendingRecoveryDiagnostics,
  type SimulationWorkerPendingRecoveryDiagnosticRecord,
  type SimulationWorkerPendingRecoveryDiagnosticsSink
} from "./simulation_worker_pending_commit_diagnostics.js";
import type {
  ExecuteSimulationWorkerPendingCommitRecoveryWorkInput
} from "./simulation_worker_pending_commit_executor.js";
import {
  buildSimulationWorkerPendingRecoveryReloadDiagnostics
} from "./simulation_worker_pending_commit_reload_diagnostics.js";
import {
  planSimulationWorkerPendingRecoveryReloadOutcomes,
  type SimulationWorkerPendingRecoveryPlanner,
  type SimulationWorkerPendingRecoveryReloadPlannerOutcome
} from "./simulation_worker_pending_commit_reload_planner.js";
import {
  reloadSimulationWorkerPendingRecoveryBatch,
  type ReloadSimulationWorkerPendingRecoveryItemInput,
  type SimulationWorkerPendingRecoveryReloadOutcome
} from "./simulation_worker_pending_commit_reload.js";
import {
  applySimulationWorkerPendingRecoveryDiagnosticRetryBatch,
  type SimulationWorkerPendingRecoveryRetryApplicationOutcome,
  type SimulationWorkerPendingRecoveryRetryDecisionPolicy
} from "./simulation_worker_pending_commit_retry_application.js";
import {
  buildSimulationWorkerPendingRecoveryCycleSummary,
  type SimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";
import {
  buildSimulationWorkerPendingRecoveryCycleEvent,
  type SimulationWorkerPendingRecoveryCycleEvent
} from "./simulation_worker_pending_commit_recovery_cycle_event.js";
import {
  recordSimulationWorkerPendingRecoveryCycleEvent,
  type SimulationWorkerPendingRecoveryCycleEventSink
} from "./simulation_worker_pending_commit_recovery_cycle_event_sink.js";
import type {
  SimulationWorkerPendingRecoveryRetryState,
  SimulationWorkerPendingRecoveryRetryStateProvider
} from "./simulation_worker_pending_commit_retry_state.js";
import type {
  SimulationWorkerOutputReplaySource
} from "../replay/simulation_worker_output_replay_source.js";
import type { SimulationProjectScope } from "#shared/simulation";

export interface RunSimulationWorkerPendingRecoveryCycleInput {
  baseDelayMs: number;
  diagnostics: SimulationWorkerPendingRecoveryDiagnosticsSink;
  dueLimit: number;
  executeLimit: number;
  executor?: SimulationWorkerPendingCommitRecoveryWorkExecutor;
  maxAttempts: number;
  maxConcurrency?: number;
  now: string;
  observability?: SimulationWorkerPendingRecoveryCycleEventSink;
  planLimit: number;
  planner?: SimulationWorkerPendingRecoveryPlanner;
  recovery: ExecuteSimulationWorkerPendingCommitRecoveryWorkInput["recovery"];
  retryPolicy?: SimulationWorkerPendingRecoveryRetryDecisionPolicy;
  retryStates: SimulationWorkerPendingRecoveryRetryStateProvider;
  scope?: SimulationProjectScope;
  reloadStores: ReloadSimulationWorkerPendingRecoveryItemInput["stores"];
  sources: SimulationWorkerOutputReplaySource[];
}

export interface SimulationWorkerPendingRecoveryCycleOutcome {
  diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[];
  dueRetryStates: SimulationWorkerPendingRecoveryRetryState[];
  event: SimulationWorkerPendingRecoveryCycleEvent;
  execution: SimulationWorkerPendingCommitRecoveryBatchOutcome;
  planner: SimulationWorkerPendingRecoveryReloadPlannerOutcome;
  reloadOutcomes: SimulationWorkerPendingRecoveryReloadOutcome[];
  retryApplications: SimulationWorkerPendingRecoveryRetryApplicationOutcome[];
  summary: SimulationWorkerPendingRecoveryCycleSummary;
}

export async function runSimulationWorkerPendingRecoveryCycle(
  input: RunSimulationWorkerPendingRecoveryCycleInput
): Promise<SimulationWorkerPendingRecoveryCycleOutcome> {
  const dueRetryStates = await input.retryStates.listDueRetryStates(input.now, input.dueLimit, input.scope);
  if (dueRetryStates.length === 0) {
    return emptyCycleOutcome(dueRetryStates, input.now, input.observability);
  }

  const reloadOutcomes = await reloadSimulationWorkerPendingRecoveryBatch({
    retryStates: dueRetryStates,
    stores: input.reloadStores,
    ...(input.scope ? { scope: input.scope } : {})
  });
  const planner = planSimulationWorkerPendingRecoveryReloadOutcomes({
    limit: input.planLimit,
    ...(input.planner ? { planner: input.planner } : {}),
    reloadOutcomes
  });
  const execution = await executeSimulationWorkerPendingCommitRecoveryBatch({
    ...(input.executor ? { executor: input.executor } : {}),
    limit: input.executeLimit,
    ...(input.maxConcurrency ? { maxConcurrency: input.maxConcurrency } : {}),
    recovery: input.recovery,
    sources: input.sources,
    workItems: planner.workItems
  });
  const diagnostics = [
    ...buildSimulationWorkerPendingRecoveryDiagnostics({
      batch: execution,
      createdAt: input.now
    }),
    ...buildSimulationWorkerPendingRecoveryReloadDiagnostics({
      createdAt: input.now,
      reloadSkips: planner.reloadSkips
    })
  ];
  if (diagnostics.length > 0) {
    await input.diagnostics.recordPendingRecoveryDiagnostics(diagnostics);
  }
  const retryApplications = await applySimulationWorkerPendingRecoveryDiagnosticRetryBatch({
    baseDelayMs: input.baseDelayMs,
    diagnostics,
    maxAttempts: input.maxAttempts,
    now: input.now,
    ...(input.retryPolicy ? { policy: input.retryPolicy } : {}),
    provider: input.retryStates,
    ...(input.scope ? { scope: input.scope } : {})
  });

  const outcomeWithoutSummary = {
    diagnostics,
    dueRetryStates,
    execution,
    planner,
    reloadOutcomes,
    retryApplications
  };
  const summary = buildSimulationWorkerPendingRecoveryCycleSummary(outcomeWithoutSummary);
  const event = buildSimulationWorkerPendingRecoveryCycleEvent({
    occurredAt: input.now,
    summary
  });
  if (input.observability) {
    await recordSimulationWorkerPendingRecoveryCycleEvent({
      event,
      sink: input.observability
    });
  }
  return {
    ...outcomeWithoutSummary,
    event,
    summary
  };
}

async function emptyCycleOutcome(
  dueRetryStates: SimulationWorkerPendingRecoveryRetryState[],
  occurredAt: string,
  observability?: SimulationWorkerPendingRecoveryCycleEventSink
): Promise<SimulationWorkerPendingRecoveryCycleOutcome> {
  const outcomeWithoutSummary = {
    diagnostics: [],
    dueRetryStates,
    execution: {
      executedCount: 0,
      maxConcurrency: 0,
      outcomes: [],
      plannedCount: 0,
      skippedByLimit: 0
    },
    planner: {
      plannedCount: 0,
      reloadSkips: [],
      skippedByLimit: 0,
      workItems: []
    },
    reloadOutcomes: [],
    retryApplications: []
  };
  const summary = buildSimulationWorkerPendingRecoveryCycleSummary(outcomeWithoutSummary);
  const event = buildSimulationWorkerPendingRecoveryCycleEvent({
    occurredAt,
    summary
  });
  if (observability) {
    await recordSimulationWorkerPendingRecoveryCycleEvent({
      event,
      sink: observability
    });
  }
  return {
    ...outcomeWithoutSummary,
    event,
    summary
  };
}
