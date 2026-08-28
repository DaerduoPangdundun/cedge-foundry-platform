import { afterEach, describe, expect, it, vi } from "vitest";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";
import {
  buildSimulationSystemDraftFixtureClosedLoopResponseBodies,
  classifySimulationSystemDraftFixtureMaturities,
  classifySimulationSystemDraftFixtureMaturity,
  evaluateSimulationSystemDraftFixtureClosedLoops,
  evaluateSimulationSystemDraftFixturePreviews
} from ".";
import type { SimulationSystemDraftFixturePreviewEvaluation } from "./simulationSystemDraftFixtureEvaluation";

describe("simulationSystemDraftFixtureMaturity", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("classifies preview evaluations into capability maturity levels", () => {
    const maturity = classifySimulationSystemDraftFixtureMaturities(
      evaluateSimulationSystemDraftFixturePreviews()
    );

    expect(maturity.items.map((item) => [item.key, item.level])).toEqual([
      ["pipeline_table_extraction", "async_ready"],
      ["city_block", "derived_ready"],
      ["inventory_ops", "basic_ready"],
      ["throughput_line", "derived_ready"]
    ]);
    expect(maturity.totals).toEqual({
      asyncReadyCount: 1,
      basicReadyCount: 1,
      blockedCount: 0,
      derivedReadyCount: 2,
      fixtureCount: 4
    });
  });

  it("classifies completed closed-loop evaluations with the same maturity levels", async () => {
    const responseBodies = [
      ...buildSimulationSystemDraftFixtureClosedLoopResponseBodies("pipeline_table_extraction"),
      ...buildSimulationSystemDraftFixtureClosedLoopResponseBodies("city_block"),
      ...buildSimulationSystemDraftFixtureClosedLoopResponseBodies("inventory_ops"),
      ...buildSimulationSystemDraftFixtureClosedLoopResponseBodies("throughput_line")
    ];
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(responseBodies.shift())));

    const evaluations = await evaluateSimulationSystemDraftFixtureClosedLoops(undefined, {
      scopedSimulationUrl: createProjectScopedSimulationUrl("project-one")
    });
    const maturity = classifySimulationSystemDraftFixtureMaturities(evaluations);

    expect(maturity.items.map((item) => item.blockers)).toEqual([[], [], [], []]);
    expect(maturity.totals).toMatchObject({
      asyncReadyCount: 1,
      basicReadyCount: 1,
      blockedCount: 0,
      derivedReadyCount: 2
    });
  });

  it("keeps required capability visible when a fixture is blocked", () => {
    const evaluation: SimulationSystemDraftFixturePreviewEvaluation = {
      adapterIssueCount: 1,
      adapterIssues: ["simulation system draft source draftId is required"],
      description: "Blocked async fixture",
      hasAsyncEvidenceReads: true,
      hasDerivedEvidenceReads: true,
      key: "pipeline_table_extraction",
      mutatingStepCount: 3,
      profile: "quality",
      readOnlyStepCount: 7,
      requestIssueCount: 1,
      requiredSurfaces: ["runtime", "store", "workers"],
      scenarioId: "scenario-blocked",
      sourceSystemId: "pipeline_builder",
      status: "blocked",
      stepCount: 10,
      workerWriteStepCount: 3
    };

    expect(classifySimulationSystemDraftFixtureMaturity(evaluation)).toEqual({
      blockers: [
        "simulation system draft source draftId is required",
        "simulation request issue count is 1",
        "simulation preview is blocked"
      ],
      key: "pipeline_table_extraction",
      level: "blocked",
      profile: "quality",
      requiredCapability: "async_ready",
      surfaceCount: 3
    });
  });
});

function jsonResponse(body: unknown): Response {
  if (!body) throw new Error("Missing fixture maturity response body");
  return {
    ok: true,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body
  } as Response;
}
