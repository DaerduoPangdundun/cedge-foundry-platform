import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig,
  SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV,
  SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS_ENV
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_env.js";

describe("simulation worker pending recovery runtime timer env mapping", () => {
  it("maps missing env to empty raw config", () => {
    assert.deepEqual(mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig(), {});
  });

  it("maps enabled env key to raw enabled", () => {
    assert.deepEqual(mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig({
      [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV]: "true"
    }), {
      enabled: "true"
    });
  });

  it("maps interval env key to raw intervalMs", () => {
    assert.deepEqual(mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig({
      [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS_ENV]: "15000"
    }), {
      intervalMs: "15000"
    });
  });

  it("preserves blank values for parser warnings", () => {
    assert.deepEqual(mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig({
      [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV]: "",
      [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS_ENV]: ""
    }), {
      enabled: "",
      intervalMs: ""
    });
  });

  it("ignores unknown env keys", () => {
    assert.deepEqual(mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig({
      OTHER_KEY: "true"
    }), {});
  });

  it("returns a defensive raw config object", () => {
    const raw = mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig({
      [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV]: "true"
    });

    raw.enabled = "false";

    assert.deepEqual(mapSimulationWorkerPendingRecoveryRuntimeTimerEnvToRawConfig({
      [SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_ENABLED_ENV]: "true"
    }), {
      enabled: "true"
    });
  });
});
