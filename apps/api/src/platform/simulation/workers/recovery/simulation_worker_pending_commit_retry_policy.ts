import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";

export interface DecideSimulationWorkerPendingRecoveryRetryInput {
  attemptCount: number;
  baseDelayMs: number;
  diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord;
  maxAttempts: number;
  now: string;
}

export type SimulationWorkerPendingRecoveryRetryDecision =
  | {
      action: "no_retry";
      diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord;
      reason: "completed" | "skipped" | "not_retryable";
    }
  | {
      action: "retry_later";
      diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord;
      nextRetryAt: string;
      reason: "temporary_block" | "batch_limit" | "waiting_for_evidence";
    }
  | {
      action: "dead_letter";
      diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord;
      reason: "max_attempts_exceeded" | "non_recoverable";
    };

export function decideSimulationWorkerPendingRecoveryRetry(
  input: DecideSimulationWorkerPendingRecoveryRetryInput
): SimulationWorkerPendingRecoveryRetryDecision {
  const retryReason = retryReasonForDiagnostic(input.diagnostic);
  if (!retryReason) {
    if (input.diagnostic.severity === "error") {
      return {
        action: "dead_letter",
        diagnostic: input.diagnostic,
        reason: "non_recoverable"
      };
    }
    return {
      action: "no_retry",
      diagnostic: input.diagnostic,
      reason: noRetryReasonForDiagnostic(input.diagnostic)
    };
  }
  if (input.attemptCount >= input.maxAttempts) {
    return {
      action: "dead_letter",
      diagnostic: input.diagnostic,
      reason: "max_attempts_exceeded"
    };
  }
  return {
    action: "retry_later",
    diagnostic: input.diagnostic,
    nextRetryAt: nextRetryAt(input.now, input.baseDelayMs),
    reason: retryReason
  };
}

function retryReasonForDiagnostic(
  diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord
): "temporary_block" | "batch_limit" | "waiting_for_evidence" | undefined {
  if (diagnostic.code === "simulation.pending_recovery.batch_skipped_by_limit") {
    return "batch_limit";
  }
  if (diagnostic.severity === "error") {
    return undefined;
  }
  if (diagnostic.code === "simulation.pending_recovery.not_executed.wait_for_prior_tick") {
    return "waiting_for_evidence";
  }
  if (diagnostic.code === "simulation.pending_recovery.not_executed.missing_run_evidence") {
    return "waiting_for_evidence";
  }
  if (diagnostic.code === "simulation.pending_recovery.reload_skipped.missing_result") {
    return "waiting_for_evidence";
  }
  if (diagnostic.code === "simulation.pending_recovery.reload_skipped.missing_run") {
    return "waiting_for_evidence";
  }
  if (diagnostic.severity === "warning") {
    return "temporary_block";
  }
  return undefined;
}

function noRetryReasonForDiagnostic(
  diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord
): "completed" | "skipped" | "not_retryable" {
  if (diagnostic.code.startsWith("simulation.pending_recovery.recovered.")) {
    return "completed";
  }
  if (diagnostic.code === "simulation.pending_recovery.not_executed.skip") {
    return "skipped";
  }
  return "not_retryable";
}

function nextRetryAt(now: string, delayMs: number): string {
  const value = new Date(now).valueOf();
  const normalizedDelay = Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0;
  return new Date(value + normalizedDelay).toISOString();
}
