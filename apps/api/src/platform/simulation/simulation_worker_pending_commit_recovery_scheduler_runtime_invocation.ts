import {
  mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig,
  type SimulationWorkerPendingRecoveryRuntimeTimerEnv
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_env.js";
import {
  parseSimulationWorkerPendingRecoveryRuntimeTimerConfig,
  type SimulationWorkerPendingRecoveryRuntimeTimerConfig,
  type SimulationWorkerPendingRecoveryRuntimeTimerRawConfig
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_config.js";
import {
  createSimulationWorkerPendingRecoverySchedulerRuntimeService,
  type SimulationWorkerPendingRecoverySchedulerRuntimeService
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_service.js";
import type {
  SimulationWorkerPendingRecoverySchedulerTimerDriver
} from "./simulation_worker_pending_commit_recovery_scheduler_timer.js";
import {
  createSimulationWorkerPendingRecoveryStateBackedRunner,
  type SimulationWorkerPendingRecoveryCycleDependencies
} from "./simulation_worker_pending_commit_recovery_runner_factory.js";
import type {
  SimulationWorkerPendingRecoverySchedulerFailureEventSink
} from "./simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.js";
import type {
  SimulationWorkerPendingRecoveryCycleRunner
} from "./simulation_worker_pending_commit_recovery_scheduler_runner.js";
import type {
  SimulationWorkerPendingRecoverySchedulerStateStore
} from "./simulation_worker_pending_commit_recovery_scheduler_state.js";

export interface CreateSimulationWorkerPendingRecoveryRuntimeFromEnvInput {
  cycle: SimulationWorkerPendingRecoveryCycleDependencies;
  env?: SimulationWorkerPendingRecoveryRuntimeTimerEnv;
  failureObservability?: SimulationWorkerPendingRecoverySchedulerFailureEventSink;
  now: () => string;
  runner?: SimulationWorkerPendingRecoveryCycleRunner;
  stateStore: SimulationWorkerPendingRecoverySchedulerStateStore;
  timerDriver: SimulationWorkerPendingRecoverySchedulerTimerDriver;
}

export interface SimulationWorkerPendingRecoveryRuntimeFromEnv {
  config: SimulationWorkerPendingRecoveryRuntimeTimerConfig;
  rawConfig: SimulationWorkerPendingRecoveryRuntimeTimerRawConfig;
  service: SimulationWorkerPendingRecoverySchedulerRuntimeService;
}

export function createSimulationWorkerPendingRecoveryRuntimeFromEnv(
  input: CreateSimulationWorkerPendingRecoveryRuntimeFromEnvInput
): SimulationWorkerPendingRecoveryRuntimeFromEnv {
  const rawConfig = mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig(input.env);
  const config = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig(rawConfig);
  const stateBackedRunner = createSimulationWorkerPendingRecoveryStateBackedRunner({
    cycle: input.cycle,
    enabled: config.enabled,
    ...(input.failureObservability ? { failureObservability: input.failureObservability } : {}),
    intervalMs: config.intervalMs,
    ...(input.runner ? { runner: input.runner } : {}),
    stateStore: input.stateStore
  });
  return {
    config,
    rawConfig,
    service: createSimulationWorkerPendingRecoverySchedulerRuntimeService({
      config,
      now: input.now,
      stateBackedRunner,
      timerDriver: input.timerDriver
    })
  };
}
