import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runSimulationTickRunner } from "./simulation_tick_runner.js";
import { DEFAULT_SIMULATION_LIMITS } from "./simulation_limits.js";
import { SimulationServiceError } from "./simulation_errors.js";
import type { SimulationTickRunnerInput } from "./simulation_adapters.js";

describe("simulation tick runner merge helper", () => {
  it("keeps manual tick payloads unchanged when runner mode is none", async () => {
    const result = await runSimulationTickRunner({
      mode: "none",
      async advance() {
        throw new Error("none runner should not be invoked");
      }
    }, tickRunnerInput());

    assert.deepEqual(result.events.map((event) => event.eventType), ["manual.event"]);
    assert.deepEqual(result.metrics.map((metric) => metric.metricKey), ["manual.metric"]);
    assert.deepEqual(result.statePatches.map((state) => state.objectId), ["manual-node"]);
    assert.deepEqual(result.diagnostics, []);
  });

  it("adds inline runner output after manual payloads without committing ledger rows", async () => {
    const calls: SimulationTickRunnerInput[] = [];
    const result = await runSimulationTickRunner({
      mode: "inline",
      async advance(input) {
        calls.push(input);
        return {
          diagnostics: ["inline rule pack v1"],
          events: [{ eventType: "runner.event" }],
          metrics: [{ metricKey: "runner.metric", metricValue: 2 }],
          statePatches: [{
            objectId: "runner-node",
            objectTypeId: "pipeline_node",
            state: { value: 2 }
          }]
        };
      }
    }, tickRunnerInput());

    assert.equal(calls.length, 1);
    assert.deepEqual(result.events.map((event) => event.eventType), ["manual.event", "runner.event"]);
    assert.deepEqual(result.metrics.map((metric) => metric.metricKey), ["manual.metric", "runner.metric"]);
    assert.deepEqual(result.statePatches.map((state) => state.objectId), ["manual-node", "runner-node"]);
    assert.deepEqual(result.diagnostics, [{
      severity: "info",
      code: "runner.message",
      message: "inline rule pack v1",
      source: "runner",
      resourceUsage: {
        outputEventCount: 1,
        outputMetricCount: 1,
        outputStatePatchCount: 1
      }
    }]);
    assert.equal("store" in calls[0]!, false);
  });

  it("merges same-scope policy summary metrics from manual and runner output", async () => {
    const result = await runSimulationTickRunner({
      mode: "inline",
      async advance() {
        return {
          diagnostics: [],
          events: [],
          metrics: [
            policyMetric("town.policy.effects.active", 2, {
              evidenceBackedEffectCount: 1,
              maxRemainingTicks: 1,
              missingEvidenceEffectCount: 1,
              priorityScoredEffectCount: 2,
              totalEffectiveIntensity: 1.4
            }),
            policyMetric("town.policy.lifecycle.state", 1, {
              activeEffectCount: 2,
              averagePriorityScore: 0.6,
              maxRemainingTicks: 1,
              priorityScoredEffectCount: 2,
              state: "expiring"
            })
          ],
          statePatches: []
        };
      }
    }, tickRunnerInput({
      request: {
        metrics: [
          policyMetric("town.policy.effects.active", 1, {
            evidenceBackedEffectCount: 1,
            maxRemainingTicks: 3,
            missingEvidenceEffectCount: 0,
            priorityScoredEffectCount: 1,
            totalEffectiveIntensity: 0.8
          }),
          policyMetric("town.policy.lifecycle.state", 2, {
            activeEffectCount: 1,
            averagePriorityScore: 0.9,
            maxRemainingTicks: 3,
            priorityScoredEffectCount: 1,
            state: "active"
          }),
          { metricKey: "manual.metric", metricValue: 1 }
        ]
      }
    }));

    const active = result.metrics.find((metric) => metric.metricKey === "town.policy.effects.active");
    const lifecycle = result.metrics.find((metric) => metric.metricKey === "town.policy.lifecycle.state");

    assert.equal(result.metrics.filter((metric) => metric.metricKey === "town.policy.effects.active").length, 1);
    assert.equal(active?.metricValue, 3);
    assert.equal(active?.dimensions?.evidenceBackedEffectCount, 2);
    assert.equal(active?.dimensions?.missingEvidenceEffectCount, 1);
    assert.equal(active?.dimensions?.maxRemainingTicks, 3);
    assert.equal(active?.dimensions?.lifecycleState, "active");
    assert.equal(lifecycle?.metricValue, 2);
    assert.equal(lifecycle?.dimensions?.activeEffectCount, 3);
    assert.equal(lifecycle?.dimensions?.averagePriorityScore, 0.7);
    assert.equal(lifecycle?.dimensions?.priorityScoredEffectCount, 3);
    assert.deepEqual(result.metrics.map((metric) => metric.metricKey).filter((key) => key === "manual.metric"), ["manual.metric"]);
  });

  it("keeps structured diagnostic evidence bounded and versioned", async () => {
    const result = await runSimulationTickRunner({
      mode: "inline",
      async advance() {
        return {
          diagnostics: [{
            severity: "warning",
            code: "rule.capacity.near_limit",
            message: "capacity rule is near its limit",
            source: "rule_pack",
            rulePackId: "capacity-rules",
            rulePackVersion: "2026.06.25",
            inputHash: "input-hash",
            outputHash: "output-hash",
            resourceUsage: {
              durationMs: 12,
              memoryMb: 32
            }
          }],
          events: [],
          metrics: [{ metricKey: "runner.metric", metricValue: 2 }],
          statePatches: []
        };
      }
    }, tickRunnerInput());

    assert.equal(result.diagnostics[0]?.rulePackVersion, "2026.06.25");
    assert.equal(result.diagnostics[0]?.outputHash, "output-hash");
    assert.deepEqual(result.diagnostics[0]?.resourceUsage, {
      durationMs: 12,
      memoryMb: 32,
      outputEventCount: 0,
      outputMetricCount: 1,
      outputStatePatchCount: 0
    });
  });

  it("truncates oversized diagnostic messages while keeping the tick acceptable", async () => {
    const result = await runSimulationTickRunner({
      mode: "inline",
      async advance() {
        return {
          diagnostics: ["diagnostic message that should be truncated"],
          events: [],
          metrics: [],
          statePatches: []
        };
      }
    }, tickRunnerInput({
      limits: {
        ...DEFAULT_SIMULATION_LIMITS,
        maxRunnerDiagnosticMessageLength: 10
      }
    }));

    assert.equal(result.diagnostics[0]?.message, "diagnostic");
    assert.equal(result.diagnostics[0]?.details?.messageTruncated, true);
  });

  it("rejects runner diagnostic count overflow before merged output is committed", async () => {
    await assert.rejects(
      () => runSimulationTickRunner({
        mode: "inline",
        async advance() {
          return {
            diagnostics: ["one", "two"],
            events: [],
            metrics: [],
            statePatches: []
          };
        }
      }, tickRunnerInput({
        limits: {
          ...DEFAULT_SIMULATION_LIMITS,
          maxRunnerDiagnosticsPerTick: 1
        }
      })),
      (error: unknown) => {
        assert.ok(error instanceof SimulationServiceError);
        assert.equal(error.status, 409);
        assert.equal(error.message, "simulation runner diagnostic limit exceeded");
        return true;
      }
    );
  });
});

function policyMetric(
  metricKey: string,
  metricValue: number,
  dimensions: Record<string, number | string>
) {
  return {
    metricKey,
    metricValue,
    dimensions
  };
}

function tickRunnerInput(patch: Partial<SimulationTickRunnerInput> = {}): SimulationTickRunnerInput {
  return {
    currentState: [],
    run: {
      runId: "run-one",
      scenarioId: "scenario-one",
      status: "created",
      clockMode: "manual",
      currentTick: 0,
      snapshot: {},
      parameters: {},
      createdAt: "2026-06-25T00:00:00.000Z",
      updatedAt: "2026-06-25T00:00:00.000Z"
    },
    request: {
      events: [{ eventType: "manual.event" }],
      metrics: [{ metricKey: "manual.metric", metricValue: 1 }],
      statePatches: [{
        objectId: "manual-node",
        objectTypeId: "pipeline_node",
        state: { value: 1 }
      }]
    },
    intents: [],
    limits: DEFAULT_SIMULATION_LIMITS,
    ...patch
  };
}
