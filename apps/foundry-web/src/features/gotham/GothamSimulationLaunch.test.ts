import { describe, expect, it } from "vitest";
import { projectGothamSimulationOptions } from "./GothamSimulationLaunch";
import type {
  GothamSimulationLaunchResult,
  GothamSimulationLaunchTemplate
} from "./services/gothamSimulationLaunchClient";

describe("Gotham Simulation result projection", () => {
  it("projects governed state through resource-declared fields without domain constants", () => {
    const options = projectGothamSimulationOptions(template(), result());

    expect(options.map((option) => option.label)).toEqual(["Alternative berth", "Keep plan"]);
    expect(options[0]).toMatchObject({
      feasible: true,
      pareto: true,
      strategy: "switch",
      assumptions: ["scenario berth capacity"],
      metrics: [{ field: "metrics.wait", label: "Wait", unit: "minutes", digits: 0, value: "95" }]
    });
    expect(options[1]?.reasons).toEqual(["Tide window unavailable"]);
  });
});

function template(): GothamSimulationLaunchTemplate {
  return {
    schemaVersion: "platform.simulation-launch/v1",
    launchId: "launch-one",
    title: "Scenario",
    description: "Scenario",
    profileId: "domain.profile/v1",
    inputClassification: { facts: [], assumptions: [] },
    bootstrap: { path: "/api/simulations/domain/bootstrap", body: { savedObjectSetId: "set-one", runId: "run-one" } },
    resultView: {
      title: "Options",
      stateObjectTypeId: "AnyOption",
      labelField: "label",
      strategyField: "strategy",
      feasibleField: "feasible",
      paretoField: "pareto",
      assumptionsField: "assumptions",
      reasonsField: "reasons",
      metrics: [{ field: "metrics.wait", label: "Wait", unit: "minutes", digits: 0 }]
    },
    provenance: {
      projectId: "project-one",
      resourceId: "app-one",
      fileId: "file-one",
      fileName: "launch.simulation-launch.json",
      sha256: "a".repeat(64),
      createdAt: "2026-07-22T00:00:00.000Z"
    }
  };
}

function result(): GothamSimulationLaunchResult {
  return {
    run: {
      runId: "run-one",
      scenarioId: "scenario-one",
      status: "running",
      clockMode: "manual",
      currentTick: 1,
      snapshot: {},
      parameters: {},
      createdAt: "2026-07-22T00:00:00.000Z",
      updatedAt: "2026-07-22T00:00:00.000Z"
    },
    ledger: {
      events: [],
      metrics: [],
      evidence: { eventIds: [], generatedAt: "2026-07-22T00:00:00.000Z", metricIds: [], objectStateRefs: [], runId: "run-one", scenarioId: "scenario-one" },
      states: [
        state("keep", { label: "Keep plan", strategy: "wait", feasible: false, pareto: false, reasons: [{ message: "Tide window unavailable" }], metrics: { wait: 150 } }),
        state("switch", { label: "Alternative berth", strategy: "switch", feasible: true, pareto: true, assumptions: ["scenario berth capacity"], metrics: { wait: 95 } })
      ]
    },
    reusedRun: true,
    reusedProposal: true
  };
}

function state(objectId: string, stateValue: Record<string, unknown>) {
  return {
    runId: "run-one",
    objectId,
    objectTypeId: "AnyOption",
    tickIndex: 1,
    state: stateValue,
    derivedMetrics: {},
    updatedAt: "2026-07-22T00:00:00.000Z"
  };
}
