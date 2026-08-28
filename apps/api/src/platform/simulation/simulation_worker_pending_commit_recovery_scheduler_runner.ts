import {
  runSimulationWorkerPendingRecoveryCycle,
  type RunSimulationWorkerPendingRecoveryCycleInput,
  type SimulationWorkerPendingRecoveryCycleOutcome
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import {
  planSimulationWorkerPendingRecoverySchedulerTick,
  type PlanSimulationWorkerPendingRecoverySchedulerTickInput,
  type SimulationWorkerPendingRecoverySchedulerTickDecision
} from "./simulation_worker_pending_commit_recovery_scheduler.js";

export type SimulationWorkerPendingRecoverySchedulerRunDecision = Extract<
  SimulationWorkerPendingRecoverySchedulerTickDecision,
  { kind: "run_once" }
>;
export type SimulationWorkerPendingRecoverySchedulerSkipDecision = Exclude<
  SimulationWorkerPendingRecoverySchedulerTickDecision,
  SimulationWorkerPendingRecoverySchedulerRunDecision
>;

export interface SimulationWorkerPendingRecoverySchedulerStateUpdate {
  lastCompletedAt: string;
  lastStartedAt: string;
}

export interface RunSimulationWorkerPendingRecoverySchedulerOnceInput {
  cycle: RunSimulationWorkerPendingRecoveryCycleInput;
  runner?: SimulationWorkerPendingRecoveryCycleRunner;
  scheduler: PlanSimulationWorkerPendingRecoverySchedulerTickInput;
}

export type SimulationWorkerPendingRecoveryCycleRunner = (
  input: RunSimulationWorkerPendingRecoveryCycleInput
) => Promise<SimulationWorkerPendingRecoveryCycleOutcome>;

export type SimulationWorkerPendingRecoverySchedulerOnceOutcome =
  | {
      decision: SimulationWorkerPendingRecoverySchedulerSkipDecision;
      kind: "skipped";
    }
  | {
      cycle: SimulationWorkerPendingRecoveryCycleOutcome;
      decision: SimulationWorkerPendingRecoverySchedulerRunDecision;
      kind: "ran";
      state: SimulationWorkerPendingRecoverySchedulerStateUpdate;
    };

export async function runSimulationWorkerPendingRecoverySchedulerOnce(
  input: RunSimulationWorkerPendingRecoverySchedulerOnceInput
): Promise<SimulationWorkerPendingRecoverySchedulerOnceOutcome> {
  const decision = planSimulationWorkerPendingRecoverySchedulerTick(input.scheduler);
  if (decision.kind !== "run_once") {
    return {
      decision,
      kind: "skipped"
    };
  }

  const runner = input.runner ?? runSimulationWorkerPendingRecoveryCycle;
  const cycle = await runner({
    ...input.cycle,
    now: input.scheduler.now
  });
  return {
    cycle,
    decision,
    kind: "ran",
    state: {
      lastCompletedAt: input.scheduler.now,
      lastStartedAt: input.scheduler.now
    }
  };
}
