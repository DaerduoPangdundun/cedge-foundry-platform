import type {
  RunSimulationWorkerPendingRecoveryCycleInput,
  SimulationWorkerPendingRecoveryCycleOutcome
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import {
  runSimulationWorkerPendingRecoveryCycle
} from "./simulation_worker_pending_commit_recovery_cycle.js";
import type {
  PlanSimulationWorkerPendingRecoverySchedulerTickInput
} from "./simulation_worker_pending_commit_recovery_scheduler.js";
import {
  runSimulationWorkerPendingRecoverySchedulerOnce,
  type SimulationWorkerPendingRecoveryCycleRunner,
  type SimulationWorkerPendingRecoverySchedulerRunDecision,
  type SimulationWorkerPendingRecoverySchedulerSkipDecision
} from "./simulation_worker_pending_commit_recovery_scheduler_runner.js";
import {
  completeSimulationWorkerPendingRecoverySchedulerState,
  failSimulationWorkerPendingRecoverySchedulerState,
  startSimulationWorkerPendingRecoverySchedulerState,
  type SimulationWorkerPendingRecoverySchedulerState,
  type SimulationWorkerPendingRecoverySchedulerStateStore
} from "./simulation_worker_pending_commit_recovery_scheduler_state.js";
import {
  buildSimulationWorkerPendingRecoverySchedulerFailureEvent
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event.js";
import {
  recordSimulationWorkerPendingRecoverySchedulerFailureEvent,
  type SimulationWorkerPendingRecoverySchedulerFailureEventSink
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.js";

export interface RunSimulationWorkerPendingRecoveryStateBackedSchedulerOnceInput {
  cycle: RunSimulationWorkerPendingRecoveryCycleInput;
  enabled: boolean;
  failureObservability?: SimulationWorkerPendingRecoverySchedulerFailureEventSink;
  intervalMs: number;
  now: string;
  runner?: SimulationWorkerPendingRecoveryCycleRunner;
  stateStore: SimulationWorkerPendingRecoverySchedulerStateStore;
}

export type SimulationWorkerPendingRecoveryStateBackedSchedulerOnceOutcome =
  | {
      decision: SimulationWorkerPendingRecoverySchedulerSkipDecision;
      kind: "skipped";
      state?: SimulationWorkerPendingRecoverySchedulerState;
    }
  | {
      cycle: SimulationWorkerPendingRecoveryCycleOutcome;
      decision: SimulationWorkerPendingRecoverySchedulerRunDecision;
      kind: "ran";
      state: SimulationWorkerPendingRecoverySchedulerState;
    };

export async function runSimulationWorkerPendingRecoveryStateBackedSchedulerOnce(
  input: RunSimulationWorkerPendingRecoveryStateBackedSchedulerOnceInput
): Promise<SimulationWorkerPendingRecoveryStateBackedSchedulerOnceOutcome> {
  const state = await input.stateStore.getPendingRecoverySchedulerState();
  let startedState: SimulationWorkerPendingRecoverySchedulerState | undefined;
  try {
    const outcome = await runSimulationWorkerPendingRecoverySchedulerOnce({
      cycle: input.cycle,
      scheduler: schedulerInputFromState(input, state),
      runner: async (cycleInput) => {
        startedState = await input.stateStore.putPendingRecoverySchedulerState(
          startSimulationWorkerPendingRecoverySchedulerState(state, input.now)
        );
        const runner = input.runner ?? runSimulationWorkerPendingRecoveryCycle;
        return runner(cycleInput);
      }
    });
    if (outcome.kind === "skipped") {
      return {
        decision: outcome.decision,
        kind: "skipped",
        ...(state ? { state } : {})
      };
    }
    const completedState = await input.stateStore.putPendingRecoverySchedulerState(
      completeSimulationWorkerPendingRecoverySchedulerState(startedState ?? stateFromRun(input.now), outcome.state)
    );
    return {
      cycle: outcome.cycle,
      decision: outcome.decision,
      kind: "ran",
      state: completedState
    };
  } catch (error) {
    if (startedState) {
      const failedState = await input.stateStore.putPendingRecoverySchedulerState(
        failSimulationWorkerPendingRecoverySchedulerState(startedState, {
          error: errorMessage(error),
          failedAt: input.now
        })
      );
      await tryRecordFailureEvent(input, failedState, error);
    }
    throw error;
  }
}

async function tryRecordFailureEvent(
  input: RunSimulationWorkerPendingRecoveryStateBackedSchedulerOnceInput,
  state: SimulationWorkerPendingRecoverySchedulerState,
  error: unknown
): Promise<void> {
  if (!input.failureObservability) return;
  try {
    await recordSimulationWorkerPendingRecoverySchedulerFailureEvent({
      event: buildSimulationWorkerPendingRecoverySchedulerFailureEvent({
        error: errorMessage(error),
        occurredAt: input.now,
        state
      }),
      sink: input.failureObservability
    });
  } catch {
    // Failure observability must not hide the scheduler failure that triggered it.
  }
}

function schedulerInputFromState(
  input: RunSimulationWorkerPendingRecoveryStateBackedSchedulerOnceInput,
  state: SimulationWorkerPendingRecoverySchedulerState | undefined
): PlanSimulationWorkerPendingRecoverySchedulerTickInput {
  return {
    enabled: input.enabled,
    inProgress: state?.inProgress,
    intervalMs: input.intervalMs,
    lastCompletedAt: state?.lastCompletedAt,
    lastStartedAt: state?.lastStartedAt,
    now: input.now
  };
}

function stateFromRun(now: string): SimulationWorkerPendingRecoverySchedulerState {
  return {
    inProgress: true,
    lastStartedAt: now,
    updatedAt: now
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
