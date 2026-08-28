import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  buildSimulationSystemDraftFixtureClosedLoopResponseBodies,
  evaluateSimulationSystemDraftFixtureClosedLoop,
  evaluateSimulationSystemDraftFixtureClosedLoops,
  evaluateSimulationSystemDraftFixturePreview,
  evaluateSimulationSystemDraftFixturePreviews
} from ".";

describe("simulationSystemDraftFixtureEvaluation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds preview evaluations without runtime work", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const evaluation = evaluateSimulationSystemDraftFixturePreview("city_block");

    expect(evaluation).toMatchObject({
      adapterIssueCount: 0,
      hasAsyncEvidenceReads: false,
      hasDerivedEvidenceReads: true,
      key: "city_block",
      profile: "city",
      requestIssueCount: 0,
      scenarioId: "scenario-city-block",
      sourceSystemId: "urban_modeler",
      status: "ready",
      stepCount: 9,
      workerWriteStepCount: 0
    });
    expect(evaluation.requiredSurfaces).toEqual(["runtime", "store", "rollups", "spatial"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("summarizes preview evaluations across all fixtures", () => {
    const set = evaluateSimulationSystemDraftFixturePreviews();

    expect(set.items.map((item) => item.key)).toEqual([
      "pipeline_table_extraction",
      "city_block",
      "inventory_ops",
      "throughput_line"
    ]);
    expect(set.totals).toEqual({
      asyncFixtureCount: 1,
      derivedEvidenceFixtureCount: 3,
      fixtureCount: 4,
      maxStepCount: 13,
      mutatingStepCount: 15,
      readOnlyStepCount: 22,
      requestIssueCount: 0,
      requiredSurfaces: [
        "runtime",
        "store",
        "rollups",
        "spatial",
        "proposal_evidence",
        "workers"
      ],
      workerWriteFixtureCount: 1,
      workerWriteStepCount: 3
    });
  });

  it("evaluates a single fixture through the closed loop", async () => {
    const responseBodies = buildSimulationSystemDraftFixtureClosedLoopResponseBodies("throughput_line");
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(responseBodies.shift())));

    const evaluation = await evaluateSimulationSystemDraftFixtureClosedLoop("throughput_line", {
      scopedSimulationUrl: createProjectScopedSimulationUrl("project-one")
    });

    expect(evaluation).toMatchObject({
      closedLoopStopReason: "completed",
      finalDecisionAction: "inspect_result",
      key: "throughput_line",
      profile: "throughput"
    });
    expect(evaluation.summary).toMatchObject({
      metricCount: 1,
      objectStateCount: 1,
      rollupPointCount: 1,
      scenarioId: "scenario-throughput-line"
    });
    expect(evaluation.timeline).toEqual(["readiness", "run"]);
    expect(responseBodies).toEqual([]);
  });

  it("summarizes closed-loop evaluations across all fixtures", async () => {
    const responseBodies = [
      ...buildSimulationSystemDraftFixtureClosedLoopResponseBodies("pipeline_table_extraction"),
      ...buildSimulationSystemDraftFixtureClosedLoopResponseBodies("city_block"),
      ...buildSimulationSystemDraftFixtureClosedLoopResponseBodies("inventory_ops"),
      ...buildSimulationSystemDraftFixtureClosedLoopResponseBodies("throughput_line")
    ];
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(responseBodies.shift())));

    const set = await evaluateSimulationSystemDraftFixtureClosedLoops(undefined, {
      scopedSimulationUrl: createProjectScopedSimulationUrl("project-one")
    });

    expect(set.items.every((item) => item.closedLoopStopReason === "completed")).toBe(true);
    expect(set.items.map((item) => item.summary?.scenarioId)).toEqual([
      "scenario-pipeline-table-extraction",
      "scenario-city-block",
      "scenario-inventory-ops",
      "scenario-throughput-line"
    ]);
    expect(set.totals.fixtureCount).toBe(4);
    expect(set.totals.maxStepCount).toBe(13);
    expect(set.totals.requiredSurfaces).toEqual([
      "runtime",
      "store",
      "rollups",
      "spatial",
      "proposal_evidence",
      "workers"
    ]);
    expect(set.totals.workerWriteFixtureCount).toBe(1);
    expect(set.totals.workerWriteStepCount).toBe(3);
  });
});

function jsonResponse(body: unknown): Response {
  if (!body) throw new Error("Missing fixture evaluation response body");
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}
