import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS,
  MAX_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS,
  MIN_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS,
  parseSimulationWorkerPendingRecoveryRuntimeTimerConfig
} from "./simulation_worker_pending_commit_recovery_scheduler_runtime_config.js";

describe("simulation worker pending recovery runtime timer config", () => {
  it("defaults missing config to disabled safe interval", () => {
    assert.deepEqual(parseSimulationWorkerPendingRecoveryRuntimeTimerConfig(), {
      enabled: false,
      intervalMs: DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS,
      sources: {
        enabled: "default",
        intervalMs: "default"
      },
      warnings: []
    });
  });

  it("preserves boolean enabled values", () => {
    assert.equal(parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: true }).enabled, true);
    assert.equal(parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: false }).enabled, false);
  });

  it("normalizes string enabled values", () => {
    assert.equal(parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: "true" }).enabled, true);
    assert.equal(parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: "ON" }).enabled, true);
    assert.equal(parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: "0" }).enabled, false);
    assert.equal(parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: "disabled" }).enabled, false);
  });

  it("warns and disables invalid enabled values", () => {
    const config = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: "sometimes" });

    assert.equal(config.enabled, false);
    assert.equal(config.sources.enabled, "default");
    assert.deepEqual(config.warnings, [
      "enabled must be a boolean or a recognized boolean string; defaulted to disabled"
    ]);
  });

  it("preserves numeric interval values", () => {
    const config = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ intervalMs: 5000 });

    assert.equal(config.intervalMs, 5000);
    assert.equal(config.sources.intervalMs, "input");
    assert.deepEqual(config.warnings, []);
  });

  it("normalizes numeric string interval values", () => {
    const config = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ intervalMs: "15000" });

    assert.equal(config.intervalMs, 15000);
    assert.equal(config.sources.intervalMs, "input");
  });

  it("defaults missing or invalid interval values with warnings", () => {
    assert.equal(
      parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ intervalMs: null }).intervalMs,
      DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS
    );

    const invalid = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ intervalMs: "not-a-number" });

    assert.equal(invalid.intervalMs, DEFAULT_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS);
    assert.equal(invalid.sources.intervalMs, "default");
    assert.deepEqual(invalid.warnings, [
      "intervalMs must be a positive finite number; defaulted to safe interval"
    ]);
  });

  it("clamps interval lower and upper bounds with warning", () => {
    const low = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ intervalMs: 10 });
    const high = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ intervalMs: 99_999_999 });

    assert.equal(low.intervalMs, MIN_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS);
    assert.deepEqual(low.warnings, [
      "intervalMs is below the minimum safe interval; clamped to minimum"
    ]);
    assert.equal(high.intervalMs, MAX_SIMULATION_WORKER_PENDING_RECOVERY_RUNTIME_TIMER_INTERVAL_MS);
    assert.deepEqual(high.warnings, [
      "intervalMs is above the maximum safe interval; clamped to maximum"
    ]);
  });

  it("returns defensive warning and source snapshots", () => {
    const config = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: "maybe" });

    config.warnings.push("mutated");
    config.sources.enabled = "input";

    const next = parseSimulationWorkerPendingRecoveryRuntimeTimerConfig({ enabled: "maybe" });

    assert.deepEqual(next.warnings, [
      "enabled must be a boolean or a recognized boolean string; defaulted to disabled"
    ]);
    assert.equal(next.sources.enabled, "default");
  });
});
