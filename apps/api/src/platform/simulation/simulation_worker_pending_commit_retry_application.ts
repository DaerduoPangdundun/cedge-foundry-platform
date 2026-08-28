import type {
  SimulationWorkerPendingRecoveryDiagnosticRecord
} from "./simulation_worker_pending_commit_diagnostics.js";
import type { SimulationProjectScope } from "#shared/simulation";
import {
  decideSimulationWorkerPendingRecoveryRetry,
  type DecideSimulationWorkerPendingRecoveryRetryInput,
  type SimulationWorkerPendingRecoveryRetryDecision
} from "./simulation_worker_pending_commit_retry_policy.js";
import {
  applySimulationWorkerPendingRecoveryRetryDecision,
  type SimulationWorkerPendingRecoveryRetryState,
  type SimulationWorkerPendingRecoveryRetryStateProvider
} from "./simulation_worker_pending_commit_retry_state.js";

export type SimulationWorkerPendingRecoveryRetryDecisionPolicy = (
  input: DecideSimulationWorkerPendingRecoveryRetryInput
) => SimulationWorkerPendingRecoveryRetryDecision;

export interface ApplySimulationWorkerPendingRecoveryDiagnosticRetryInput {
  baseDelayMs: number;
  diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord;
  maxAttempts: number;
  now: string;
  policy?: SimulationWorkerPendingRecoveryRetryDecisionPolicy;
  provider: SimulationWorkerPendingRecoveryRetryStateProvider;
  scope?: SimulationProjectScope;
}

export interface ApplySimulationWorkerPendingRecoveryDiagnosticRetryBatchInput {
  baseDelayMs: number;
  diagnostics: SimulationWorkerPendingRecoveryDiagnosticRecord[];
  maxAttempts: number;
  now: string;
  policy?: SimulationWorkerPendingRecoveryRetryDecisionPolicy;
  provider: SimulationWorkerPendingRecoveryRetryStateProvider;
  scope?: SimulationProjectScope;
}

export type SimulationWorkerPendingRecoveryRetryApplicationOutcome =
  | {
      decision: SimulationWorkerPendingRecoveryRetryDecision;
      diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord;
      existing?: SimulationWorkerPendingRecoveryRetryState;
      kind: "applied";
      state: SimulationWorkerPendingRecoveryRetryState;
    }
  | {
      diagnostic: SimulationWorkerPendingRecoveryDiagnosticRecord;
      kind: "skipped";
      reason: "missing_result_id";
    };

export async function applySimulationWorkerPendingRecoveryDiagnosticRetry(
  input: ApplySimulationWorkerPendingRecoveryDiagnosticRetryInput
): Promise<SimulationWorkerPendingRecoveryRetryApplicationOutcome> {
  if (!input.diagnostic.resultId) {
    return {
      diagnostic: input.diagnostic,
      kind: "skipped",
      reason: "missing_result_id"
    };
  }
  const existing = await input.provider.getRetryState(input.diagnostic.resultId, input.scope);
  const policy = input.policy ?? decideSimulationWorkerPendingRecoveryRetry;
  const decision = policy({
    attemptCount: existing?.attemptCount ?? 0,
    baseDelayMs: input.baseDelayMs,
    diagnostic: input.diagnostic,
    maxAttempts: input.maxAttempts,
    now: input.now
  });
  const nextState = applySimulationWorkerPendingRecoveryRetryDecision({
    decision,
    ...(existing ? { existing } : {}),
    now: input.now
  });
  const state = await input.provider.putRetryState(nextState, input.scope);
  return {
    decision,
    diagnostic: input.diagnostic,
    ...(existing ? { existing } : {}),
    kind: "applied",
    state
  };
}

export async function applySimulationWorkerPendingRecoveryDiagnosticRetryBatch(
  input: ApplySimulationWorkerPendingRecoveryDiagnosticRetryBatchInput
): Promise<SimulationWorkerPendingRecoveryRetryApplicationOutcome[]> {
  const outcomes: SimulationWorkerPendingRecoveryRetryApplicationOutcome[] = [];
  for (const diagnostic of input.diagnostics) {
    outcomes.push(await applySimulationWorkerPendingRecoveryDiagnosticRetry({
      baseDelayMs: input.baseDelayMs,
      diagnostic,
      maxAttempts: input.maxAttempts,
      now: input.now,
      ...(input.policy ? { policy: input.policy } : {}),
      provider: input.provider,
      ...(input.scope ? { scope: input.scope } : {})
    }));
  }
  return outcomes;
}
