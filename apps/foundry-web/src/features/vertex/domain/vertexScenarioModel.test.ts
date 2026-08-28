import type { SimulationShadowComparisonResponse } from "#shared/simulation";
import { createVertexGraphDocument } from "#shared/vertex";
import { describe, expect, it } from "vitest";
import { buildVertexScenarioActionIntents, orderVertexScenarioActionSteps, rankVertexScenarioCandidates } from "./vertexScenarioModel";

describe("vertexScenarioModel", () => {
  it("orders chained Actions and emits detached Saved ObjectSet intents", () => {
    const graph = createVertexGraphDocument("graph").graph;
    graph.layers = [{ id: "ports", name: "Ports", objectTypeId: "Port", savedObjectSetId: "set-ports", display: "node", colorMode: "object-type", color: "#2d72d2", badgePropertyIds: [] }];
    graph.scenario = {
      scenarioId: "case-study", comparisonRunIds: [], parameters: {}, metricKeys: [], objectives: [], candidates: [],
      actionSteps: [
        { id: "second", actionTypeId: "port.publish", label: "Publish", targetLayerId: "ports", parameters: {}, dependsOnStepIds: ["first"] },
        { id: "first", actionTypeId: "port.rebalance", label: "Rebalance", targetLayerId: "ports", parameters: { capacity: 12 }, dependsOnStepIds: [] }
      ]
    };
    expect(orderVertexScenarioActionSteps(graph.scenario.actionSteps).map((step) => step.id)).toEqual(["first", "second"]);
    expect(buildVertexScenarioActionIntents(graph.scenario, graph.layers)).toMatchObject([
      { actionTypeId: "port.rebalance", targetObjectSetId: "set-ports", parameters: { capacity: 12 } },
      { actionTypeId: "port.publish", targetObjectSetId: "set-ports" }
    ]);
  });

  it("fails closed on cyclic Action chains", () => {
    expect(() => orderVertexScenarioActionSteps([
      { id: "a", actionTypeId: "a", label: "A", targetLayerId: "l", parameters: {}, dependsOnStepIds: ["b"] },
      { id: "b", actionTypeId: "b", label: "B", targetLayerId: "l", parameters: {}, dependsOnStepIds: ["a"] }
    ])).toThrow("cycle");
  });

  it("ranks candidates from normalized backend Shadow evidence without claiming an optimum", () => {
    const binding = {
      scenarioId: "case", baselineRunId: "baseline", comparisonRunIds: [], parameters: {}, metricKeys: ["throughput"], actionSteps: [],
      objectives: [{ id: "o", metricKey: "throughput", direction: "maximize" as const, weight: 1 }],
      candidates: [
        { id: "c1", label: "Case 1", runId: "run-1", createdAt: "2026-08-13T00:00:00Z", parameters: {}, actionStepIds: [] },
        { id: "c2", label: "Case 2", runId: "run-2", createdAt: "2026-08-13T00:00:00Z", parameters: {}, actionStepIds: [] }
      ]
    };
    const comparison = (runId: string, candidateValue: number): SimulationShadowComparisonResponse => ({
      ok: true, kind: "simulation_shadow_comparison", generatedAt: "2026-08-13T00:00:00Z", runId, baselineRunId: "baseline",
      comparisonMode: "scenario_delta", snapshotId: "snapshot", profileBinding: {} as never,
      metrics: [{ metricKey: "throughput", scopeType: "run", dimensions: {}, baselineValue: 100, candidateValue, delta: candidateValue - 100 }]
    });
    const ranked = rankVertexScenarioCandidates(binding, new Map([
      ["run-1", comparison("run-1", 110)], ["run-2", comparison("run-2", 120)]
    ]));
    expect(ranked.map((item) => item.candidate.runId)).toEqual(["run-2", "run-1"]);
    expect(ranked[0]?.score).toBeCloseTo(0.2);
  });
});
