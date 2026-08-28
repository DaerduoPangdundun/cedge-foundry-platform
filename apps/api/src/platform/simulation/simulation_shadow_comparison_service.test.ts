import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationRun } from "#shared/simulation";
import type { SimulationTickCommit } from "./simulation_store.js";
import { createMemorySimulationStore } from "./memory_simulation_store.js";
import { createSimulationShadowComparisonService } from "./simulation_shadow_comparison_service.js";

describe("simulation shadow comparison", () => {
  it("compares latest metric series without allowing a version-mismatched baseline", async () => {
    const store = createMemorySimulationStore();
    const baseline = run("baseline", "a");
    const candidate = run("candidate", "b");
    await store.createRun(baseline);
    await store.createRun(candidate);
    await store.commitTick(commit(baseline, 12));
    await store.commitTick(commit(candidate, 8));
    const comparison = await createSimulationShadowComparisonService({ ledger: store, now: () => "2026-07-22T00:00:00.000Z" })
      .compare({ runId: candidate.runId, baselineRunId: baseline.runId, comparisonMode: "scenario_delta", identityDimensionKeys: [], run: candidate, baselineRun: baseline });
    assert.equal(comparison.comparisonMode, "scenario_delta");
    assert.equal(comparison.snapshotId, "snapshot-one");
    assert.equal(comparison.metrics.length, 1);
    assert.deepEqual(comparison.metrics[0], {
      metricKey: "maritime.port_call.predicted_wait_minutes",
      unit: "minutes",
      scopeType: "run",
      dimensions: { optionId: "B" },
      baselineValue: 12,
      candidateValue: 8,
      delta: -4
    });
    await assert.rejects(
      () => createSimulationShadowComparisonService({ ledger: store }).compare({
        runId: candidate.runId,
        baselineRunId: baseline.runId,
        comparisonMode: "scenario_delta",
        run: candidate,
        baselineRun: { ...baseline, profileBinding: { ...baseline.profileBinding!, solver: { id: "other", version: "1" } } }
      }),
      /matching profile/
    );
    await assert.rejects(
      () => createSimulationShadowComparisonService({ ledger: store }).compare({
        runId: candidate.runId, baselineRunId: candidate.runId, comparisonMode: "scenario_delta", run: candidate, baselineRun: candidate
      }),
      /distinct runs/
    );
    await assert.rejects(
      () => createSimulationShadowComparisonService({ ledger: store }).compare({
        runId: candidate.runId,
        baselineRunId: baseline.runId,
        comparisonMode: "scenario_delta",
        run: candidate,
        baselineRun: { ...baseline, snapshot: { snapshotId: "other-snapshot" } }
      }),
      /same frozen snapshot/
    );
    await assert.rejects(
      () => createSimulationShadowComparisonService({ ledger: store }).compare({
        runId: candidate.runId,
        baselineRunId: baseline.runId,
        comparisonMode: "scenario_delta",
        run: candidate,
        baselineRun: { ...baseline, profileBinding: { ...baseline.profileBinding!, parametersHash: candidate.profileBinding!.parametersHash } }
      }),
      /different governed parameter hashes/
    );
  });
});

function run(runId: string, parametersHash: string): SimulationRun {
  return {
    runId, scenarioId: "scenario", profile: "maritime.port_call_decision/v1", status: "completed", clockMode: "manual", currentTick: 1,
    parameters: {}, snapshot: { snapshotId: "snapshot-one" }, createdAt: "2026-07-22T00:00:00.000Z", updatedAt: "2026-07-22T00:00:00.000Z",
    profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, solver: { id: "pareto", version: "1" }, parametersHash }
  };
}

function commit(run: SimulationRun, value: number): SimulationTickCommit {
  return {
    expectedCurrentTick: 1, run, intents: [], events: [], states: [],
    tick: { tickId: `tick-${run.runId}`, runId: run.runId, tickIndex: 2, simTime: "2026-07-22T00:01:00.000Z", status: "completed", inputCount: 0, eventCount: 0, metricCount: 1, statePatchCount: 0, startedAt: "2026-07-22T00:01:00.000Z", completedAt: "2026-07-22T00:01:00.000Z", durationMs: 1 },
    metrics: [{ metricId: `metric-${run.runId}`, runId: run.runId, tickId: `tick-${run.runId}`, tickIndex: 2, simTime: "2026-07-22T00:01:00.000Z", scopeType: "run", metricKey: "maritime.port_call.predicted_wait_minutes", metricValue: value, unit: "minutes", dimensions: { optionId: "B" }, createdAt: "2026-07-22T00:01:00.000Z" }]
  };
}
