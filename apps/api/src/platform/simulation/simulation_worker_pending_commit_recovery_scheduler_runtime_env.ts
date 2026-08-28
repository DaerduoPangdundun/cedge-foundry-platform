import type {
  SimulationWorkerPendingRecoveryRuntimeTimerRawConfig
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_config.js";

export const SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV =
  "FOUNDRY_SIMULATION_PENDING_RECOVERY_TIMER_ENABLED";

export const SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS_ENV =
  "FOUNDRY_SIMULATION_PENDING_RECOVERY_TIMER_INTERVAL_MS";

export type SimulationWorkerPendingRecoveryRuntimeTimerEnv = Record<string, string | undefined>;

export function mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig(
  env: SimulationWorkerPendingRecoveryRuntimeTimerEnv = {}
): SimulationWorkerPendingRecoveryRuntimeTimerRawConfig {
  const raw: SimulationWorkerPendingRecoveryRuntimeTimerRawConfig = {};
  if (Object.hasOwn(env, SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV)) {
    raw.enabled = env[SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV];
  }
  if (Object.hasOwn(env, SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS_ENV)) {
    raw.intervalMs = env[SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS_ENV];
  }
  return { ...raw };
}
