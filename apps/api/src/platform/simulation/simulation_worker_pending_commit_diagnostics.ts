import type {
  SimulationWorkerPendingCommitRecoveryBatchOutcome
} from "./simulation_worker_pending_commit_batch_executor.js";
import type {
  SimulationWorkerPendingCommitRecoveryExecutionOutcome
} from "./simulation_worker_pending_commit_executor.js";

export type SimulationWorkerPendingRecoveryDiagnosticSeverity = "info" | "warning" | "error";

export interface SimulationWorkerPendingRecoveryDiagnosticRecord {
  code: string;
  createdAt: string;
  details?: Record<string, unknown>;
  executionKind: SimulationWorkerPendingCommitRecoveryExecutionOutcome["kind"] | "batch" | "reload";
  message: string;
  resultId?: string;
  runId?: string;
  severity: SimulationWorkerPendingRecoveryDiagnosticSeverity;
  tickIndex?: number;
  workKind?: SimulationWorkerPendingCommitRecoveryExecutionOutcome["work"]["kind"];
}

export interface SimulationWorkerPendingRecoveryDiagnosticsSink {
  recordPendingRecoveryDiagnostics(records: SimulationWorkerPendingRecoveryDiagnosticRecord[]): Promise<void>;
}

export interface BuildSimulationWorkerPendingRecoveryDiagnosticsInput {
  batch: SimulationWorkerPendingCommitRecoveryBatchOutcome;
  createdAt: string;
}

export interface RecordSimulationWorkerPendingRecoveryDiagnosticsInput
  extends BuildSimulationWorkerPendingRecoveryDiagnosticsInput {
  sink: SimulationWorkerPendingRecoveryDiagnosticsSink;
}

export function buildSimulationWorkerPendingRecoveryDiagnostics(
  input: BuildSimulationWorkerPendingRecoveryDiagnosticsInput
): SimulationWorkerPendingRecoveryDiagnosticRecord[] {
  const records = input.batch.outcomes.map((outcome) => diagnosticFromOutcome(outcome, input.createdAt));
  if (input.batch.skippedByLimit > 0) {
    records.push({
      code: "simulation.pending_recovery.batch_skipped_by_limit",
      createdAt: input.createdAt,
      details: {
        executedCount: input.batch.executedCount,
        maxConcurrency: input.batch.maxConcurrency,
        plannedCount: input.batch.plannedCount,
        skippedByLimit: input.batch.skippedByLimit
      },
      executionKind: "batch",
      message: "pending recovery batch skipped work items by limit",
      severity: "warning"
    });
  }
  return records;
}

export async function recordSimulationWorkerPendingRecoveryDiagnostics(
  input: RecordSimulationWorkerPendingRecoveryDiagnosticsInput
): Promise<SimulationWorkerPendingRecoveryDiagnosticRecord[]> {
  const records = buildSimulationWorkerPendingRecoveryDiagnostics(input);
  await input.sink.recordPendingRecoveryDiagnostics(records);
  return records;
}

function diagnosticFromOutcome(
  outcome: SimulationWorkerPendingCommitRecoveryExecutionOutcome,
  createdAt: string
): SimulationWorkerPendingRecoveryDiagnosticRecord {
  if (outcome.kind === "recovered") {
    return {
      ...baseRecord(outcome, createdAt),
      code: `simulation.pending_recovery.recovered.${outcome.recovery.kind}`,
      details: {
        recoveryKind: outcome.recovery.kind,
        ...(outcome.replay ? {
          replayAttemptCount: outcome.replay.attempts.length,
          replayKind: outcome.replay.kind,
          replaySourceId: outcome.replay.sourceId
        } : {})
      },
      message: `pending recovery ${outcome.recovery.kind}`,
      severity: severityFromRecoveryKind(outcome.recovery.kind)
    };
  }
  if (outcome.kind === "replay_blocked") {
    return {
      ...baseRecord(outcome, createdAt),
      code: `simulation.pending_recovery.replay_blocked.${outcome.replay.kind}`,
      details: {
        replayAttemptCount: outcome.replay.attempts.length,
        replayKind: outcome.replay.kind
      },
      message: `pending recovery replay blocked: ${outcome.replay.kind}`,
      severity: severityFromReplayKind(outcome.replay.kind)
    };
  }
  return {
    ...baseRecord(outcome, createdAt),
    code: `simulation.pending_recovery.not_executed.${outcome.work.kind}`,
    details: {
      workKind: outcome.work.kind
    },
    message: `pending recovery work not executed: ${outcome.work.kind}`,
    severity: severityFromWorkKind(outcome.work.kind)
  };
}

function baseRecord(
  outcome: SimulationWorkerPendingCommitRecoveryExecutionOutcome,
  createdAt: string
): Pick<
  SimulationWorkerPendingRecoveryDiagnosticRecord,
  "createdAt" | "executionKind" | "resultId" | "runId" | "tickIndex" | "workKind"
> {
  return {
    createdAt,
    executionKind: outcome.kind,
    resultId: outcome.work.result.resultId,
    runId: outcome.work.result.runId,
    tickIndex: outcome.work.result.tickIndex,
    workKind: outcome.work.kind
  };
}

function severityFromRecoveryKind(kind: string): SimulationWorkerPendingRecoveryDiagnosticSeverity {
  if (kind === "committed" || kind === "marked_committed") return "info";
  if (kind === "conflict") return "error";
  return "warning";
}

function severityFromReplayKind(kind: string): SimulationWorkerPendingRecoveryDiagnosticSeverity {
  if (kind === "invalid_replay" || kind === "mismatch") return "error";
  return "warning";
}

function severityFromWorkKind(kind: string): SimulationWorkerPendingRecoveryDiagnosticSeverity {
  if (kind === "skip") return "info";
  if (kind === "conflict") return "error";
  return "warning";
}
